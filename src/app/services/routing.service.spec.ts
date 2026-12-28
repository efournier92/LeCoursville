import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject } from 'rxjs';
import { RoutingService } from './routing.service';
import { FeatureFlagsService } from './feature-flags.service';
import { environment } from 'src/environments/environment';

describe('RoutingService', () => {
  let service: RoutingService;
  let promotedRoute$: BehaviorSubject<string | null>;
  let pendingRoute$: BehaviorSubject<string | null>;
  let enabledRoutes: Set<string>;

  beforeEach(() => {
    promotedRoute$ = new BehaviorSubject<string | null>(null);
    pendingRoute$ = new BehaviorSubject<string | null>(null);
    enabledRoutes = new Set();
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      providers: [
        {
          provide: FeatureFlagsService,
          useValue: {
            getPromotedRoute: () => promotedRoute$.asObservable(),
            getPendingPromotedRoute: () => pendingRoute$.asObservable(),
            isEnabledNavRoute: (route: string) => enabledRoutes.has(route),
          },
        },
      ],
    });
    service = TestBed.inject(RoutingService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('NavigateToAdminFeatures() navigates to /admin/features', () => {
    const navigateSpy = spyOn(service, 'NavigateToRoute');
    service.NavigateToAdminFeatures();
    expect(navigateSpy).toHaveBeenCalledWith('/admin/features');
  });

  it('returns the approved promoted route for an approved user', () => {
    promotedRoute$.next('/expressions');

    expect(service.getPromotedRoute(true)).toBe('/expressions');
  });

  it('falls back to the environment route for an /admin promoted route', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    promotedRoute$.next('/admin/users');

    expect(service.getPromotedRoute(true)).toBe(environment.promotedRoute);
    expect(service.getPromotedRoute(true)).toBe(environment.promotedRoute);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('falls back to the environment route when root or sign-in is promoted', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    promotedRoute$.next('/');

    expect(service.getPromotedRoute(true)).toBe(environment.promotedRoute);
    promotedRoute$.next('/signin');
    expect(service.getPromotedRoute(true)).toBe(environment.promotedRoute);
    warnSpy.mockRestore();
  });

  it('returns the pending route for a pending user', () => {
    pendingRoute$.next('/photos');

    expect(service.getPromotedRoute(false)).toBe('/photos');
  });

  for (const route of ['/calendar', '/expressions', '/upload']) {
    it(`rejects approved-only route ${route} for a pending user and warns`, () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      pendingRoute$.next(route);

      expect(service.getPromotedRoute(false)).toBe(environment.promotedRoutePending);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      warnSpy.mockRestore();
    });
  }

  it('uses an enabled favorite over the promoted route', () => {
    promotedRoute$.next('/photos');
    enabledRoutes.add('/calendar');
    service.setFavoriteRoute('/calendar');

    expect(service.getPromotedRoute(true)).toBe('/calendar');
  });

  it('ignores a disabled favorite and falls back to the promoted route', () => {
    promotedRoute$.next('/photos');
    service.setFavoriteRoute('/chat');

    expect(service.getPromotedRoute(true)).toBe('/photos');
  });

  it('keeps pending users on the pending route even with a favorite set', () => {
    pendingRoute$.next('/photos');
    enabledRoutes.add('/calendar');
    service.setFavoriteRoute('/calendar');

    expect(service.getPromotedRoute(false)).toBe('/photos');
  });

  it('rejects root, sign-in, admin, and protocol-relative favorites', () => {
    promotedRoute$.next('/photos');
    enabledRoutes.add('/');
    enabledRoutes.add('/signin');
    enabledRoutes.add('/admin/x');
    enabledRoutes.add('//evil.com');

    for (const route of ['/', '/signin', '/admin/x', '//evil.com']) {
      service.setFavoriteRoute(route);
      expect(service.getPromotedRoute(true)).toBe('/photos');
    }
  });
});
