import { UploadableMedia } from './media';

export interface AudioQueueItem {
  album: UploadableMedia;
  track: UploadableMedia;
  title: string;
  year: string;
  albumTitle: string;
}

export interface AudioTrackChange {
  item: AudioQueueItem;
  index: number;
  reason: 'previous' | 'next' | 'ended' | 'error' | 'select';
}
