import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject, firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { ApprovedGuardService } from './approved-guard.service';
import { AuthService } from './auth.service';

describe('ApprovedGuardService', () => {
  let service: ApprovedGuardService;
  let user$: Subject<any>;
  let parseUrl: ReturnType<typeof vi.fn>;
  let rememberReturnUrl: ReturnType<typeof vi.fn>;
  const route = {} as any;

  beforeEach(() => {
    user$ = new Subject<any>();
    parseUrl = vi.fn((url: string) => ({ url }));
    rememberReturnUrl = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        ApprovedGuardService,
        {
          provide: AuthService,
          useValue: {
            userObservable: user$.asObservable(),
            rememberReturnUrl,
          },
        },
        { provide: Router, useValue: { parseUrl } },
      ],
    });

    service = TestBed.inject(ApprovedGuardService);
  });

  it('allows an approved user through', async () => {
    const result = firstValueFrom(
      service.canActivate(route, { url: '/family-trees/archive-1' } as any),
    );
    user$.next({ id: 'u1', roles: { user: true } });

    expect(await result).toBe(true);
    expect(parseUrl).not.toHaveBeenCalled();
    expect(rememberReturnUrl).not.toHaveBeenCalled();
  });

  it('redirects a pending user to /media and remembers the family deep link', async () => {
    const result = firstValueFrom(
      service.canActivate(route, { url: '/family-trees/archive-1' } as any),
    );
    user$.next({ id: 'u2', roles: {} });

    expect(await result).toEqual({ url: '/media' });
    expect(parseUrl).toHaveBeenCalledWith('/media');
    expect(rememberReturnUrl).toHaveBeenCalledWith('/family-trees/archive-1');
  });

  it('remembers a legacy family-explorer deep link for in-flight returnUrl compatibility', async () => {
    const result = firstValueFrom(
      service.canActivate(route, { url: '/family-explorer/archive-1' } as any),
    );
    user$.next({ id: 'u2', roles: {} });

    expect(await result).toEqual({ url: '/media' });
    expect(rememberReturnUrl).toHaveBeenCalledWith('/family-explorer/archive-1');
  });

  it('remembers bare family index links', async () => {
    for (const url of ['/family-trees', '/family-explorer']) {
      rememberReturnUrl.mockClear();
      const result = firstValueFrom(
        service.canActivate(route, { url } as any),
      );
      user$.next({ id: 'u2', roles: {} });
      expect(await result).toEqual({ url: '/media' });
      expect(rememberReturnUrl).toHaveBeenCalledWith(url);
    }
  });

  it('does not remember non-family approved-only routes', async () => {
    const result = firstValueFrom(
      service.canActivate(route, { url: '/people' } as any),
    );
    user$.next({ id: 'u2', roles: {} });

    expect(await result).toEqual({ url: '/media' });
    expect(rememberReturnUrl).not.toHaveBeenCalled();
  });
});
