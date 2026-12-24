import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { Clipboard } from '@angular/cdk/clipboard';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { MediaExplorerComponent } from './media-explorer.component';
import { MediaConstants } from 'src/app/constants/media-constants';
import { UploadableMedia } from 'src/app/models/media/media';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AuthService } from 'src/app/services/auth.service';
import { MediaService } from 'src/app/services/media.service';
import { PromptModalService } from 'src/app/services/prompt-modal.service';
import { RoutingService } from 'src/app/services/routing.service';

function videoMedia(urls: { download: string; icon?: string }): UploadableMedia {
  return {
    id: 'video-1',
    title: 'Video',
    type: 'video',
    format: 'video/mp4',
    artist: '',
    date: '2026',
    folderName: '',
    fileName: 'video.mp4',
    isSticky: false,
    isHidden: false,
    listing: [],
    urls: { download: urls.download, icon: urls.icon as string },
    dateUpdated: new Date(),
  };
}

describe('MediaExplorerComponent video player branch', () => {
  let component: MediaExplorerComponent;
  let fixture: ComponentFixture<MediaExplorerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [MediaExplorerComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: AuthService,
          useValue: {
            userObservable: of({ id: 'u1', roles: { user: true } }),
            isUserSignedIn: () => true,
          },
        },
        { provide: MediaService, useValue: { mediaObservable: of([]), getMediaById: () => ({}) } },
        { provide: AnalyticsService, useValue: { logEvent: vi.fn() } },
        { provide: RoutingService, useValue: { clearQueryParams: vi.fn(), NavigateToSignIn: vi.fn() } },
        { provide: ActivatedRoute, useValue: { queryParams: of({}), snapshot: { queryParams: {} } } },
        { provide: Clipboard, useValue: { copy: vi.fn() } },
        { provide: PromptModalService, useValue: { openDialog: vi.fn() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MediaExplorerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders the Drive iframe for a Drive URL', () => {
    component.selectedMedia = videoMedia({
      download: 'https://drive.google.com/file/d/abc/preview',
      icon: 'https://assets.lecoursville.com/Video/Icons/abc.jpg',
    });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('app-video-player-drive-iframe'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="native-video-player"]'),
    ).toBeNull();
  });

  it('renders native video with src and poster for a CloudFront URL', () => {
    const download = 'https://assets.lecoursville.com/Video/trip.mp4';
    const icon = 'https://assets.lecoursville.com/Video/Icons/trip.jpg';
    component.selectedMedia = videoMedia({ download, icon });
    fixture.detectChanges();

    const video = fixture.nativeElement.querySelector(
      '[data-testid="native-video-player"]',
    ) as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video.getAttribute('src')).toBe(download);
    expect(video.getAttribute('poster')).toBe(icon);
    expect(
      fixture.nativeElement.querySelector('app-video-player-drive-iframe'),
    ).toBeNull();
  });

  it('renders native video for any other external URL', () => {
    component.selectedMedia = videoMedia({
      download: 'https://example.com/media/clip.mp4',
      icon: 'https://example.com/media/clip.jpg',
    });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="native-video-player"]'),
    ).not.toBeNull();
  });

  it('surfaces an announced message when the native video errors', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/broken.mp4',
    });
    fixture.detectChanges();
    component.onVideoError({ target: { error: { code: 4 } } } as any);
    fixture.detectChanges();

    const message = fixture.nativeElement.querySelector('.video-error');
    expect(message).not.toBeNull();
    expect(message.getAttribute('role')).toBe('alert');
    expect(message.textContent).toContain('could not be played');
  });

  it('renders the action row above the player', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/trip.mp4',
    });
    fixture.detectChanges();

    const player = fixture.nativeElement.querySelector(
      '[data-testid="native-video-player"]',
    );
    const actions = fixture.nativeElement.querySelector(
      '.media-explorer-actions-container',
    );
    expect(
      actions.compareDocumentPosition(player) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('labels the breadcrumb with the collection it clears back to', () => {
    component.mediaTypesToShow = MediaConstants.VIDEO.id;
    expect(component.backLabel).toBe('All Video');

    component.mediaTypesToShow = MediaConstants.AUDIO_ALBUM.id;
    expect(component.backLabel).toBe('All Audio');

    component.mediaTypesToShow = undefined as unknown as string;
    expect(component.backLabel).toBe('All Media');
  });

  it('clears the open media when the breadcrumb is used', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/trip.mp4',
    });
    const routing = TestBed.inject(RoutingService);
    const clear = vi.spyOn(routing, 'clearQueryParams');

    component.resetSelection();

    expect(component.selectedMedia).toBeNull();
    expect(clear).toHaveBeenCalled();
  });

  it('routes a docs.google.com open link to the Drive iframe', () => {
    component.selectedMedia = videoMedia({
      download: 'https://docs.google.com/open?id=abc123',
    });
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('app-video-player-drive-iframe'),
    ).not.toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-testid="native-video-player"]'),
    ).toBeNull();
  });

  it('offers Download for a video when a download URL exists', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/trip.mp4',
    });
    fixture.detectChanges();

    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.media-explorer-action-button span'),
    ).map((span: HTMLElement) => span.textContent?.trim());
    expect(labels).toEqual(['Download', 'Share']);
  });

  it('does not render a new-tab escape for an unsupported source', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/broken.mp4',
    });
    fixture.detectChanges();
    component.onVideoError({ target: { error: { code: 4 } } } as any);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.video-open-link')).toBeNull();
  });

  it('reloads a reselected native video so a failed source retries', async () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/broken.mp4',
    });
    fixture.detectChanges();
    const video = fixture.nativeElement.querySelector(
      '[data-testid="native-video-player"]',
    ) as HTMLVideoElement;
    const load = vi.spyOn(video, 'load');

    component.onMediaSelect(component.selectedMedia);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));

    expect(load).toHaveBeenCalled();
  });

  it('clears a stale error when selecting media from a query param', () => {
    const media = videoMedia({
      download: 'https://assets.lecoursville.com/Video/trip.mp4',
    });
    (TestBed.inject(MediaService) as any).getMediaById = () => media;
    component.videoErrorMessage = 'stale error';

    (component as any).loadMediaByQueryId(media.id);

    expect(component.selectedMedia).toBe(media);
    expect(component.videoErrorMessage).toBe('');
  });

  it('names every media error code distinctly', () => {
    const messages = [1, 2, 3, 4].map((code) => {
      component.onVideoError({ target: { error: { code } } } as any);
      return component.videoErrorMessage;
    });

    expect(new Set(messages).size).toBe(4);
    messages.forEach((message) => expect(message).toContain('could not be played'));
  });

  it('plays inline and has an accessible name on the native video', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/trip.mp4',
    });
    fixture.detectChanges();

    const video = fixture.nativeElement.querySelector(
      '[data-testid="native-video-player"]',
    ) as HTMLVideoElement;
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.getAttribute('aria-label')).toBe('Video');
  });

  it('renders native video without a poster when the icon is missing', () => {
    component.selectedMedia = videoMedia({
      download: 'https://assets.lecoursville.com/Video/no-icon.mp4',
    });
    fixture.detectChanges();

    const video = fixture.nativeElement.querySelector(
      '[data-testid="native-video-player"]',
    ) as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video.getAttribute('poster')).toBeFalsy();
  });

  it('stores the visible songs queue emitted by the songs table', () => {
    const queue = [
      { album: { id: 'a1' }, track: { id: 't1' }, title: 'One', year: '2020', albumTitle: 'Album' },
    ] as any;

    component.onAudioSongsVisibleChange(queue);

    expect(component.audioVisibleQueue).toBe(queue);
  });

  it('plays the filtered songs from the first result and logs audio_song_select', () => {
    const analytics = TestBed.inject(AnalyticsService);
    const log = vi.spyOn(analytics, 'logEvent');
    const clear = vi.spyOn(TestBed.inject(RoutingService), 'clearQueryParams');
    const album = { id: 'a1', title: 'Album' } as any;
    const first = {
      album,
      track: { id: 't1' },
      title: 'One',
      year: '2020',
      albumTitle: 'Album',
    } as any;
    const second = {
      album,
      track: { id: 't2' },
      title: 'Two',
      year: '2021',
      albumTitle: 'Album',
    } as any;
    component.selectedMedia = videoMedia({ download: 'https://example.com/a.mp4' });
    component.videoErrorMessage = 'stale error';
    component.audioUnavailable = true;
    component.audioVisibleQueue = [first, second];

    component.onPlayFilteredSongs();

    expect(component.selectedMedia).toBeNull();
    expect(component.videoErrorMessage).toBe('');
    expect(component.audioUnavailable).toBe(false);
    expect(component.audioQueue).toEqual([first, second]);
    expect(component.audioStartTrackId).toBe('t1');
    expect(component.audioCurrentTrackId).toBe('t1');
    expect(clear).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('audio_song_select', {
      id: 't1',
      title: 'One',
      albumId: 'a1',
      albumTitle: 'Album',
      year: '2020',
      queueLength: 2,
      source: 'filter',
      userId: 'u1',
    });
  });

  it('does nothing when playing an empty filtered songs queue', () => {
    const analytics = TestBed.inject(AnalyticsService);
    const log = vi.spyOn(analytics, 'logEvent');
    log.mockClear();
    component.audioQueue = [{ id: 'existing' } as any];
    component.audioVisibleQueue = [];

    component.onPlayFilteredSongs();

    expect(component.audioQueue).toEqual([{ id: 'existing' } as any]);
    expect(log).not.toHaveBeenCalled();
  });
});
