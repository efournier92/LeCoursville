import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";

interface StoredPhoto {
  url?: unknown;
  info?: unknown;
}

const ALBUM_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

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

    const photosSnap = await db
      .ref("photos")
      .orderByChild("albumId")
      .equalTo(albumId)
      .get();
    const rows = (photosSnap.val() ?? {}) as Record<string, StoredPhoto>;
    const photos = Object.entries(rows)
      .filter(
        ([, photo]) => typeof photo?.url === "string" && photo.url.length > 0
      )
      .map(([id, photo]) => ({
        id,
        url: photo.url as string,
        info: typeof photo.info === "string" ? photo.info : "",
      }));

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
