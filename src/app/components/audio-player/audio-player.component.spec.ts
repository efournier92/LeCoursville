import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { vi } from 'vitest';
import { TestSharedModule } from '../../../test-shared.module';
import { AudioQueueItem } from 'src/app/models/media/audio-queue-item';
import { UploadableMedia } from 'src/app/models/media/media';
import { MediaService } from 'src/app/services/media.service';
import { AudioPlayerComponent } from './audio-player.component';

describe('AudioPlayerComponent', () => {
  let getMediaById: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    getMediaById = vi.fn();
    await TestBed.configureTestingModule({
      imports: [TestSharedModule],
      declarations: [AudioPlayerComponent],
      providers: [
        {
          provide: MediaService,
          useValue: {
            getMediaById: (id: string) =>
              (getMediaById as unknown as (id: string) => UploadableMedia)(id),
          },
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      Object.defineProperty(this, 'paused', { configurable: true, value: false });
      return Promise.resolve();
    });
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      Object.defineProperty(this, 'paused', { configurable: true, value: true });
    });
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeItem(
    id: string,
    options: {
      title?: string;
      artist?: string;
      albumArtist?: string;
      albumTitle?: string;
      year?: string;
      download?: string;
      icon?: string;
    } = {},
  ): AudioQueueItem {
    const title = options.title ?? `Track ${id}`;
    const albumTitle = options.albumTitle ?? `Album ${id}`;
    const year = options.year ?? '2024';
    const album = {
      id: `album-${id}`,
      title: albumTitle,
      artist: options.albumArtist ?? '',
      date: year,
      urls: { download: '', icon: options.icon ?? '' },
    } as UploadableMedia;
    const track = {
      id,
      title,
      artist: options.artist ?? '',
      date: year,
      urls: { download: options.download ?? `/${id}.mp3`, icon: '' },
    } as UploadableMedia;
    return { album, track, title, year, albumTitle };
  }

  function makeAlbum(
    overrides: Partial<UploadableMedia> & { listing?: string[] } = {},
  ): UploadableMedia {
    return {
      id: 'album-1',
      title: 'Home',
      artist: 'Family',
      date: '2024',
      urls: { download: '', icon: '' },
      listing: [],
      ...overrides,
    } as UploadableMedia;
  }

  function setup(
    queue: AudioQueueItem[],
    startTrackId: string | null,
  ): {
    fixture: ComponentFixture<AudioPlayerComponent>;
    component: AudioPlayerComponent;
    audio: HTMLAudioElement;
  } {
    const fixture = TestBed.createComponent(AudioPlayerComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('queue', queue);
    fixture.componentRef.setInput('startTrackId', startTrackId);
    fixture.detectChanges();
    return {
      fixture,
      component,
      audio: component.mediaElement?.nativeElement as HTMLAudioElement,
    };
  }

  function setupAlbum(
    album: UploadableMedia,
    startTrackId: string | null = null,
  ): {
    fixture: ComponentFixture<AudioPlayerComponent>;
    component: AudioPlayerComponent;
    audio: HTMLAudioElement;
  } {
    const fixture = TestBed.createComponent(AudioPlayerComponent);
    const component = fixture.componentInstance;
    fixture.componentRef.setInput('album', album);
    fixture.componentRef.setInput('startTrackId', startTrackId);
    fixture.detectChanges();
    return {
      fixture,
      component,
      audio: component.mediaElement?.nativeElement as HTMLAudioElement,
    };
  }

  function playMock(): ReturnType<typeof vi.fn> {
    return HTMLMediaElement.prototype.play as unknown as ReturnType<
      typeof vi.fn
    >;
  }

  describe('album input', () => {
    it('builds the queue from album.listing order and skips tracks without id or download URL', () => {
      const album = makeAlbum({ listing: ['second', 'noid', 'nodownload', 'first'] });
      const second = makeItem('second', { title: '02 - Second' });
      const noId = makeItem('', { title: 'No Id' });
      const noDownload = makeItem('nodownload', { title: 'No Download', download: '' });
      const first = makeItem('first', { title: '01 - First' });
      const byId: Record<string, UploadableMedia> = {
        second: second.track,
        noid: noId.track,
        nodownload: noDownload.track,
        first: first.track,
      };
      getMediaById.mockImplementation((id: string) => byId[id]);

      const { fixture, component } = setupAlbum(album);

      expect(component.items.map((item) => item.track.id)).toEqual(['second', 'first']);
      expect(component.items[0].title).toBe('02 - Second');
      expect(component.items[0].year).toBe('2024');
      expect(component.items[0].albumTitle).toBe('Home');
      expect(component.currentIndex).toBe(0);
      const rows = Array.from(
        fixture.nativeElement.querySelectorAll('.audio-player-track-name'),
      ).map((el: HTMLElement) => el.textContent.trim());
      expect(rows).toEqual(['02 - Second', '01 - First']);
      fixture.destroy();
    });

    it('renders the album title and artist fallback when there is no cover icon', () => {
      const album = makeAlbum({ listing: ['a'] });
      getMediaById.mockReturnValue(makeItem('a').track);
      const { fixture } = setupAlbum(album);

      expect(
        fixture.nativeElement.querySelector('.album-name-container').textContent.trim(),
      ).toBe('Home');
      expect(
        fixture.nativeElement.querySelector('.artist-name-container').textContent.trim(),
      ).toBe('Family');
      expect(
        fixture.nativeElement.querySelector('.audio-player-album-art-container'),
      ).toBeNull();
      fixture.destroy();
    });

    it('renders large album art instead of the text fallback when an icon exists', () => {
      const album = makeAlbum({
        listing: ['a'],
        urls: { download: '', icon: '/cover.png' },
      });
      getMediaById.mockReturnValue(makeItem('a').track);
      const { fixture } = setupAlbum(album);

      const img = fixture.nativeElement.querySelector(
        '.audio-player-album-art-container .audio-player-album-art',
      ) as HTMLImageElement;
      expect(img).not.toBeNull();
      expect(img.getAttribute('alt')).toBe('');
      expect(img.getAttribute('src')).toContain('/cover.png');
      expect(fixture.nativeElement.querySelector('.album-name-container')).toBeNull();
      fixture.destroy();
    });
  });

  it('initializes currentIndex from startTrackId, falls back to 0, and exposes item metadata', () => {
    const queue = [makeItem('a'), makeItem('b'), makeItem('c')];
    const matched = setup(queue, 'b');
    expect(matched.component.currentIndex).toBe(1);
    expect(matched.component.currentItem).toBe(queue[1]);
    expect(matched.component.currentTrack).toBe(queue[1].track);
    matched.fixture.destroy();

    const unknown = setup(queue, 'nope');
    expect(unknown.component.currentIndex).toBe(0);
    expect(unknown.component.currentItem).toBe(queue[0]);
    unknown.fixture.destroy();

    const empty = setup(queue, null);
    expect(empty.component.currentIndex).toBe(0);
    expect(empty.component.currentItem).toBe(queue[0]);
    empty.fixture.destroy();
  });

  it('renders the stripped item title and falls back to Untitled track', () => {
    const titled = setup([makeItem('a', { title: 'Stripped Title' })], 'a');
    expect(
      titled.fixture.nativeElement
        .querySelector('[data-testid="audio-player-title"]')
        .textContent.trim(),
    ).toBe('Stripped Title');
    titled.fixture.destroy();

    const untitled = setup([makeItem('a', { title: '' })], 'a');
    expect(
      untitled.fixture.nativeElement
        .querySelector('[data-testid="audio-player-title"]')
        .textContent.trim(),
    ).toBe('Untitled track');
    untitled.fixture.destroy();
  });

  it('renders meta with artist fallback and omits empty parts or the whole line', () => {
    const trackArtist = setup(
      [
        makeItem('a', {
          artist: 'Track Artist',
          albumArtist: 'Album Artist',
          albumTitle: 'Album A',
          year: '2024',
        }),
      ],
      'a',
    );
    expect(
      trackArtist.fixture.nativeElement
        .querySelector('.audio-player-meta')
        .textContent.trim(),
    ).toBe('Track Artist · Album A · 2024');
    trackArtist.fixture.destroy();

    const albumArtist = setup(
      [makeItem('b', { artist: '', albumArtist: 'Album Artist', albumTitle: 'Album B', year: '' })],
      'b',
    );
    expect(
      albumArtist.fixture.nativeElement
        .querySelector('.audio-player-meta')
        .textContent.trim(),
    ).toBe('Album Artist · Album B');
    albumArtist.fixture.destroy();

    const partial = setup(
      [makeItem('c', { artist: '', albumArtist: '', albumTitle: '', year: '2023' })],
      'c',
    );
    expect(
      partial.fixture.nativeElement
        .querySelector('.audio-player-meta')
        .textContent.trim(),
    ).toBe('2023');
    partial.fixture.destroy();

    const none = setup(
      [makeItem('d', { artist: '', albumArtist: '', albumTitle: '', year: '' })],
      'd',
    );
    expect(none.fixture.nativeElement.querySelector('.audio-player-meta')).toBeNull();
    none.fixture.destroy();
  });

  it('renders a decorative cover image only when the album icon URL exists', () => {
    const noCover = setup([makeItem('a', { icon: '' })], 'a');
    expect(
      noCover.fixture.nativeElement.querySelector('.audio-player-album-art-container'),
    ).toBeNull();
    expect(noCover.fixture.nativeElement.querySelector('img')).toBeNull();
    noCover.fixture.destroy();

    const missingCover = setup([makeItem('b')], 'b');
    (missingCover.component.currentItem!.album as any).urls = {};
    missingCover.fixture.detectChanges();
    expect(
      missingCover.fixture.nativeElement.querySelector('.audio-player-album-art-container'),
    ).toBeNull();
    missingCover.fixture.destroy();

    const withCover = setup([makeItem('c', { icon: '/cover.png' })], 'c');
    const img = withCover.fixture.nativeElement.querySelector(
      '.audio-player-album-art',
    ) as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('src')).toContain('/cover.png');
    withCover.fixture.destroy();
  });

  it('assigns audio.src imperatively and calls load() and play() on init and track change', () => {
    const queue = [makeItem('a'), makeItem('b')];
    const { fixture, component, audio } = setup(queue, 'a');
    const load = audio.load as unknown as ReturnType<typeof vi.fn>;
    const play = audio.play as unknown as ReturnType<typeof vi.fn>;

    expect(audio.src).toContain('/a.mp3');
    expect(load).toHaveBeenCalled();
    expect(play).toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('audio').getAttribute('src')).toContain('/a.mp3');

    load.mockClear();
    play.mockClear();
    component.next();
    fixture.detectChanges();

    expect(audio.src).toContain('/b.mp3');
    expect(load).toHaveBeenCalled();
    expect(play).toHaveBeenCalled();
    fixture.destroy();
  });

  it('moves with Previous and Next and emits trackChange only after init', () => {
    const queue = [makeItem('a'), makeItem('b'), makeItem('c')];
    const { fixture, component } = setup(queue, 'a');
    const changes: any[] = [];
    component.trackChange.subscribe((change) => changes.push(change));
    expect(changes.length).toBe(0);

    component.next();
    fixture.detectChanges();
    expect(component.currentIndex).toBe(1);
    expect(changes.length).toBe(1);
    expect(changes[0]).toEqual({ item: queue[1], index: 1, reason: 'next' });

    component.previous();
    fixture.detectChanges();
    expect(component.currentIndex).toBe(0);
    expect(changes.length).toBe(2);
    expect(changes[1]).toEqual({ item: queue[0], index: 0, reason: 'previous' });
    fixture.destroy();
  });

  it('disables Previous at index 0 and Next at the last index and ignores boundary calls', () => {
    const queue = [makeItem('a'), makeItem('b')];
    const { fixture, component } = setup(queue, 'a');
    const prev = fixture.nativeElement.querySelector('.audio-player-prev') as HTMLButtonElement;
    const next = fixture.nativeElement.querySelector('.audio-player-next') as HTMLButtonElement;

    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);
    component.previous();
    expect(component.currentIndex).toBe(0);

    component.next();
    fixture.detectChanges();
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(true);
    component.next();
    expect(component.currentIndex).toBe(1);
    fixture.destroy();
  });

  it('advances on ended and stops paused at 0:00 on the last track', () => {
    const queue = [makeItem('a'), makeItem('b')];
    const { fixture, component, audio } = setup(queue, 'a');
    const changes: any[] = [];
    component.trackChange.subscribe((change) => changes.push(change));

    audio.dispatchEvent(new Event('ended'));
    fixture.detectChanges();
    expect(component.currentIndex).toBe(1);
    expect(changes[0]).toEqual({ item: queue[1], index: 1, reason: 'ended' });

    const pause = audio.pause as unknown as ReturnType<typeof vi.fn>;
    pause.mockClear();
    audio.dispatchEvent(new Event('ended'));
    fixture.detectChanges();
    expect(component.currentIndex).toBe(1);
    expect(component.isPlaying).toBe(false);
    expect(component.elapsed).toBe(0);
    expect(pause).toHaveBeenCalled();
    fixture.destroy();

    const single = setup([makeItem('c')], 'c');
    const prev = single.fixture.nativeElement.querySelector('.audio-player-prev') as HTMLButtonElement;
    const next = single.fixture.nativeElement.querySelector('.audio-player-next') as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);
    single.audio.dispatchEvent(new Event('ended'));
    single.fixture.detectChanges();
    expect(single.component.currentIndex).toBe(0);
    expect(single.component.isPlaying).toBe(false);
    expect(single.component.elapsed).toBe(0);
    single.fixture.destroy();
  });

  it('selects a queue row on click, updates active state, and emits select', () => {
    const queue = [makeItem('a'), makeItem('b')];
    const { fixture, component, audio } = setup(queue, 'a');
    const changes: any[] = [];
    component.trackChange.subscribe((change) => changes.push(change));
    const rows = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll('.audio-player-track'),
      ) as HTMLButtonElement[];

    rows()[1].click();
    fixture.detectChanges();

    expect(component.currentIndex).toBe(1);
    expect(component.currentItem).toBe(queue[1]);
    expect(audio.src).toContain('/b.mp3');
    expect(rows()[1].classList).toContain('active');
    expect(rows()[1].getAttribute('aria-current')).toBe('true');
    expect(rows()[0].classList).not.toContain('active');
    expect(rows()[0].hasAttribute('aria-current')).toBe(false);
    expect(rows()[1].querySelector('mat-icon').textContent.trim()).toBe('volume_up');
    expect(rows()[0].querySelector('mat-icon').textContent.trim()).toBe('music_note');
    expect(changes[0]).toEqual({ item: queue[1], index: 1, reason: 'select' });

    const play = playMock();
    play.mockClear();
    rows()[1].click();
    fixture.detectChanges();
    expect(component.currentIndex).toBe(1);
    expect(component.elapsed).toBe(0);
    expect(play).toHaveBeenCalled();
    expect(changes[1]).toEqual({ item: queue[1], index: 1, reason: 'select' });
    fixture.destroy();
  });

  it('toggles play/pause, settles rejected play without an error, and ignores stale rejections', async () => {
    const { fixture, component, audio } = setup([makeItem('a')], 'a');
    const toggle = fixture.nativeElement.querySelector('.audio-player-toggle') as HTMLButtonElement;
    const play = playMock();
    const pause = audio.pause as unknown as ReturnType<typeof vi.fn>;

    expect(toggle.getAttribute('aria-label')).toBe('Pause');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    fixture.detectChanges();
    expect(pause).toHaveBeenCalled();
    expect(component.isPlaying).toBe(false);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Play');

    play.mockRejectedValueOnce(new Error('blocked'));
    toggle.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(component.isPlaying).toBe(false);
    expect(component.playError).toBe('');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    let rejectPlay!: (reason?: unknown) => void;
    play.mockImplementationOnce(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { configurable: true, value: false });
      return new Promise<void>((_, reject) => {
        rejectPlay = reject;
      });
    });
    toggle.click();
    fixture.detectChanges();
    expect(component.isPlaying).toBe(true);
    toggle.click();
    fixture.detectChanges();
    toggle.click();
    fixture.detectChanges();
    expect(component.isPlaying).toBe(true);

    rejectPlay(new Error('aborted'));
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(component.isPlaying).toBe(true);
    fixture.destroy();
  });

  it('handles missing download URLs and recovers on Next', () => {
    const queue = [makeItem('a', { download: '' }), makeItem('b')];
    const { fixture, component, audio } = setup(queue, 'a');
    const toggle = fixture.nativeElement.querySelector('.audio-player-toggle') as HTMLButtonElement;
    const prev = fixture.nativeElement.querySelector('.audio-player-prev') as HTMLButtonElement;
    const next = fixture.nativeElement.querySelector('.audio-player-next') as HTMLButtonElement;
    const play = playMock();

    expect(component.playError).toBe("Couldn't play this song.");
    expect(toggle.disabled).toBe(true);
    expect(play).not.toHaveBeenCalled();
    expect(audio.getAttribute('src')).toBeNull();
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    next.click();
    fixture.detectChanges();
    expect(component.currentIndex).toBe(1);
    expect(component.playError).toBe('');
    expect(play).toHaveBeenCalled();
    expect(audio.src).toContain('/b.mp3');
    expect(toggle.disabled).toBe(false);
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(true);
    fixture.destroy();
  });

  it('shows an error on the audio error event and retries on Play', () => {
    const queue = [makeItem('a'), makeItem('b')];
    const { fixture, component, audio } = setup(queue, 'a');
    const play = playMock();
    const load = audio.load as unknown as ReturnType<typeof vi.fn>;
    play.mockClear();
    load.mockClear();

    audio.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    const toggle = fixture.nativeElement.querySelector('.audio-player-toggle') as HTMLButtonElement;

    expect(component.playError).toBe("Couldn't play this song.");
    expect(component.isPlaying).toBe(false);
    expect(component.currentIndex).toBe(0);
    expect(toggle.disabled).toBe(false);
    expect(
      fixture.nativeElement.querySelector('[data-testid="audio-player-error"]').textContent.trim(),
    ).toBe("Couldn't play this song.");

    toggle.click();
    fixture.detectChanges();
    expect(audio.src).toContain('/a.mp3');
    expect(load).toHaveBeenCalled();
    expect(play).toHaveBeenCalled();
    expect(component.playError).toBe('');
    fixture.destroy();
  });

  it('updates time, seek, volume, and mute state', () => {
    const { fixture, component, audio } = setup([makeItem('a')], 'a');
    audio.currentTime = 12;
    Object.defineProperty(audio, 'duration', { configurable: true, value: 100 });
    audio.dispatchEvent(new Event('timeupdate'));
    fixture.detectChanges();

    const seek = fixture.nativeElement.querySelector('.audio-player-seek') as HTMLInputElement;
    expect(component.elapsed).toBe(12);
    expect(seek.value).toBe('12');
    expect(seek.getAttribute('aria-valuetext')).toBe('0:12 of 1:40');

    seek.value = '30';
    seek.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(audio.currentTime).toBe(30);
    expect(component.elapsed).toBe(30);

    const volume = fixture.nativeElement.querySelector('.audio-player-volume') as HTMLInputElement;
    volume.value = '0';
    volume.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const mute = fixture.nativeElement.querySelector('.audio-player-mute') as HTMLButtonElement;
    expect(audio.volume).toBe(0);
    expect(audio.muted).toBe(true);
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    expect(mute.getAttribute('aria-label')).toBe('Unmute');
    expect(mute.querySelector('mat-icon').textContent.trim()).toBe('volume_off');

    volume.value = '0.5';
    volume.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(audio.volume).toBe(0.5);
    expect(audio.muted).toBe(false);
    expect(mute.getAttribute('aria-label')).toBe('Mute');
    expect(mute.querySelector('mat-icon').textContent.trim()).toBe('volume_up');

    mute.click();
    fixture.detectChanges();
    expect(audio.muted).toBe(true);
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    expect(mute.getAttribute('aria-label')).toBe('Unmute');
    expect(mute.querySelector('mat-icon').textContent.trim()).toBe('volume_off');
    fixture.destroy();
  });

  it('formats non-finite, negative, and zero durations as 0:00 and keeps seek at 0', () => {
    const { fixture, component, audio } = setup([makeItem('a')], 'a');
    const seek = fixture.nativeElement.querySelector('.audio-player-seek') as HTMLInputElement;

    for (const duration of [Infinity, NaN, -5, 0]) {
      Object.defineProperty(audio, 'duration', { configurable: true, value: duration });
      audio.dispatchEvent(new Event('loadedmetadata'));
      fixture.detectChanges();
      expect(component.formatTime(duration)).toBe('0:00');
      expect(component.duration).toBe(0);
      expect(seek.getAttribute('max')).toBe('0');
      expect(seek.getAttribute('aria-valuetext')).toBe('0:00 of 0:00');
    }
    fixture.destroy();
  });

  it('emits Download then Share for the current item and hides Download without a URL', () => {
    const item = makeItem('a', { download: '/a.mp3' });
    const { fixture, component } = setup([item], 'a');
    const downloads: AudioQueueItem[] = [];
    const shares: AudioQueueItem[] = [];
    component.downloadTrack.subscribe((value) => downloads.push(value));
    component.shareTrack.subscribe((value) => shares.push(value));

    const actions = Array.from(
      fixture.nativeElement.querySelectorAll('.audio-player-actions button'),
    ) as HTMLButtonElement[];
    expect(actions.length).toBe(2);
    expect(actions[0].getAttribute('data-testid')).toBe('audio-player-download');
    expect(actions[1].getAttribute('data-testid')).toBe('audio-player-share');
    expect(actions[0].textContent).toContain('Download');
    expect(actions[1].textContent).toContain('Share');

    actions[0].click();
    actions[1].click();
    expect(downloads).toEqual([item]);
    expect(shares).toEqual([item]);
    fixture.destroy();

    const noUrl = setup([makeItem('b', { download: '' })], 'b');
    expect(
      noUrl.fixture.nativeElement.querySelector('[data-testid="audio-player-download"]'),
    ).toBeNull();
    expect(
      noUrl.fixture.nativeElement.querySelector('[data-testid="audio-player-share"]'),
    ).not.toBeNull();
    noUrl.fixture.destroy();
  });

  it('renders No songs to play and no transport for an empty queue', () => {
    const { fixture } = setup([], null);
    const root = fixture.nativeElement.querySelector('.audio-player-container');
    expect(root.textContent).toContain('No songs to play.');
    expect(root.querySelector('.audio-player-empty')).not.toBeNull();
    expect(root.querySelector('.audio-player-native')).toBeNull();
    expect(root.querySelector('.audio-player-controls')).toBeNull();
    expect(root.querySelector('audio')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.querySelector('.audio-player-actions')).toBeNull();
    fixture.destroy();
  });

  it('pauses, removes src, calls load, and invalidates a pending play token on destroy', async () => {
    const { fixture, component, audio } = setup([makeItem('a')], 'a');
    const play = playMock();
    const pause = audio.pause as unknown as ReturnType<typeof vi.fn>;
    const load = audio.load as unknown as ReturnType<typeof vi.fn>;

    component.togglePlay();
    let rejectPlay!: (reason?: unknown) => void;
    play.mockImplementationOnce(function (this: HTMLMediaElement) {
      Object.defineProperty(this, 'paused', { configurable: true, value: false });
      return new Promise<void>((_, reject) => {
        rejectPlay = reject;
      });
    });
    component.togglePlay();
    pause.mockClear();
    load.mockClear();

    fixture.destroy();

    expect(pause).toHaveBeenCalled();
    expect(audio.hasAttribute('src')).toBe(false);
    expect(load).toHaveBeenCalled();

    component.isPlaying = true;
    rejectPlay(new Error('aborted'));
    await Promise.resolve();
    await Promise.resolve();
    expect(component.isPlaying).toBe(true);
  });

  it('keeps focusable transport controls in DOM order with accessible labels and pressed states', () => {
    const { fixture } = setup([makeItem('a'), makeItem('b')], 'a');
    const root = fixture.nativeElement as HTMLElement;
    const selectors = [
      '.audio-player-prev',
      '.audio-player-toggle',
      '.audio-player-next',
      '.audio-player-seek',
      '.audio-player-mute',
      '.audio-player-volume',
    ];
    const controls = Array.from(
      root.querySelectorAll<HTMLElement>(selectors.join(',')),
    );
    expect(controls.length).toBe(6);
    selectors.forEach((selector, index) => {
      expect(controls[index].matches(selector)).toBe(true);
    });

    expect(controls[0].getAttribute('aria-label')).toBe('Previous song');
    expect(controls[1].getAttribute('aria-label')).toBe('Pause');
    expect(controls[2].getAttribute('aria-label')).toBe('Next song');
    expect(controls[3].getAttribute('aria-label')).toBe('Seek');
    expect(controls[4].getAttribute('aria-label')).toBe('Mute');
    expect(controls[5].getAttribute('aria-label')).toBe('Volume');
    expect(controls[1].getAttribute('aria-pressed')).toBe('true');
    expect(controls[4].getAttribute('aria-pressed')).toBe('false');
    fixture.destroy();
  });
});
