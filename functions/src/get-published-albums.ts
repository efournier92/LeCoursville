import { getDatabase } from "firebase-admin/database";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";
import { StoredPhoto, publicPhotos } from "./get-public-album";

interface StoredAlbum {
  title?: string;
  coverPhotoId?: string | null;
  createdAt?: number;
  updatedAt?: number;
  published?: boolean;
}

// Pending members cannot read photoAlbums/photos directly, so this callable
// gives them the published subset. Any signed-in caller is allowed; the bundle
// only ever contains published albums.
export const getPublishedAlbums = onCall(
  { region: REGION, cors: true },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Sign-in required.");
    }

    const db = getDatabase();
    const albumsSnap = await db.ref("photoAlbums").get();
    const rows = (albumsSnap.val() ?? {}) as Record<string, StoredAlbum>;

    const albums = [];
    for (const [albumId, album] of Object.entries(rows)) {
      if (album?.published !== true) {
        continue;
      }
      const photosSnap = await db
        .ref("photos")
        .orderByChild("albumId")
        .equalTo(albumId)
        .get();
      const photos = publicPhotos(
        (photosSnap.val() ?? {}) as Record<string, StoredPhoto>
      );
      albums.push({
        album: {
          id: albumId,
          title: album.title,
          coverPhotoId: album.coverPhotoId ?? null,
          createdAt: album.createdAt,
          updatedAt: album.updatedAt,
        },
        photos,
      });
    }

    return { albums };
  }
);
