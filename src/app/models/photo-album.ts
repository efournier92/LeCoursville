export interface PhotoAlbum {
  id: string;
  title: string;
  coverPhotoId: string | null;
  createdAt: number;
  updatedAt: number;
  sortOrder?: number;
  published?: boolean;
}

export interface PublicAlbumPhoto {
  id: string;
  url: string;
  info: string;
  thumbUrl?: string;
}

export interface PublicAlbum {
  album: PhotoAlbum;
  photos: PublicAlbumPhoto[];
}
