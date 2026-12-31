import { randomUUID } from "crypto";
import { getDatabase } from "firebase-admin/database";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { REGION } from "./config";
import { isAdmin } from "./helpers";
import { logUserActivity } from "./user-activity";

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;
const SAFE_ALBUM_ID = /^[A-Za-z0-9_-]+$/;

interface UserUploadRecord {
  path?: unknown;
  fileName?: unknown;
  status?: unknown;
  uploader?: { anonymousId?: unknown };
}

function validateUploadPath(value: unknown): string {
  const path = typeof value === "string" ? value : "";
  if (
    !path.startsWith("userUploads/") ||
    CONTROL_CHARS.test(path) ||
    path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new HttpsError("invalid-argument", "Invalid upload path.");
  }
  return path;
}

function destinationFileName(upload: UserUploadRecord, sourcePath: string): string {
  const raw = upload.fileName;
  const name =
    typeof raw === "string" && raw !== ""
      ? raw
      : sourcePath.split("/").pop() || "";
  if (!SAFE_SEGMENT.test(name) || name === "." || name === "..") {
    throw new HttpsError("invalid-argument", "Invalid upload file name.");
  }
  return name;
}

export const approveUserUpload = onCall(
  { region: REGION, cors: true },
  async (request) => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
      throw new HttpsError("unauthenticated", "Sign in required.");
    }
    if (!(await isAdmin(actorUid))) {
      throw new HttpsError("permission-denied", "Admin access required.");
    }

    const data = (request.data ?? {}) as Record<string, unknown>;
    const uploadId = typeof data.uploadId === "string" ? data.uploadId : "";
    if (
      !SAFE_SEGMENT.test(uploadId) ||
      uploadId === "." ||
      uploadId === ".."
    ) {
      throw new HttpsError("invalid-argument", "Invalid upload id.");
    }

    let albumId: string | null = null;
    if (data.albumId !== undefined && data.albumId !== null && data.albumId !== "") {
      if (
        typeof data.albumId !== "string" ||
        !SAFE_ALBUM_ID.test(data.albumId) ||
        data.albumId === "." ||
        data.albumId === ".."
      ) {
        throw new HttpsError("invalid-argument", "Invalid album id.");
      }
      const albumSnap = await getDatabase().ref(`photoAlbums/${data.albumId}`).get();
      if (!albumSnap.exists()) {
        throw new HttpsError("not-found", "Album not found.");
      }
      albumId = data.albumId;
    }

    const db = getDatabase();
    const uploadSnap = await db.ref(`userUploads/${uploadId}`).get();
    const upload = (uploadSnap.val() ?? null) as UserUploadRecord | null;
    if (!upload) {
      throw new HttpsError("not-found", "Upload not found.");
    }
    if (upload.status !== "pending") {
      throw new HttpsError("failed-precondition", "Upload is no longer pending.");
    }

    const sourcePath = validateUploadPath(upload.path);
    const fileName = destinationFileName(upload, sourcePath);
    const photoId = db.ref("photos").push().key;
    if (!photoId) {
      throw new HttpsError("internal", "Could not create a photo id.");
    }

    const folder = albumId ?? sourcePath.split("/")[1];
    const newPath = `photos/${folder}/${photoId}_${fileName}`;

    const bucket = getStorage().bucket();
    const sourceFile = bucket.file(sourcePath);
    const destFile = bucket.file(newPath);
    await sourceFile.copy(destFile);

    const token = randomUUID();
    await destFile.setMetadata({
      metadata: { firebaseStorageDownloadTokens: token },
    });

    const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST
      ? `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}`
      : "https://firebasestorage.googleapis.com";
    const bucketName =
      bucket.name ||
      `${process.env.GCLOUD_PROJECT || "lecoursville-dev"}.appspot.com`;
    const downloadUrl = `${host}/v0/b/${bucketName}/o/${encodeURIComponent(newPath)}?alt=media&token=${token}`;

    const extension = fileName.split(".").pop() || "jpg";
    const uploader = upload.uploader as { anonymousId?: unknown } | undefined;
    const uploadedBy =
      typeof uploader?.anonymousId === "string" && uploader.anonymousId
        ? uploader.anonymousId
        : "anonymous";
    const photo = {
      id: photoId,
      dateAdded: Date.now(),
      path: newPath,
      extension,
      url: downloadUrl,
      thumbPath: "",
      thumbUrl: "",
      info: "",
      location: "",
      year: 0,
      takenBy: "",
      uploadedBy,
      isYearCirca: false,
      isEditable: false,
      isMessageAttachment: false,
      albumId: albumId ?? null,
    };

    await db.ref(`photos/${photoId}`).set(photo);
    await db.ref(`userUploads/${uploadId}`).update({
      status: "approved",
      path: newPath,
      url: downloadUrl,
    });
    if (albumId) {
      await db.ref(`photoAlbums/${albumId}/updatedAt`).set(Date.now());
    }

    await logUserActivity({
      uid: actorUid,
      eventKey: `upload-${uploadId}-approved`,
      action: "upload_approved",
      summary: `Approved upload ${fileName}`,
      sourceKey: uploadId,
      actorUid,
      actorEmail: request.auth?.token?.email || undefined,
      createdAt: Date.now(),
    });

    try {
      await sourceFile.delete();
    } catch (err) {
      // The approval has already committed; a stale source object must not fail it.
      console.warn("Could not delete the approved source upload", err);
    }

    return { id: photoId, path: newPath, url: downloadUrl };
  }
);
