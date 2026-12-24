import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storageMock = vi.hoisted(() => {
  const objects = new Map<string, { bytes: Buffer; metadata?: unknown }>();
  const copied: Array<{ from: string; to: string }> = [];
  const deleted: string[] = [];
  let failDelete = false;
  let bucketName = "lecoursville-dev.appspot.com";

  function file(path: string) {
    return {
      path,
      async copy(dest: { path: string }) {
        const source = objects.get(path);
        if (!source) {
          const err = new Error("not found") as Error & { code?: number };
          err.code = 404;
          throw err;
        }
        objects.set(dest.path, { bytes: Buffer.from(source.bytes) });
        copied.push({ from: path, to: dest.path });
      },
      async setMetadata(meta: { metadata?: unknown }) {
        const object = objects.get(path);
        if (object) {
          object.metadata = meta?.metadata;
        }
      },
      async delete() {
        deleted.push(path);
        if (failDelete) {
          throw new Error("delete failed");
        }
        objects.delete(path);
      },
    };
  }

  return {
    objects,
    copied,
    deleted,
    file,
    setFailDelete(value: boolean) {
      failDelete = value;
    },
    setBucketName(value: string) {
      bucketName = value;
    },
    getBucketName() {
      return bucketName;
    },
    reset() {
      objects.clear();
      copied.length = 0;
      deleted.length = 0;
      failDelete = false;
    },
  };
});

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

vi.mock("firebase-admin/storage", () => ({
  getStorage: () => ({
    bucket: () => ({
      name: storageMock.getBucketName(),
      file: storageMock.file,
    }),
  }),
}));

import { approveUserUpload } from "./approve-user-upload";
import { fakeDb, resetFakeState } from "./test-support";

const IMAGE_BYTES = Buffer.from([1, 2, 3, 4]);

const adminAuth = { uid: "admin-1", token: {} };

async function seedAdmin(uid = "admin-1"): Promise<void> {
  await fakeDb.ref(`users/${uid}/roles`).set({ user: true, admin: true });
}

async function seedUpload(
  id: string,
  overrides: Record<string, unknown> = {}
): Promise<void> {
  await fakeDb.ref(`userUploads/${id}`).set({
    id,
    url: "",
    path: `userUploads/${id}/event/file.png`,
    dateAdded: Date.now(),
    eventName: "Event",
    status: "pending",
    uploader: { name: "Guest", anonymousId: "anon-1" },
    fileName: "file.png",
    fileType: "image/png",
    fileSize: IMAGE_BYTES.length,
    ...overrides,
  });
}

function invoke(data: Record<string, unknown>, auth: unknown = adminAuth) {
  return approveUserUpload.run({ data, auth, rawRequest: {} } as never) as Promise<{
    id: string;
    path: string;
    url: string;
  }>;
}

describe("approveUserUpload", () => {
  beforeEach(() => {
    resetFakeState();
    storageMock.reset();
  });

  afterEach(() => {
    delete process.env.FIREBASE_STORAGE_EMULATOR_HOST;
    delete process.env.GCLOUD_PROJECT;
  });

  it("rejects an unauthenticated caller", async () => {
    await expect(invoke({ uploadId: "upload-1" }, null)).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("rejects a non-admin caller", async () => {
    await fakeDb.ref("users/member-1/roles").set({ user: true, admin: false });
    await seedUpload("upload-1");

    await expect(
      invoke({ uploadId: "upload-1" }, { uid: "member-1", token: {} })
    ).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("copies into an album, writes the photo and records, and returns an encoded token URL", async () => {
    await seedAdmin();
    await fakeDb.ref("photoAlbums/album-1").set({ id: "album-1", title: "Album" });
    await seedUpload("upload-1");
    storageMock.objects.set("userUploads/upload-1/event/file.png", {
      bytes: Buffer.from(IMAGE_BYTES),
    });

    const result = await invoke({ uploadId: "upload-1", albumId: "album-1" });

    const expectedPath = `photos/album-1/${result.id}_file.png`;
    expect(result.path).toBe(expectedPath);
    expect(storageMock.copied).toEqual([
      {
        from: "userUploads/upload-1/event/file.png",
        to: expectedPath,
      },
    ]);
    const copiedObject = storageMock.objects.get(expectedPath);
    expect(copiedObject?.bytes.equals(IMAGE_BYTES)).toBe(true);
    const token = (copiedObject?.metadata as { firebaseStorageDownloadTokens?: string })
      ?.firebaseStorageDownloadTokens;
    expect(token).toBeTruthy();
    expect(result.url).toBe(
      `https://firebasestorage.googleapis.com/v0/b/lecoursville-dev.appspot.com/o/${encodeURIComponent(expectedPath)}?alt=media&token=${token}`
    );
    expect(storageMock.deleted).toEqual(["userUploads/upload-1/event/file.png"]);
    expect(storageMock.objects.has("userUploads/upload-1/event/file.png")).toBe(false);

    const photo = fakeDb.read(`photos/${result.id}`) as Record<string, unknown>;
    expect(photo).toMatchObject({
      id: result.id,
      path: expectedPath,
      extension: "png",
      url: result.url,
      thumbPath: "",
      thumbUrl: "",
      info: "",
      location: "",
      year: 0,
      takenBy: "",
      uploadedBy: "anon-1",
      isYearCirca: false,
      isEditable: false,
      isMessageAttachment: false,
      albumId: "album-1",
    });
    expect(typeof photo.dateAdded).toBe("number");
    expect(fakeDb.read("userUploads/upload-1")).toMatchObject({
      status: "approved",
      path: expectedPath,
      url: result.url,
    });
    expect(typeof fakeDb.read("photoAlbums/album-1/updatedAt")).toBe("number");
  });

  it("keeps legacy no-album approval under the source folder with a null albumId", async () => {
    await seedAdmin();
    await seedUpload("upload-1", { fileName: "" });
    storageMock.objects.set("userUploads/upload-1/event/file.png", {
      bytes: Buffer.from(IMAGE_BYTES),
    });

    const result = await invoke({ uploadId: "upload-1" });

    expect(result.path).toBe(`photos/upload-1/${result.id}_file.png`);
    expect(fakeDb.read(`photos/${result.id}`)).toMatchObject({
      albumId: null,
      path: result.path,
    });
    expect(fakeDb.read("photoAlbums/album-1")).toBeNull();
  });

  it("uses the emulator host in the download URL when configured", async () => {
    process.env.FIREBASE_STORAGE_EMULATOR_HOST = "127.0.0.1:9199";
    await seedAdmin();
    await seedUpload("upload-1");
    storageMock.objects.set("userUploads/upload-1/event/file.png", {
      bytes: Buffer.from(IMAGE_BYTES),
    });

    const result = await invoke({ uploadId: "upload-1" });

    expect(result.url).toMatch(
      /^http:\/\/127\.0\.0\.1:9199\/v0\/b\/lecoursville-dev\.appspot\.com\/o\/photos%2F/
    );
  });

  it("rejects a missing upload", async () => {
    await seedAdmin();

    await expect(invoke({ uploadId: "missing" })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("rejects an upload that is no longer pending", async () => {
    await seedAdmin();
    await seedUpload("upload-1", { status: "approved" });

    await expect(invoke({ uploadId: "upload-1" })).rejects.toMatchObject({
      code: "failed-precondition",
      message: "Upload is no longer pending.",
    });
  });

  it("rejects invalid upload ids and unsafe paths", async () => {
    await seedAdmin();
    await seedUpload("upload-1");

    for (const uploadId of ["", "..", ".", "a/b"]) {
      await expect(invoke({ uploadId })).rejects.toMatchObject({
        code: "invalid-argument",
      });
    }

    const unsafePaths = [
      "photos/album/file.png",
      "userUploads/upload-1/../file.png",
      "userUploads/upload-1/./file.png",
      "userUploads//file.png",
      "userUploads/upload-1/file\n.png",
      "",
    ];
    for (const path of unsafePaths) {
      await fakeDb.ref("userUploads/upload-1/path").set(path);
      await expect(invoke({ uploadId: "upload-1" })).rejects.toMatchObject({
        code: "invalid-argument",
      });
    }
  });

  it("rejects an unsafe destination file name", async () => {
    await seedAdmin();
    await seedUpload("upload-1", { fileName: "bad name.png" });

    await expect(invoke({ uploadId: "upload-1" })).rejects.toMatchObject({
      code: "invalid-argument",
    });

    await fakeDb.ref("userUploads/upload-1/fileName").set("..");
    await expect(invoke({ uploadId: "upload-1" })).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("rejects an unsafe or missing album", async () => {
    await seedAdmin();
    await seedUpload("upload-1");

    await expect(
      invoke({ uploadId: "upload-1", albumId: "album/missing" })
    ).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(
      invoke({ uploadId: "upload-1", albumId: "missing-album" })
    ).rejects.toMatchObject({ code: "not-found" });
  });

  it("does not fail the approval when source deletion fails", async () => {
    await seedAdmin();
    await fakeDb.ref("photoAlbums/album-1").set({ id: "album-1" });
    await seedUpload("upload-1");
    storageMock.objects.set("userUploads/upload-1/event/file.png", {
      bytes: Buffer.from(IMAGE_BYTES),
    });
    storageMock.setFailDelete(true);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await invoke({ uploadId: "upload-1", albumId: "album-1" });

    expect(result.id).toBeTruthy();
    expect(fakeDb.read("userUploads/upload-1")).toMatchObject({ status: "approved" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
