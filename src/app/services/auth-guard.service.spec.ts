import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom, Subject } from 'rxjs';
import { vi } from 'vitest';
import { AuthGuardService } from './auth-guard.service';
import { AuthService } from './auth.service';

describe('AuthGuardService', () => {
  let service: AuthGuardService;
  let user$: Subject<any>;
  let authResolved$: Subject<boolean>;
  let signedOutFlag: boolean;
  let createUrlTree: ReturnType<typeof vi.fn>;
  const route = {} as any;
  const state = { url: '/family-trees/archive-1' } as any;

  beforeEach(() => {
    user$ = new Subject<any>();
    authResolved$ = new Subject<boolean>();
    signedOutFlag = false;
    createUrlTree = vi.fn((commands: string[], extras: any) => ({ commands, extras }));

    TestBed.configureTestingModule({
      providers: [
        AuthGuardService,
        {
          provide: AuthService,
          useValue: {
            userObservable: user$.asObservable(),
            authResolved$: authResolved$.asObservable(),
            isSignedOut: () => signedOutFlag,
          },
        },
        { provide: Router, useValue: { createUrlTree } },
      ]
    });

    service = TestBed.inject(AuthGuardService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('waits for auth to resolve before allowing a signed-in user', async () => {
    const result = firstValueFrom(service.canActivate(route, state));

    expect(createUrlTree).not.toHaveBeenCalled();

    user$.next({ id: 'u1' });

    await expect(result).resolves.toBe(true);
    expect(createUrlTree).not.toHaveBeenCalled();
  });

  it('redirects as soon as auth resolves signed out', async () => {
    signedOutFlag = true;

    const result = firstValueFrom(service.canActivate(route, state));
    authResolved$.next(true);

    await expect(result).resolves.toEqual({
      commands: ['/signin'],
      extras: { queryParams: { returnUrl: '/family-trees/archive-1' } },
    });
    expect(createUrlTree).toHaveBeenCalledWith(['/signin'], {
      queryParams: { returnUrl: '/family-trees/archive-1' },
    });
  });

  it('does not treat a signed-in auth resolution as signed out', async () => {
    signedOutFlag = false;

    const result = firstValueFrom(service.canActivate(route, state));
    authResolved$.next(true);

    expect(createUrlTree).not.toHaveBeenCalled();

    user$.next({ id: 'u1' });

    await expect(result).resolves.toBe(true);
    expect(createUrlTree).not.toHaveBeenCalled();
  });
});
