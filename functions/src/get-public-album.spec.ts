import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import { getPublicAlbum } from "./get-public-album";
import { fakeDb, resetFakeState } from "./test-support";

function invoke(data: Record<string, unknown> = {}) {
  return getPublicAlbum.run({ data, auth: null, rawRequest: {} } as never);
}

describe("getPublicAlbum", () => {
  beforeEach(() => resetFakeState());

  it("rejects an invalid albumId", async () => {
    await expect(invoke({ albumId: "bad id!" })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(invoke({ albumId: 42 })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(invoke()).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });

  it("returns not-found for a missing album", async () => {
    await expect(invoke({ albumId: "missing" })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("returns not-found for an unpublished album, hiding its existence", async () => {
    await fakeDb.ref("photoAlbums/draft").set({
      id: "draft",
      title: "Draft",
      published: false,
      coverPhotoId: null,
      createdAt: 1,
      updatedAt: 1,
    });
    await fakeDb.ref("photos/draft-photo").set({
      albumId: "draft",
      url: "https://example.test/draft.png",
      info: "Draft",
    });

    await expect(invoke({ albumId: "draft" })).rejects.toMatchObject({
      code: "not-found",
    });
  });

  it("returns only the requested album's photos with the public fields", async () => {
    await fakeDb.ref("photoAlbums/album-1").set({
      id: "album-1",
      title: "Album One",
      published: true,
      coverPhotoId: "p1",
      createdAt: 1,
      updatedAt: 2,
    });
    await fakeDb.ref("photoAlbums/album-2").set({
      id: "album-2",
      title: "Album Two",
      published: true,
      coverPhotoId: null,
      createdAt: 3,
      updatedAt: 4,
    });
    await fakeDb.ref("photos/p1").set({
      id: "p1",
      albumId: "album-1",
      url: "https://example.test/p1.png",
      info: "First",
      path: "photos/album-1/p1.png",
      thumbUrl: "https://example.test/p1-thumb.png",
      thumbPath: "photos/album-1/p1-thumb.png",
      uploadedBy: "uid-1",
      isEditable: true,
    });
    await fakeDb.ref("photos/p2").set({
      id: "p2",
      albumId: "album-1",
      url: "https://example.test/p2.png",
      info: "Second",
      path: "photos/album-1/p2.png",
    });
    await fakeDb.ref("photos/other").set({
      id: "other",
      albumId: "album-2",
      url: "https://example.test/other.png",
      info: "Other",
    });

    const result = await invoke({ albumId: "album-1" });

    expect(result).toEqual({
      album: {
        id: "album-1",
        title: "Album One",
        coverPhotoId: "p1",
        createdAt: 1,
        updatedAt: 2,
      },
      photos: [
        {
          id: "p1",
          url: "https://example.test/p1.png",
          info: "First",
          thumbUrl: "https://example.test/p1-thumb.png",
        },
        { id: "p2", url: "https://example.test/p2.png", info: "Second" },
      ],
    });
    const photo = result.photos[0];
    expect(photo).not.toHaveProperty("path");
    expect(photo).not.toHaveProperty("uploadedBy");
    expect(photo).not.toHaveProperty("isEditable");
    expect(photo).not.toHaveProperty("thumbPath");
    expect(result.photos[1]).not.toHaveProperty("thumbUrl");
  });

  it("omits thumbUrl when it is absent or empty", async () => {
    await fakeDb.ref("photoAlbums/album-7").set({
      id: "album-7",
      title: "Thumbs",
      published: true,
      coverPhotoId: null,
      createdAt: 1,
      updatedAt: 1,
    });
    await fakeDb.ref("photos/absent").set({
      albumId: "album-7",
      url: "https://example.test/absent.png",
      info: "No thumb",
    });
    await fakeDb.ref("photos/empty").set({
      albumId: "album-7",
      url: "https://example.test/empty.png",
      info: "Empty thumb",
      thumbUrl: "",
    });

    const result = await invoke({ albumId: "album-7" });

    expect(result.photos).toHaveLength(2);
    for (const photo of result.photos) {
      expect(photo).not.toHaveProperty("thumbUrl");
    }
  });

  it("orders photos by sortOrder even when RTDB key order differs", async () => {
    await fakeDb.ref("photoAlbums/album-9").set({
      id: "album-9",
      title: "Ordered",
      published: true,
      coverPhotoId: null,
      createdAt: 1,
      updatedAt: 1,
    });
    // Inserted in reverse so key order (b, c, a) differs from the desired order.
    await fakeDb.ref("photos/b").set({
      albumId: "album-9",
      url: "https://example.test/b.png",
      fileName: "photo-10.png",
      sortOrder: 1,
    });
    await fakeDb.ref("photos/c").set({
      albumId: "album-9",
      url: "https://example.test/c.png",
      fileName: "photo-2.png",
      sortOrder: 2,
    });
    await fakeDb.ref("photos/a").set({
      albumId: "album-9",
      url: "https://example.test/a.png",
      fileName: "photo-1.png",
      sortOrder: 0,
    });

    const result = await invoke({ albumId: "album-9" });

    expect(result.photos.map((photo) => photo.id)).toEqual(["a", "b", "c"]);
  });

  it("falls back to natural fileName order for legacy photos without sortOrder", async () => {
    await fakeDb.ref("photoAlbums/album-9").set({
      id: "album-9",
      title: "Legacy",
      published: true,
      coverPhotoId: null,
      createdAt: 1,
      updatedAt: 1,
    });
    await fakeDb.ref("photos/b").set({
      albumId: "album-9",
      url: "https://example.test/b.png",
      fileName: "photo-10.png",
    });
    await fakeDb.ref("photos/a").set({
      albumId: "album-9",
      url: "https://example.test/a.png",
      fileName: "photo-2.png",
    });

    const result = await invoke({ albumId: "album-9" });

    expect(result.photos.map((photo) => photo.id)).toEqual(["a", "b"]);
  });

  it("returns an empty photos array for an empty album", async () => {
    await fakeDb.ref("photoAlbums/album-4").set({
      id: "album-4",
      title: "Empty",
      published: true,
      coverPhotoId: "",
      createdAt: 1,
      updatedAt: 1,
    });

    await expect(invoke({ albumId: "album-4" })).resolves.toEqual({
      album: {
        id: "album-4",
        title: "Empty",
        coverPhotoId: "",
        createdAt: 1,
        updatedAt: 1,
      },
      photos: [],
    });
  });
});
