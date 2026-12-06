import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { FeatureFlagsService } from './feature-flags.service';
import { RtdbService } from './rtdb.service';

describe('FeatureFlagsService', () => {
  let service: FeatureFlagsService;
  let rtdbSpy: jasmine.SpyObj<RtdbService>;

  beforeEach(() => {
    rtdbSpy = jasmine.createSpyObj('RtdbService', ['object', 'list', 'createPushId']);
    const refs: Record<string, unknown> = {};
    (rtdbSpy.object as jasmine.Spy).and.callFake((path: string) => {
      refs[path] ??= {
        valueChanges: () => of(path === 'features' ? { photos: { enabled: true } } : null),
        set: jasmine.createSpy('set').and.returnValue(Promise.resolve()),
        update: jasmine.createSpy('update').and.returnValue(Promise.resolve()),
        remove: jasmine.createSpy('remove').and.returnValue(Promise.resolve()),
      };
      return refs[path];
    });
    (rtdbSpy.list as jasmine.Spy).and.returnValue({
      valueChanges: () => of([]),
      snapshotChanges: () => of([]),
    });
    (rtdbSpy.createPushId as jasmine.Spy).and.returnValue('push-id');

    TestBed.configureTestingModule({
      providers: [
        FeatureFlagsService,
        { provide: RtdbService, useValue: rtdbSpy },
      ]
    });

    service = TestBed.inject(FeatureFlagsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('writes feature flag audit rows under a push id', async () => {
    const record = {
      flagId: 'chat',
      field: 'enabled' as const,
      from: true,
      to: false,
      actorUid: 'admin-1',
      actorEmail: 'admin@e2e.local',
      at: 1,
    };

    await service.addFeatureFlagAudit(record);

    expect(rtdbSpy.object).toHaveBeenCalledWith('featureFlagAudit/push-id');
    expect(rtdbSpy.object('featureFlagAudit/push-id').set).toHaveBeenCalledWith(record);
  });

  it('reads the feature flag audit history from the audit path', () => {
    service.getFeatureFlagAudit().subscribe(() => undefined);

    expect(rtdbSpy.list).toHaveBeenCalledWith('featureFlagAudit');
  });

  it('lists enabled nav destinations deduped by route and excludes non-nav flags', () => {
    const destinations = service.getEnabledNavDestinations();
    const routes = destinations.map(d => d.route);
    const account = destinations.find(d => d.route === '/account');
    const root = destinations.find(d => d.route === '/');
    const upload = destinations.find(d => d.route === '/upload');

    expect(routes.filter(r => r === '/calendar').length).toBe(1);
    expect(routes.filter(r => r === '/photos').length).toBe(1);
    expect(account).toBeUndefined();
    expect(root).toBeUndefined();
    expect(upload?.label).toBe('Upload');
  });

  it('filters nav destinations by explicit flag values', () => {
    (service as any).flagsSubject.next({
      photos: { enabled: true },
      chat: { enabled: false },
    });

    const routes = service.getEnabledNavDestinations().map(d => d.route);
    expect(routes).toContain('/photos');
    expect(routes).not.toContain('/chat');
    expect(service.isEnabledNavRoute('/photos')).toBe(true);
    expect(service.isEnabledNavRoute('/chat')).toBe(false);
  });

  it('treats a missing flag as its default', () => {
    (service as any).flagsSubject.next({});

    // calendar has no defaultEnabled:false, so its default is on.
    expect(service.isEnabledNavRoute('/calendar')).toBe(true);
    expect(service.isEnabledNavRoute('/upload')).toBe(true);
    expect(service.isEnabledNavRoute('/chat')).toBe(true);
  });

  it('loads flags and exposes flagsReady', async () => {
    await new Promise<void>((resolve) => {
      service.flagsReady().subscribe(ready => {
        expect(ready).toBe(true);
        service.getAllFeatureFlags().subscribe(flags => {
          expect(flags['photos']?.enabled).toBe(true);
          resolve();
        });
      });
    });
  });
});
