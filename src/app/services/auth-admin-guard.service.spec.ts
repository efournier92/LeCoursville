import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject, firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AuthAdminGuardService } from './auth-admin-guard.service';
import { AuthService } from './auth.service';
import { RoutingService } from './routing.service';

describe('AuthAdminGuardService', () => {
  let service: AuthAdminGuardService;
  let routingSpy: jasmine.SpyObj<RoutingService>;
  let user$: Subject<any>;
  let authResolved$: Subject<boolean>;
  let signedOutFlag: boolean;
  let parseUrl: ReturnType<typeof vi.fn>;
  let createUrlTree: ReturnType<typeof vi.fn>;
  const route = {} as any;
  const state = { url: '/admin/support' } as any;

  beforeEach(() => {
    routingSpy = jasmine.createSpyObj('RoutingService', ['NavigateToSignIn', 'getPromotedRoute']);
    routingSpy.getPromotedRoute.mockReturnValue('/calendar');
    user$ = new Subject<any>();
    authResolved$ = new Subject<boolean>();
    signedOutFlag = false;
    parseUrl = vi.fn((url: string) => ({ url }));
    createUrlTree = vi.fn((commands: string[], extras: any) => ({ commands, extras }));

    TestBed.configureTestingModule({
      providers: [
        AuthAdminGuardService,
        { provide: AuthService, useValue: { userObservable: user$.asObservable(), authResolved$: authResolved$.asObservable(), isSignedOut: () => signedOutFlag } },
        { provide: RoutingService, useValue: routingSpy },
        { provide: Router, useValue: { parseUrl, createUrlTree } },
      ]
    });

    service = TestBed.inject(AuthAdminGuardService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('canActivate allows RTDB-backed admins through', async () => {
    const result = firstValueFrom(service.canActivate(route, state));
    user$.next({ id: 'u1', roles: { admin: true } });
    expect(await result).toBe(true);
    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();
  });

  it('canActivate allows supers through even without the admin flag', async () => {
    const result = firstValueFrom(service.canActivate(route, state));
    user$.next({ id: 'u3', roles: { super: true } });
    expect(await result).toBe(true);
    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();
  });

  it('canActivate redirects a signed-in non-admin to the promoted route', async () => {
    const result = firstValueFrom(service.canActivate(route, state));
    user$.next({ id: 'u2', roles: { user: true } });
    expect(await result).toEqual({ url: '/calendar' });
    expect(routingSpy.getPromotedRoute).toHaveBeenCalledWith(true);
    expect(parseUrl).toHaveBeenCalledWith('/calendar');
    expect(createUrlTree).not.toHaveBeenCalled();
    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();
  });

  it('canActivate sends a pending non-admin to the pending promoted route', async () => {
    const result = firstValueFrom(service.canActivate(route, state));
    user$.next({ id: 'u4', roles: {} });
    expect(await result).toEqual({ url: '/calendar' });
    expect(routingSpy.getPromotedRoute).toHaveBeenCalledWith(false);
    expect(parseUrl).toHaveBeenCalledWith('/calendar');
  });

  it('canActivate redirects to sign-in with the attempted URL when no RTDB user record arrives (timeout)', async () => {
    vi.useFakeTimers();
    try {
      const result = firstValueFrom(service.canActivate(route, { url: '/admin/support' } as any));
      // Initial empty record is filtered out; the guard then hits its 180s timeout.
      user$.next({});
      await vi.advanceTimersByTimeAsync(180_001);
      expect(await result).toEqual({
        commands: ['/signin'],
        extras: { queryParams: { returnUrl: '/admin/support' } },
      });
      expect(createUrlTree).toHaveBeenCalledWith(['/signin'], {
        queryParams: { returnUrl: '/admin/support' },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('redirects a signed-out visitor as soon as auth resolves, without waiting the timeout', async () => {
    signedOutFlag = true;
    const result = firstValueFrom(service.canActivate(route, { url: '/admin/support' } as any));
    authResolved$.next(true);
    expect(await result).toEqual({
      commands: ['/signin'],
      extras: { queryParams: { returnUrl: '/admin/support' } },
    });
  });
});
