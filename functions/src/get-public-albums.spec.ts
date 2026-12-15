import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase-admin/database", async () => {
  const { fakeDb } = await import("./test-support");
  return { getDatabase: () => fakeDb };
});

import { getPublicAlbums } from "./get-public-albums";
import { fakeDb, resetFakeState } from "./test-support";

const auth = { uid: "member-1", token: {}, rawToken: "token" };

function invoke(caller: unknown = auth) {
  return getPublicAlbums.run({ data: {}, auth: caller, rawRequest: {} } as never);
}

describe("getPublicAlbums", () => {
  beforeEach(() => resetFakeState());

  it("rejects an unauthenticated caller", async () => {
    await expect(invoke(null)).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("returns only public albums with their public-safe photos", async () => {
    await fakeDb.ref("photoAlbums/public").set({
      id: "public",
      title: "Public",
      isPublic: true,
      coverPhotoId: "p1",
      createdAt: 1,
      updatedAt: 2,
    });
    await fakeDb.ref("photoAlbums/draft").set({
      id: "draft",
      title: "Draft",
      isPublic: false,
      coverPhotoId: "d1",
      createdAt: 1,
      updatedAt: 1,
    });
    await fakeDb.ref("photos/p1").set({
      albumId: "public",
      url: "https://example.test/p1.png",
      info: "First",
      thumbUrl: "https://example.test/p1-thumb.png",
      uploadedBy: "uid-1",
    });
    await fakeDb.ref("photos/p2").set({
      albumId: "public",
      url: "",
      info: "No url",
    });
    await fakeDb.ref("photos/d1").set({
      albumId: "draft",
      url: "https://example.test/d1.png",
      info: "Draft",
    });

    await expect(invoke()).resolves.toEqual({
      albums: [
        {
          album: {
            id: "public",
            title: "Public",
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
          ],
        },
      ],
    });
  });

  it("orders photos by sortOrder within an album", async () => {
    await fakeDb.ref("photoAlbums/a").set({
      id: "a",
      title: "A",
      isPublic: true,
      coverPhotoId: null,
      createdAt: 1,
      updatedAt: 1,
    });
    await fakeDb.ref("photos/b").set({
      albumId: "a",
      url: "https://example.test/b.png",
      sortOrder: 1,
    });
    await fakeDb.ref("photos/a").set({
      albumId: "a",
      url: "https://example.test/a.png",
      sortOrder: 0,
    });

    const result = await invoke();
    expect(result.albums[0].photos.map((photo) => photo.id)).toEqual(["a", "b"]);
  });
});
