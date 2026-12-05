import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Subject } from 'rxjs';
import { AuthGuardService } from './auth-guard.service';
import { AuthService } from './auth.service';
import { RoutingService } from './routing.service';

describe('AuthGuardService', () => {
  let service: AuthGuardService;
  let routingSpy: jasmine.SpyObj<RoutingService>;
  let user$: Subject<any>;
  let authResolved$: Subject<boolean>;
  let signedOutFlag: boolean;

  beforeEach(() => {
    routingSpy = jasmine.createSpyObj('RoutingService', ['NavigateToSignIn']);
    user$ = new Subject<any>();
    authResolved$ = new Subject<boolean>();
    signedOutFlag = false;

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
        { provide: RoutingService, useValue: routingSpy },
      ]
    });

    service = TestBed.inject(AuthGuardService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('waits for auth to resolve before allowing a signed-in user', async () => {
    const result = firstValueFrom(service.canActivate());

    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();

    user$.next({ id: 'u1' });

    await expect(result).resolves.toBe(true);
    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();
  });

  it('redirects as soon as auth resolves signed out', async () => {
    signedOutFlag = true;

    const result = firstValueFrom(service.canActivate());
    authResolved$.next(true);

    await expect(result).resolves.toBe(false);
    expect(routingSpy.NavigateToSignIn).toHaveBeenCalled();
  });

  it('does not treat a signed-in auth resolution as signed out', async () => {
    signedOutFlag = false;

    const result = firstValueFrom(service.canActivate());
    authResolved$.next(true);

    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();

    user$.next({ id: 'u1' });

    await expect(result).resolves.toBe(true);
    expect(routingSpy.NavigateToSignIn).not.toHaveBeenCalled();
  });
});
