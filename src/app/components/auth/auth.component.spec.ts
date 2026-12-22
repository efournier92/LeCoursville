import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { BehaviorSubject, of } from 'rxjs';
import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AuthComponent } from './auth.component';
import { AuthService } from '../../services/auth.service';
import { FeatureFlagsService } from '../../services/feature-flags.service';
import { RoutingService } from '../../services/routing.service';

describe('AuthComponent', () => {
  let component: AuthComponent;
  let fixture: ComponentFixture<AuthComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [AuthComponent],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AuthComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('toggles password visibility', () => {
    expect(component.showPassword).toBe(false);
    component.togglePasswordVisibility();
    expect(component.showPassword).toBe(true);
    component.togglePasswordVisibility();
    expect(component.showPassword).toBe(false);
  });

  describe('mapResetError', () => {
    const map = (code: string) => (component as any).mapResetError(code);

    it('maps an unknown account without leaking sign-in details', () => {
      expect(map('auth/user-not-found')).toBe('No account found for that email.');
    });

    it('maps a malformed email', () => {
      expect(map('auth/invalid-email')).toBe('No account found for that email.');
    });

    it('falls back to a generic reset failure', () => {
      expect(map('auth/internal-error')).toBe("Couldn't send the reset email. Try again.");
    });
  });

  describe('mapAuthError', () => {
    const map = (code: string) => (component as any).mapAuthError(code);

    it('maps invalid-action-code', () => {
      expect(map('auth/invalid-action-code')).toBe(
        'That reset link is invalid. Request a new one.'
      );
    });

    it('maps expired-action-code', () => {
      expect(map('auth/expired-action-code')).toBe(
        'That reset link has expired. Request a new one.'
      );
    });

    it('maps account-exists-with-different-credential', () => {
      expect(map('auth/account-exists-with-different-credential')).toBe(
        'An account already exists for this email. Sign in with your email and password.'
      );
    });

    it('maps popup-blocked', () => {
      expect(map('auth/popup-blocked')).toBe(
        'Your browser blocked the Google sign-in popup. Allow popups and try again.'
      );
    });

    it('maps popup-closed-by-user', () => {
      expect(map('auth/popup-closed-by-user')).toBe(
        'Google sign-in was cancelled.'
      );
    });

    it('maps operation-not-allowed', () => {
      expect(map('auth/operation-not-allowed')).toBe(
        'Google sign-in is not available right now.'
      );
    });

    it('maps signup errors to friendly messages', () => {
      expect(map('auth/email-already-in-use')).toBe(
        'An account already exists for that email. Sign in instead.'
      );
      expect(map('auth/weak-password')).toBe('Password must be at least 8 characters.');
      expect(map('auth/invalid-email')).toBe('That email address looks invalid.');
    });
  });

  describe('returnNote', () => {
    it('treats bare family routes as family pages', () => {
      for (const url of ['/family-trees', '/family-explorer']) {
        (component as any).returnUrl = url;
        expect(component.returnNote).toBe('Sign in or create an account to open this family page.');
      }
      (component as any).returnUrl = '/calendar';
      expect(component.returnNote).toBe('Sign in to continue to the page you opened.');
    });
  });

  describe('create account mode', () => {
    it('defaults to Sign In and switches submit copy', () => {
      expect(component.isCreateAccount).toBe(false);
      expect(component.submitLabel).toBe('Sign In');
      component.setMode('create');
      expect(component.isCreateAccount).toBe(true);
      expect(component.submitLabel).toBe('Create Account');
    });
  });
});

// Separate module scope because AuthService is replaced with a mock: the real
// service's getRedirectResult() rejects under the test Firebase, so it would
// emit "auth/unknown" before the redirect error under test can arrive.
describe('AuthComponent redirect errors', () => {
  let component: AuthComponent;
  let fixture: ComponentFixture<AuthComponent>;
  let redirectError: BehaviorSubject<string | null>;

  beforeEach(() => {
    redirectError = new BehaviorSubject<string | null>(null);
    TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [AuthComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: AuthService,
          useValue: {
            userObservable: of({}),
            authResolved$: of(false),
            redirectError$: redirectError.asObservable(),
            getCachedUser: () => null,
            isSignedOut: () => true,
          },
        },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AuthComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('maps a redirect error onto component.error', () => {
    redirectError.next('auth/account-exists-with-different-credential');
    expect(component.error).toBe(
      'An account already exists for this email. Sign in with your email and password.'
    );
  });
});

describe('AuthComponent favorite feature', () => {
  let component: AuthComponent;
  let fixture: ComponentFixture<AuthComponent>;
  let user$: BehaviorSubject<any>;
  let flags$: BehaviorSubject<any>;
  let updateUser: ReturnType<typeof vi.fn>;
  let destinations: { label: string; route: string }[];

  function build(user: any): void {
    user$ = new BehaviorSubject<any>(user);
    flags$ = new BehaviorSubject<any>({});
    updateUser = vi.fn().mockResolvedValue(undefined);
    destinations = [
      { label: 'Calendar', route: '/calendar' },
      { label: 'Photos', route: '/photos' },
      { label: 'Upload', route: '/upload' },
    ];
    TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      declarations: [AuthComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {
          provide: AuthService,
          useValue: {
            userObservable: user$.asObservable(),
            authResolved$: of(false),
            redirectError$: of(null),
            getCachedUser: () => user,
            isSignedOut: () => false,
            updateUser,
          },
        },
        {
          provide: FeatureFlagsService,
          useValue: {
            getFeatureFlag: () => of({ enabled: true }),
            getAllFeatureFlags: () => flags$.asObservable(),
            getEnabledNavDestinations: () => destinations,
          },
        },
        {
          provide: RoutingService,
          useValue: {
            NavigateToSignIn: vi.fn(),
            setFavoriteRoute: vi.fn(),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AuthComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('shows the select only for an approved user', () => {
    build({ id: 'u1', roles: { user: true }, prefs: {} });
    expect(component.isApprovedAccount).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-testid="account-favorite-feature"]')).toBeTruthy();
  });

  it('hides the select for a pending user', () => {
    build({ id: 'u1', roles: {}, prefs: {} });
    expect(component.isApprovedAccount).toBe(false);
    expect(fixture.nativeElement.querySelector('[data-testid="account-favorite-feature"]')).toBeNull();
  });

  it('offers one option per enabled destination plus the promoted-route fallback', () => {
    build({ id: 'u1', roles: { user: true }, prefs: {} });
    expect(component.favoriteDestinations).toEqual(destinations);
    const options = fixture.nativeElement.querySelectorAll('mat-option');
    expect(options.length).toBe(destinations.length + 1);
    expect(options[0].textContent).toContain('(Default)');
  });

  it('places the favorite feature above the account actions', () => {
    build({ id: 'u1', roles: { user: true }, prefs: {} });
    const favorite = fixture.nativeElement.querySelector('.account-favorite');
    const actions = fixture.nativeElement.querySelector('.account-action-bar');
    expect(favorite).toBeTruthy();
    expect(actions).toBeTruthy();
    expect(favorite.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('selects the saved route while it is an offered option', () => {
    build({ id: 'u1', roles: { user: true }, prefs: { favoriteFeature: '/calendar' } });
    expect(component.selectedFavoriteRoute).toBe('/calendar');
  });

  it('falls back to None when the saved route is not an offered option', () => {
    build({ id: 'u1', roles: { user: true }, prefs: { favoriteFeature: '/chat' } });
    expect(component.selectedFavoriteRoute).toBe('');
  });

  it('persists the choice while preserving existing prefs, and clears with none', async () => {
    build({
      id: 'u1',
      roles: { user: true },
      prefs: { theme: 'dark', calendar: { showBirthdays: true } },
    });

    await component.onFavoriteFeatureChange('/calendar');
    expect(updateUser).toHaveBeenCalledWith(jasmine.objectContaining({
      id: 'u1',
      prefs: {
        theme: 'dark',
        calendar: { showBirthdays: true },
        favoriteFeature: '/calendar',
      },
    }));

    await component.onFavoriteFeatureChange('');
    expect(updateUser).toHaveBeenLastCalledWith(jasmine.objectContaining({
      prefs: jasmine.objectContaining({ favoriteFeature: null }),
    }));
  });
});
