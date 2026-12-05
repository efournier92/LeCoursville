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

  it("returns only the requested album's photos with the public fields", async () => {
    await fakeDb.ref("photoAlbums/album-1").set({
      id: "album-1",
      title: "Album One",
      coverPhotoId: "p1",
      createdAt: 1,
      updatedAt: 2,
    });
    await fakeDb.ref("photoAlbums/album-2").set({
      id: "album-2",
      title: "Album Two",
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
        { id: "p1", url: "https://example.test/p1.png", info: "First" },
        { id: "p2", url: "https://example.test/p2.png", info: "Second" },
      ],
    });
    const photo = result.photos[0];
    expect(photo).not.toHaveProperty("path");
    expect(photo).not.toHaveProperty("uploadedBy");
    expect(photo).not.toHaveProperty("isEditable");
  });

  it("returns an empty photos array for an empty album", async () => {
    await fakeDb.ref("photoAlbums/album-4").set({
      id: "album-4",
      title: "Empty",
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
