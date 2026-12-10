export class Photo {
  id = '';
  dateAdded?: Date;
  path = '';
  extension = '';
  url = '';
  thumbPath = '';
  thumbUrl = '';
  info = '';
  location = '';
  year = 0;
  takenBy = '';
  uploadedBy = '';
  isYearCirca = false;
  isEditable = false;
  isMessageAttachment = false;
  albumId: string | null = null;
  fileName?: string;
  sortOrder?: number;
}
