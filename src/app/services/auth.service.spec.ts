import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AuthService } from './auth.service';
import { RtdbService } from './rtdb.service';
import { RoutingService } from './routing.service';
import { PromptModalService } from './prompt-modal.service';

describe('AuthService', () => {
  let service: AuthService;
  let rtdbSpy: jasmine.SpyObj<RtdbService>;

  beforeEach(() => {
    rtdbSpy = jasmine.createSpyObj('RtdbService', ['object', 'createPushId']);
    rtdbSpy.object.and.returnValue({
      valueChanges: () => of({ id: 'u1', name: 'Ada', roles: { user: true, admin: true } }),
      update: jasmine.createSpy('update'),
      set: jasmine.createSpy('set'),
      remove: jasmine.createSpy('remove'),
    });

    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: RtdbService, useValue: rtdbSpy },
        { provide: RoutingService, useValue: jasmine.createSpyObj('RoutingService', ['NavigateToPromotedRoute', 'RefreshCurrentRoute', 'NavigateToRoute', 'setFavoriteRoute']) },
        { provide: PromptModalService, useValue: { openDialog: jasmine.createSpy('openDialog') } },
      ]
    });

    localStorage.clear();
    sessionStorage.clear();
    service = TestBed.inject(AuthService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('remembers only safe returnUrl paths and consumes them once', () => {
    service.rememberReturnUrl('//evil.com');
    service.rememberReturnUrl('https://evil.com');
    expect(service.consumeReturnUrl()).toBeNull();

    service.rememberReturnUrl('/family-trees/archive-1');
    expect(sessionStorage.getItem('authReturnUrl')).toBe('/family-trees/archive-1');
    expect(service.consumeReturnUrl()).toBe('/family-trees/archive-1');
    expect(service.consumeReturnUrl()).toBeNull();
  });


  it('isUserSignedIn reads the cached user from localStorage', () => {
    expect(service.isUserSignedIn()).toBe(false);
    localStorage.setItem('user', JSON.stringify({ id: 'u1', name: 'Ada' }));
    expect(service.isUserSignedIn()).toBe(true);
  });

  it('isUserAdmin is true only when the cached user has the admin role', () => {
    localStorage.setItem('user', JSON.stringify({ id: 'u1', roles: { admin: true } }));
    expect(service.isUserAdmin()).toBe(true);

    localStorage.setItem('user', JSON.stringify({ id: 'u2', roles: { admin: false } }));
    expect(service.isUserAdmin()).toBe(false);
  });

  it('ignores corrupt cached user JSON without throwing', () => {
    localStorage.setItem('user', '{not-json');
    expect(service.getCachedUser()).toBeNull();
    expect(service.isUserSignedIn()).toBe(false);
    expect(service.isUserAdmin()).toBe(false);
    expect(service.isUserApproved()).toBe(false);
  });

  it('returns null and false when the cached user key is missing', () => {
    localStorage.removeItem('user');
    expect(service.getCachedUser()).toBeNull();
    expect(service.isUserSignedIn()).toBe(false);
    expect(service.isUserAdmin()).toBe(false);
    expect(service.isUserApproved()).toBe(false);
  });

  it('updateUser emits the user, writes through RTDB and caches in localStorage', () => {
    const user = { id: 'u1', name: 'Ada', roles: { user: true, admin: true } };
    let emitted: any;
    service.userObservable.subscribe(u => (emitted = u));

    service.updateUser(user as any);

    const updateSpy = rtdbSpy.object('users/u1').update as any;
    const payload = updateSpy.mock.calls[0][0];
    expect(emitted).toBe(user);
    expect(rtdbSpy.object).toHaveBeenCalledWith('users/u1');
    expect(payload).toEqual(expect.objectContaining({ id: 'u1', name: 'Ada' }));
    expect(typeof payload.dateLastActive).toBe('number');
    expect(JSON.parse(localStorage.getItem('user')!)).toEqual(user);
  });

  it('updateUser rejects when the RTDB write fails', async () => {
    const user = { id: 'u2', name: 'Grace' };
    const updateSpy = rtdbSpy.object('users/u2').update as unknown as jasmine.Spy;
    updateSpy.and.returnValue(Promise.reject(new Error('write failed')));

    await expect(service.updateUser(user as any)).rejects.toThrow('write failed');
  });

  it('getUserNameById returns the name from the user record', () => {
    expect(service.getUserNameById('u1')).toBe('Ada');
    expect(rtdbSpy.object).toHaveBeenCalledWith('users/u1');
  });

  it('clears the cached user and shell user when Firebase reports signed out', async () => {
    vi.resetModules();
    vi.doMock('firebase/auth', async (importOriginal) => {
      const actual = await importOriginal<typeof import('firebase/auth')>();
      return { ...actual, onAuthStateChanged: vi.fn() };
    });
    const firebaseAuth = await import('firebase/auth');
    let onSignedOut: (user: unknown) => void = () => {};
    (firebaseAuth.onAuthStateChanged as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (_auth: unknown, cb: (user: unknown) => void) => {
        onSignedOut = cb;
        return () => {};
      },
    );
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const fresh = new FreshAuthService(rtdbSpy as any, { auth: {} } as any, {} as any, { setFavoriteRoute: vi.fn() } as any, {} as any);

    localStorage.setItem('user', JSON.stringify({ id: 'u1', name: 'Ada' }));
    let emitted: any;
    fresh.userObservable.subscribe((u: any) => (emitted = u));

    onSignedOut(null);

    expect(localStorage.getItem('user')).toBeNull();
    expect(emitted).toEqual({});
  });
});
