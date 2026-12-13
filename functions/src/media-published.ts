import { getDatabase } from "firebase-admin/database";
import { onValueWritten } from "firebase-functions/v2/database";
import { REGION } from "./config";

/**
 * Mirrors published, non-hidden media into the world-readable publishedMedia
 * index. Every other write removes it so hidden or unpublished records never
 * leak through the public node.
 */
export const onMediaPublished = onValueWritten(
  { region: REGION, ref: "/media/{id}" },
  async (event) => {
    const id = event.params.id;
    const after = event.data.after;
    const mirror = getDatabase().ref(`publishedMedia/${id}`);
    const isPublic =
      after.exists()
      && after.child("published").val() === true
      && after.child("isHidden").val() !== true;
    if (isPublic) {
      await mirror.set(after.val());
    } else {
      await mirror.remove();
    }
  }
);
