import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, ViewChild, ElementRef } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { MatDialog } from "@angular/material/dialog";
import { AuthService } from "src/app/services/auth.service";
import { User, UserPrefs, isApprovedUser } from "src/app/models/user";
import { RoutingService } from "src/app/services/routing.service";
import { AnalyticsService } from "src/app/services/analytics.service";
import { ThemeService } from "src/app/services/theme.service";
import { RecoveryRequestComponent } from "src/app/components/recovery-request/recovery-request.component";
import { FeatureFlagsService } from "src/app/services/feature-flags.service";
import { isSuspiciousSignup } from "./signup-guard";
import { filter, map, take } from "rxjs/operators";
import { Observable, Subscription } from "rxjs";

@Component({
    selector: "app-auth",
    templateUrl: "./auth.component.html",
    styleUrls: ["./auth.component.scss"],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AuthComponent implements OnInit, OnDestroy {
  user: User;
  favoriteDestinations: { label: string; route: string }[] = [];
  isEditMode: boolean;
  showPassword = false;
  showHelp = false;
  // In-memory only: once help is used, the toggle stays retired until reload.
  helpToggleUsed = false;
  email = "";
  name = "";
  password = "";
  confirmPassword = "";
  signupCompany = "";
  isCreateAccount = false;
  loading = false;
  sendingReset = false;
  error = "";
  errorField: "email" | "name" | "password" | "confirmPassword" | "" = "";
  info = "";
  notice = "";
  isNotFound = false;
  isAccount = false;
  // True while a cached session is being restored: the page holds a neutral
  // interstitial so a returning user at "/" never flashes the login form
  // (or the account card) before the promoted-route redirect lands.
  awaitingSession = false;
  googleSignInEnabled$: Observable<boolean>;
  // Internal path a guard asked us to return to after sign-in (e.g. an admin
  // deep link). Null when absent or unsafe.
  private returnUrl: string | null = null;
  private createFormShownAt = 0;
  private favoriteFlagsSub: Subscription;
  @ViewChild('authEmail') authEmail?: ElementRef<HTMLInputElement>;

  constructor(
    private authService: AuthService,
    private routingService: RoutingService,
    private analyticsService: AnalyticsService,
    private themeService: ThemeService,
    private featureFlags: FeatureFlagsService,
    private dialog: MatDialog,
    private route: ActivatedRoute
  ) {}

  // LIFECYCLE HOOKS

  ngOnInit(): void {
    this.googleSignInEnabled$ = this.featureFlags.getFeatureFlag('googleSignIn').pipe(map(f => f?.enabled !== false));
    // Only accept a single-slash internal path: "//evil.com" and absolute URLs
    // are open-redirect vectors.
    const requestedReturnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (requestedReturnUrl && requestedReturnUrl.startsWith('/') && !requestedReturnUrl.startsWith('//')) {
      this.returnUrl = requestedReturnUrl;
    }
    this.isNotFound = !!this.route.snapshot.data['notFound'];
    this.isAccount = !!this.route.snapshot.data['account'];
    const cachedUser = this.authService.getCachedUser();
    // A signed-in user on an unknown or account URL stays put so its card can
    // render; everyone else is normalised back to the sign-in route. Keep the
    // current URL when a returnUrl is pending, or the normalisation would strip
    // the query parameter before sign-in.
    if (!this.returnUrl && !((this.isNotFound || this.isAccount) && cachedUser?.id)) {
      this.routingService.NavigateToSignIn();
    }
    this.isEditMode = false;
    this.awaitingSession = !!cachedUser?.id;
    this.authService.authResolved$.subscribe((resolved: boolean) => {
      // Firebase says there is no session: show the real login form.
      if (resolved && this.authService.isSignedOut()) {
        this.awaitingSession = false;
        // A stale cached session must not leave the login form on a deep URL.
        if (this.isNotFound || this.isAccount) {
          this.routingService.NavigateToSignIn();
        }
      }
    });
    this.subscribeToUserObservable();
    this.favoriteFlagsSub = this.featureFlags.getAllFeatureFlags().subscribe(() => {
      this.favoriteDestinations = this.featureFlags.getEnabledNavDestinations();
    });
    // A Google redirect returns on a fresh load, so its failure is only
    // knowable here — surface it through the popup path's mapping.
    this.authService.redirectError$.pipe(
      filter((code: string | null) => !!code),
      take(1),
    ).subscribe((code: string) => {
      this.error = this.mapAuthError(code);
    });
    this.analyticsService.logEvent("component_load_auth", {});
  }

  ngOnDestroy(): void {
    this.favoriteFlagsSub?.unsubscribe();
  }

  // SUBSCRIPTIONS

  private subscribeToUserObservable() {
    this.authService.userObservable.pipe(
      filter((user: any) => !!user?.id),
    ).subscribe((user: User) => {
      this.user = user;
      // Real record landed; the redirect is in flight. If it is slow, the
      // account card is the honest state, not the interstitial.
      this.awaitingSession = false;
    });
  }

  // PUBLIC METHODS

  togglePasswordVisibility(): void {
    this.showPassword = !this.showPassword;
  }

  toggleHelp(): void {
    this.showHelp = true;
    this.helpToggleUsed = true;
  }

  get submitLabel(): string {
    if (this.loading) {
      return this.isCreateAccount ? "Creating Account…" : "Signing In…";
    }
    return this.isCreateAccount ? "Create Account" : "Sign In";
  }

  get returnNote(): string {
    if (!this.returnUrl) {
      return "";
    }
    // Legacy returnUrl values may arrive from links shared before the rename.
    const family = /^\/(?:family-trees|family-explorer)(?:[/?#]|$)/.test(this.returnUrl);
    if (this.isCreateAccount) {
      return family
        ? "New accounts are reviewed before opening family pages and will continue there once approved."
        : "New accounts are reviewed before opening member pages and will continue there once approved.";
    }
    return family
      ? "Sign in or create an account to open this family page."
      : "Sign in to continue to the page you opened.";
  }

  onRetypeEmail(): void {
    this.applyMode("signin");
    this.authEmail?.nativeElement?.focus();
    this.authEmail?.nativeElement?.select();
  }

  setMode(mode: "signin" | "create"): void {
    // Switching mid-request would rewrite the submit label and clear the
    // password while the auth call is still in flight.
    if (this.loading) {
      return;
    }
    this.applyMode(mode);
  }

  private applyMode(mode: "signin" | "create"): void {
    this.isCreateAccount = mode === "create";
    this.showHelp = false;
    this.error = "";
    this.errorField = "";
    this.info = "";
    this.notice = "";
    this.password = "";
    this.confirmPassword = "";
    this.signupCompany = "";
    this.createFormShownAt = mode === "create" ? Date.now() : 0;
  }

  onModeKeydown(event: KeyboardEvent, mode: "signin" | "create"): void {
    const modes: ("signin" | "create")[] = ["signin", "create"];
    const current = modes.indexOf(mode);
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = event.key === "ArrowRight"
        ? (current + 1) % modes.length
        : (current - 1 + modes.length) % modes.length;
      this.setMode(modes[next]);
      const target = event.currentTarget as HTMLElement | null;
      const sibling = target?.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[next];
      sibling?.focus();
    }
  }

  async onSubmit(): Promise<void> {
    if (this.isCreateAccount) {
      return this.onCreateAccount();
    }
    return this.onSignIn();
  }

  async onCreateAccount(): Promise<void> {
    if (!this.email.trim() || !this.password) {
      this.error = "Enter your email and password.";
      this.errorField = "email";
      return;
    }
    if (!this.name.trim()) {
      this.error = "Enter your name so an admin can identify you.";
      this.errorField = "name";
      return;
    }
    if (this.password.length < 8) {
      this.error = "Password must be at least 8 characters.";
      this.errorField = "password";
      return;
    }
    if (this.password !== this.confirmPassword) {
      this.error = "Passwords do not match.";
      this.errorField = "confirmPassword";
      return;
    }
    if (
      isSuspiciousSignup({
        honeypot: this.signupCompany,
        openedAt: this.createFormShownAt,
      })
    ) {
      this.error = "We couldn't create your account. Please try again.";
      this.errorField = "";
      return;
    }
    this.loading = true;
    this.error = "";
    this.errorField = "";
    this.info = "";
    this.notice = "";
    try {
      const fbUser = await this.authService.createAccount(
        this.email.trim(),
        this.password,
        this.name.trim(),
      );
      this.analyticsService.logEvent("auth_sign_up", { userId: fbUser.uid });
      this.password = "";
      this.confirmPassword = "";
      if (this.returnUrl) {
        this.authService.rememberReturnUrl(this.returnUrl);
        // The root bounce is suppressed while returnUrl sits in the URL, so
        // send the new pending user to the pending route from here.
        this.routingService.routesReady().pipe(filter(ready => ready), take(1)).subscribe(() =>
          this.routingService.NavigateToPromotedRoute(false));
      }
    } catch (e: any) {
      const code = e?.code || "";
      // A profile write failure leaves the auth account behind but no
      // membership: tell the user to sign in so the retry path can finish it.
      this.error =
        code === "auth/blocking-function-failed" || code === "auth/internal-error"
          ? "We couldn't create your account. Try again later."
          : code.startsWith("auth/")
            ? this.mapAuthError(code)
            : "Your account was created, but we couldn't finish setting it up. Try signing in.";
      this.errorField = this.errorFieldForCode(code);
    } finally {
      this.loading = false;
    }
  }

  async onSignIn(): Promise<void> {
    if (!this.email.trim() || !this.password) {
      this.error = "Enter your email and password.";
      this.errorField = "email";
      return;
    }
    this.loading = true;
    this.error = "";
    this.errorField = "";
    this.info = "";
    this.notice = "";
    try {
      const fbUser = await this.authService.signIn(this.email.trim(), this.password);
      this.analyticsService.logEvent("auth_sign_in", { userId: fbUser.uid });
      this.authService.onSignIn({ authResult: { user: fbUser } }, this.returnUrl ?? undefined);
      this.password = "";
    } catch (e: any) {
      if ((e?.code || "") === "auth/user-not-found") {
        this.applyMode("create");
        this.notice = "We didn't recognize that email. Check it for a typo, or create an account below.";
        return;
      }
      this.error = this.mapAuthError(e?.code || "");
    } finally {
      this.loading = false;
    }
  }

  async onGoogleSignIn(): Promise<void> {
    this.loading = true;
    this.error = "";
    this.errorField = "";
    this.info = "";
    try {
      const fbUser = await this.authService.signInWithGoogle(this.returnUrl ?? undefined);
      this.analyticsService.logEvent("auth_sign_in_google", { userId: fbUser.uid });
      this.authService.onSignIn({ authResult: { user: fbUser } }, this.returnUrl ?? undefined);
    } catch (e: any) {
      this.error = this.mapAuthError(e?.code || "");
    } finally {
      this.loading = false;
    }
  }

  async onForgotPassword(): Promise<void> {
    if (!this.email.trim()) {
      this.error = "Please enter your email first.";
      return;
    }
    if (this.sendingReset) {
      return;
    }
    this.sendingReset = true;
    this.error = "";
    this.errorField = "";
    this.info = "";
    this.analyticsService.logEvent("auth_forgot_clicked", {});
    try {
      await this.authService.sendPasswordReset(this.email.trim());
      this.info =
        "We just sent a reset link. It can take a few minutes. If missing, ensure you've entered the correct email, and check your spam and junk folders.";
      this.analyticsService.logEvent("auth_reset_sent", {});
    } catch (e: any) {
      this.error = this.mapResetError(e?.code || "");
      this.analyticsService.logEvent("auth_reset_failed", {
        reason: e?.code || "unknown",
      });
    } finally {
      this.sendingReset = false;
    }
  }

  onRecoveryOpen(): void {
    this.analyticsService.logEvent("recovery_opened", { source: "sign_in" });
    this.dialog.open(RecoveryRequestComponent, {
      width: "480px",
      maxWidth: "95vw",
      data: { email: this.email.trim(), name: this.user?.name ?? "" },
    });
  }

  onSignOutButtonClick(): void {
    this.analyticsService.logEvent("auth_sign_out", { userId: this.user?.id });
    const dialogRef = this.authService.openSignOutDialog();
    this.authService.onSignOutDialogClose(dialogRef);
  }

  onEdit(): void {
    this.isEditMode = true;
  }

  get alwaysDark(): boolean {
    return this.user?.prefs?.theme === 'dark';
  }

  get isApprovedAccount(): boolean {
    return isApprovedUser(this.user);
  }

  /** Saved route only while it is still an offered option; otherwise None. */
  get selectedFavoriteRoute(): string {
    const route = this.user?.prefs?.favoriteFeature;
    return this.favoriteDestinations.some(d => d.route === route) ? route : '';
  }

  async onFavoriteFeatureChange(route: string): Promise<void> {
    if (!this.user) {
      return;
    }
    const prefs = { ...this.user.prefs, favoriteFeature: route || null } as UserPrefs;
    await this.authService.updateUser({ ...this.user, prefs });
  }

  get isSuperAdmin(): boolean {
    return this.user?.roles?.super === true;
  }

  get promotedRouteLabel(): string {
    const route = this.routingService.getPromotedRoute(isApprovedUser(this.user));
    const segment = route.split('/').filter(Boolean).pop();
    return segment ? segment.charAt(0).toUpperCase() + segment.slice(1) : 'home';
  }

  goToPromotedRoute(): void {
    this.routingService.NavigateToPromotedRoute(isApprovedUser(this.user));
  }

  onAlwaysDarkChange(checked: boolean): void {
    this.themeService.setAccountTheme(checked ? 'dark' : 'light');
    this.themeService.clearSessionOverride();
  }

  onCancelEdit(): void {
    this.isEditMode = false;
  }

  // HELPERS

  private errorFieldForCode(code: string): "email" | "password" | "" {
    switch (code) {
      case "auth/invalid-email":
      case "auth/email-already-in-use":
        return "email";
      case "auth/weak-password":
        return "password";
      default:
        return "";
    }
  }

  private mapAuthError(code: string): string {
    switch (code) {
      case "auth/user-not-found":
      case "auth/wrong-password":
      case "auth/invalid-credential":
        return "Incorrect email or password.";
      case "auth/invalid-email":
        return "That email address looks invalid.";
      case "auth/email-already-in-use":
        return "An account already exists for that email. Sign in instead.";
      case "auth/weak-password":
        return "Password must be at least 8 characters.";
      case "auth/too-many-requests":
        return "Too many attempts — try again in a minute.";
      case "auth/network-request-failed":
        return "Network error — check your connection.";
      case "auth/invalid-action-code":
        return "That reset link is invalid. Request a new one.";
      case "auth/expired-action-code":
        return "That reset link has expired. Request a new one.";
      case "auth/account-exists-with-different-credential":
        return "An account already exists for this email. Sign in with your email and password.";
      case "auth/popup-blocked":
        return "Your browser blocked the Google sign-in popup. Allow popups and try again.";
      case "auth/popup-closed-by-user":
        return "Google sign-in was cancelled.";
      case "auth/operation-not-allowed":
        return "Google sign-in is not available right now.";
      default:
        return "Sign-in failed. Try again.";
    }
  }

  private mapResetError(code: string): string {
    switch (code) {
      case "auth/user-not-found":
      case "auth/invalid-email":
        return "No account found for that email.";
      case "auth/too-many-requests":
        return "Too many attempts — try again in a minute.";
      case "auth/network-request-failed":
        return "Network error — check your connection.";
      default:
        return "Couldn't send the reset email. Try again.";
    }
  }
}
