import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";

export interface StoredPhoto {
  url?: unknown;
  info?: unknown;
  fileName?: unknown;
  sortOrder?: unknown;
  thumbUrl?: unknown;
}

const ALBUM_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

// Mirrors src/app/services/photo-order.ts so the public slideshow matches the
// admin order without shipping the client module into the function bundle.
function comparePhotos(a: StoredPhoto, b: StoredPhoto): number {
  const aOrder = typeof a.sortOrder === "number" ? a.sortOrder : undefined;
  const bOrder = typeof b.sortOrder === "number" ? b.sortOrder : undefined;
  if (aOrder !== undefined || bOrder !== undefined) {
    if (aOrder === undefined) return 1;
    if (bOrder === undefined) return -1;
    if (aOrder !== bOrder) return aOrder - bOrder;
  }
  const aName = typeof a.fileName === "string" ? a.fileName : "";
  const bName = typeof b.fileName === "string" ? b.fileName : "";
  // Array.prototype.sort is stable, so ties keep RTDB key order.
  return aName.localeCompare(bName, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/** Maps stored photo rows to the public-safe photo shape, dropping empty URLs. */
export function publicPhotos(rows: Record<string, StoredPhoto>) {
  return Object.entries(rows)
    .filter(
      ([, photo]) => typeof photo?.url === "string" && photo.url.length > 0
    )
    .sort(([, a], [, b]) => comparePhotos(a, b))
    .map(([id, photo]) => ({
      id,
      url: photo.url as string,
      info: typeof photo.info === "string" ? photo.info : "",
      ...(typeof photo.thumbUrl === "string" && photo.thumbUrl.length > 0
        ? { thumbUrl: photo.thumbUrl }
        : {}),
    }));
}

// Public: returns a single album and its photos by id so a signed-out viewer
// can watch the slideshow. Admin SDK bypasses RTDB rules, but only the
// requested album's fields leave the server, never the whole database.
export const getPublicAlbum = onCall(
  { region: REGION, cors: true },
  async (request) => {
    const albumId = request.data?.albumId;
    if (typeof albumId !== "string" || !ALBUM_ID_PATTERN.test(albumId)) {
      throw new HttpsError("invalid-argument", "A valid albumId is required.");
    }

    const db = getDatabase();
    const albumSnap = await db.ref(`photoAlbums/${albumId}`).get();
    const album = albumSnap.val();
    if (!album) {
      throw new HttpsError("not-found", "Album not found.");
    }
    // Unpublished albums are indistinguishable from missing ones so a caller
    // cannot probe for drafts.
    if (album.published !== true) {
      throw new HttpsError("not-found", "Album not found.");
    }

    const photosSnap = await db
      .ref("photos")
      .orderByChild("albumId")
      .equalTo(albumId)
      .get();
    const rows = (photosSnap.val() ?? {}) as Record<string, StoredPhoto>;
    const photos = publicPhotos(rows);

    return {
      album: {
        id: albumId,
        title: album.title,
        coverPhotoId: album.coverPhotoId ?? null,
        createdAt: album.createdAt,
        updatedAt: album.updatedAt,
      },
      photos,
    };
  }
);
