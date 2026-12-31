import { initializeApp } from "firebase-admin/app";

initializeApp();

export { REGION } from "./config";
export { requestPasswordReset } from "./request-password-reset";
export { submitRecoveryRequest } from "./submit-recovery-request";
export { adminGenerateResetLink } from "./admin-generate-reset-link";
export { adminAnalyticsSummary } from "./admin-analytics-summary";
export { adminUserActivity } from "./admin-user-activity";
export { closeRecoveryRequest } from "./close-recovery-request";
export { updateAlertRecipients } from "./update-alert-recipients";
export { createUserUpload } from "./create-user-upload";
export { approveUserUpload } from "./approve-user-upload";
export { onAdminAlertCreated } from "./admin-alert-created";
export {
  onDataRequestCreated,
  onDataRequestUpdated,
} from "./data-request-created";
export { onAccountCreated } from "./account-created";
export { guardSignup } from "./signup-guard";
export { auditLogin } from "./audit-login";
export { claimMemberRole } from "./claim-member-role";
export { getPublicAlbum } from "./get-public-album";
export { getPublicAlbums } from "./get-public-albums";
export { changeUserRole } from "./change-user-role";
export { deleteUser } from "./delete-user";
export { emulatorMediaSink } from "./emulator-media-sink";
export { emulatorUploadSink } from "./emulator-upload-sink";
export { createMediaUpload } from "./create-media-upload";
export { resumeMediaUpload } from "./resume-media-upload";
export { finalizeMediaUpload } from "./finalize-media-upload";
export { updateMediaMetadata } from "./update-media-metadata";
export { onMediaPublic } from "./media-public";
export { deleteMedia } from "./delete-media";
export { sweepMediaUploads } from "./sweep-media-uploads";
