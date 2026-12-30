import { Injectable } from "@angular/core";
import {
  onAuthStateChanged,
  signOut as firebaseSignOut,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
  verifyPasswordResetCode,
  confirmPasswordReset,
  User as FirebaseUser,
} from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { MatDialogRef } from "@angular/material/dialog";
import { BehaviorSubject, Observable } from "rxjs";
import { filter, take } from "rxjs/operators";
import { User, isApprovedUser } from "src/app/models/user";
import { RoutingService } from "src/app/services/routing.service";
import { PromptModalComponent } from "src/app/components/prompt-modal/prompt-modal.component";
import { PromptModalService } from "src/app/services/prompt-modal.service";
import { FirebaseService } from "src/app/services/firebase.service";
import { CloudFunctionsService } from "src/app/services/cloud-functions.service";
import { RtdbService } from "src/app/services/rtdb.service";

@Injectable({
  providedIn: "root",
})
export class AuthService {
  user: User;
  userObservable: Observable<{}>;
  /** False until Firebase reports the first auth state, so callers can tell
   *  "auth unresolved" apart from "signed out". */
  authResolved$: Observable<boolean>;
  /** Redirect sign-in errors land here after the full reload; the sign-in UI
   *  maps them exactly as it maps popup errors. Null until one occurs. */
  redirectError$: Observable<string | null>;
  hasAlreadyUpdatedUser: boolean;
  private static readonly RETURN_URL_KEY = "authReturnUrl";
  private signedOut = false;
  private approvedClaimRefreshed = false;

  private userSource: BehaviorSubject<{}>;
  private authResolvedSource: BehaviorSubject<boolean>;
  private redirectErrorSource: BehaviorSubject<string | null>;

  constructor(
    private rtdb: RtdbService,
    private firebase: FirebaseService,
    private cloudFunctions: CloudFunctionsService,
    private routingService: RoutingService,
    private promptModal: PromptModalService,
  ) {
    this.userSource = new BehaviorSubject({});
    this.userObservable = this.userSource.asObservable();
    this.authResolvedSource = new BehaviorSubject(false);
    this.authResolved$ = this.authResolvedSource.asObservable();
    this.redirectErrorSource = new BehaviorSubject<string | null>(null);
    this.redirectError$ = this.redirectErrorSource.asObservable();
    this.hasAlreadyUpdatedUser = false;
    // Warm the RTDB websocket at boot, in parallel with the auth restore.
    // Without this the first listener (the user record, post-auth) pays the
    // full TLS + WS handshake serially; every page's first snapshot waits
    // on that connection. .info/connected is a free server-side value.
    this.rtdb.object(".info/connected").valueChanges().subscribe();
    this.subscribeToAuthState();
    this.resolveRedirectResult();
  }

  // PUBLIC METHODS

  /** Native email/password sign-in (replaces the FirebaseUI widget). */
  async signIn(email: string, password: string): Promise<FirebaseUser> {
    const cred = await signInWithEmailAndPassword(this.firebase.auth, email, password);
    return cred.user;
  }

  /** Native email/password signup. Firebase signs the new account in, then the
   *  shared profile path writes the roleless record and leaves it pending. The
   *  write is awaited so a rejected profile surfaces instead of stranding an
   *  auth account with no record. */
  async createAccount(email: string, password: string, name = ""): Promise<FirebaseUser> {
    const cred = await createUserWithEmailAndPassword(this.firebase.auth, email, password);
    if (name.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() });
    }
    await this.createUser({ authResult: { user: cred.user } }, null);
    return cred.user;
  }

  /** Native password reset email (replaces FirebaseUI's reset link). Prefers
   *  the requestPasswordReset callable; if it is unavailable (cold deploy,
   *  network, callable missing) falls back to the direct Firebase send. */
  async sendPasswordReset(email: string): Promise<void> {
    try {
      await this.cloudFunctions.requestPasswordReset(email);
    } catch (error) {
      // Only a transport failure may retry through Firebase directly. Any
      // other callable error kept propagating, so a differing response cannot
      // become an account-existence oracle.
      if (!this.isTransportFailure(error)) {
        throw error;
      }
      try {
        await sendPasswordResetEmail(this.firebase.auth, email, {
          url: this.cloudFunctions.appActionUrl(),
          handleCodeInApp: true,
        });
      } catch (fallbackError) {
        // The caller shows the same generic info banner either way.
        if ((fallbackError as { code?: string })?.code === "auth/user-not-found") {
          return;
        }
        throw fallbackError;
      }
    }
  }

  async verifyResetCode(code: string): Promise<string> {
    return verifyPasswordResetCode(this.firebase.auth, code);
  }

  async confirmReset(code: string, newPassword: string): Promise<void> {
    await confirmPasswordReset(this.firebase.auth, code, newPassword);
    // A completed reset must invalidate any existing session. No server-side
    // revoke callable exists, so clear the client session here; skip signOut()
    // because its reload would hide the success state.
    await firebaseSignOut(this.firebase.auth);
    this.removeUserFromLocalStorage();
  }

  async signInWithGoogle(returnUrl?: string): Promise<FirebaseUser> {
    const provider = new GoogleAuthProvider();
    if (this.isMobileInAppBrowser()) {
      return this.redirectToGoogle(provider, returnUrl);
    }
    try {
      const cred = await signInWithPopup(this.firebase.auth, provider);
      return cred.user;
    } catch (error) {
      if ((error as { code?: string })?.code !== "auth/popup-blocked") {
        throw error;
      }
      return this.redirectToGoogle(provider, returnUrl);
    }
  }

  /** Remember a safe internal post-auth destination across a full-page redirect. */
  rememberReturnUrl(returnUrl?: string | null): void {
    if (!returnUrl || !returnUrl.startsWith("/") || returnUrl.startsWith("//")) {
      return;
    }
    try {
      sessionStorage.setItem(AuthService.RETURN_URL_KEY, returnUrl);
    } catch {
      // Storage unavailable: the redirect still completes, just without returnUrl.
    }
  }

  /** Read and clear the remembered destination; null when absent or unsafe. */
  consumeReturnUrl(): string | null {
    try {
      const value = sessionStorage.getItem(AuthService.RETURN_URL_KEY);
      sessionStorage.removeItem(AuthService.RETURN_URL_KEY);
      if (value && value.startsWith("/") && !value.startsWith("//")) {
        return value;
      }
    } catch {
      // Storage unavailable: treat as no remembered destination.
    }
    return null;
  }

  getUser(authData: any): void {
    if (!authData || !authData.uid) {
      return;
    }

    this.rtdb.object<User>(`users/${authData.uid}`).valueChanges().subscribe((user: User) => {
      if (!user) {
        return;
      }
      if (!this.authResolvedSource.getValue()) {
        this.authResolvedSource.next(true);
      }
      this.userSource.next(user);
      this.routingService.setFavoriteRoute(user?.prefs?.favoriteFeature ?? null);
      this.user = user;
      // Keep the cache in step with every live profile write: setUser only runs
      // its localStorage/dateLastActive write once per session, so a mid-session
      // role change would otherwise leave isUserApproved() reading stale roles.
      this.setUserInLocalStorage(user);
      this.setUser(authData, user);
    });
  }

  getUserNameById(userId: string): string {
    let user: User;
    this.rtdb.object<User>(`users/${userId}`).valueChanges().subscribe((updatedUser: User) => {
      user = updatedUser;
    });

    return user?.name;
  }

  updateUser(user: User): Promise<void> {
    if (!user) {
      return Promise.resolve();
    }
    this.userSource.next(user);
    this.routingService.setFavoriteRoute(user?.prefs?.favoriteFeature ?? null);
    // RTDB has no Date type; persist epoch millis so every client sees the value.
    const persisted = this.rtdb.object<User>(`users/${user.id}`).update({
      ...user,
      dateLastActive: Date.now(),
    });
    this.setUserInLocalStorage(user);
    return persisted;
  }

  setUser(authData: any, existingUser: User): void {
    if (this.hasAlreadyUpdatedUser || !authData || !existingUser) {
      return;
    }

    // Guard FIRST: Firebase dispatches the local-cache write event
    // synchronously inside update(), so the re-entrant listener callback runs
    // before the line below would execute. Setting the flag before the write
    // is the only way to stop the update→emit→update loop.
    this.hasAlreadyUpdatedUser = true;

    existingUser.dateLastActive = Date.now();

    if (!existingUser) {
      this.createUser(authData, existingUser);
    } else {
      this.updateUser(existingUser);
    }
  }

  onSignIn(authData: any, returnUrl?: string): void {
    const authUser = authData?.authResult?.user;

    if (!authUser?.uid) {
      return;
    }
    void this.refreshApprovedClaim(authUser);
    // Guard: updateUser() writes back to the very path this listener watches,
    // and Firebase dispatches the local-cache event synchronously inside
    // update(). The flag must be set BEFORE the write — otherwise the
    // re-entrant callback beats it (Maximum call stack size exceeded).
    let handled = false;
    this.rtdb.object<User>(`users/${authUser?.uid}`).valueChanges().subscribe((existingUser: User) => {
      if (handled) {
        return;
      }
      handled = true;

      if (!existingUser) {
        void this.createUser(authData, existingUser);
        return;
      }

      this.updateUser(existingUser);

      // Wait for both promoted routes so a pending user is never bounced to
      // the environment default before the RTDB value arrives.
      this.routingService.routesReady().pipe(filter(ready => ready), take(1)).subscribe(() => {
        if (returnUrl) {
          if (isApprovedUser(existingUser)) {
            this.routingService.NavigateToReturnUrl(returnUrl);
          } else {
            // Pending users cannot open the shared page yet: keep the link for
            // live approval and send them to the pending landing page instead.
            this.rememberReturnUrl(returnUrl);
            this.routingService.NavigateToPromotedRoute(false);
          }
        } else {
          this.routingService.NavigateToPromotedRoute(isApprovedUser(existingUser));
        }
      });
    });
  }

  async createUser(authData: any, existingUser: User | null): Promise<void> {
    const user: User = new User(authData, existingUser);
    // Stamp and cache before the write: the RTDB local event fires
    // synchronously inside update(), and its user emission triggers the
    // promoted-route bounce whose guard reads this cache.
    this.hasAlreadyUpdatedUser = true;
    this.user = user;
    this.setUserInLocalStorage(user);

    // Membership is server-owned. The client creates the profile without
    // roles, then the callable stamps `roles/user` before anything renders.
    const profile: Partial<User> = { ...user };
    delete profile.roles;
    // RTDB update rejects an explicit undefined (e.g. an unset `prefs`).
    for (const key of Object.keys(profile) as (keyof User)[]) {
      if (profile[key] === undefined) {
        delete profile[key];
      }
    }
    await this.rtdb.object(`users/${user.id}`).update(profile as any);
    await this.claimMemberRole();

    // Stay pending locally: membership is granted by the server, never
    // optimistically by signup.
    this.userSource.next(user);
  }

  async signOut(): Promise<void> {
    await firebaseSignOut(this.firebase.auth);
    this.removeUserFromLocalStorage();
    this.routingService.setFavoriteRoute(null);
    this.routingService.RefreshCurrentRoute();
  }

  openSignOutDialog(): MatDialogRef<PromptModalComponent, any> {
    return this.promptModal.openDialog(
      "Are You Sure?",
      "Do you want to sign out of LeCoursville?",
    );
  }

  onSignOutDialogClose(
    dialogRef: MatDialogRef<PromptModalComponent, any>,
  ): void {
    dialogRef.afterClosed().subscribe((signOutConfirmed: boolean) => {
      if (signOutConfirmed) {
        this.signOut();
      }
    });
  }

  /** Last session's user from localStorage, for cosmetic instant render.
   *  NOT an auth check: guards must verify against the RTDB record. */
  getCachedUser(): User | null {
    return this.getUserFromLocalStorage() || null;
  }

  /** True once firebase auth has resolved to "no session". Lets the sign-in
   *  page drop its cached-session interstitial and show the real form. */
  isSignedOut(): boolean {
    return this.signedOut;
  }

  isUserSignedIn(): boolean {
    const user = this.getUserFromLocalStorage();
    return !!user?.id;
  }

  isUserAdmin(): boolean {
    const user = this.getUserFromLocalStorage();
    return !!user?.roles?.admin;
  }

  isUserApproved(): boolean {
    return isApprovedUser(this.getUserFromLocalStorage());
  }

  /** Re-mint the ID token so its `approved` claim (read by storage rules)
   *  matches the server after an approval change. Safe because the refresh
   *  token stays valid, so this never signs the user out. */
  async refreshApprovalClaim(): Promise<void> {
    try {
      await this.firebase.auth.currentUser?.getIdToken(true);
    } catch {
      // Keep the session; the next natural refresh will catch up.
    }
  }

  // HELPERS

  private subscribeToAuthState(): void {
    onAuthStateChanged(this.firebase.auth, (authData) => {
      if (!authData) {
        // Signed out: the outcome is known now, nothing else to wait for.
        this.signedOut = true;
        this.approvedClaimRefreshed = false;
        this.removeUserFromLocalStorage();
        this.userSource.next({});
        this.routingService.setFavoriteRoute(null);
        this.authResolvedSource.next(true);
        return;
      }
      this.signedOut = false;
      void this.refreshApprovedClaim(authData);
      // Signed in: stay unresolved until the RTDB user record lands, so the
      // nav keeps its skeleton instead of flashing a wrong Sign In link.
      // Safety valve: if the record never arrives (missing users/{uid} node,
      // dead stream), resolve after 5s rather than skeleton forever. The
      // admin GUARD stays RTDB-backed either way; authResolved only drives
      // the nav's cosmetic three-way.
      if (!this.authResolvedSource.getValue()) {
        setTimeout(() => {
          if (!this.authResolvedSource.getValue()) {
            this.authResolvedSource.next(true);
          }
        }, 5000);
      }
      this.getUser(authData);
    });
  }

  /** signInWithRedirect returns to the app in a fresh load; the credential
   *  only arrives here, so route it through the same onSignIn path as a popup. */
  private async resolveRedirectResult(): Promise<void> {
    try {
      const cred = await getRedirectResult(this.firebase.auth);
      if (cred?.user) {
        // Only consume after a completed redirect; a plain boot must not clear
        // a returnUrl remembered for a pending signup awaiting approval.
        this.onSignIn({ authResult: { user: cred.user } }, this.consumeReturnUrl() ?? undefined);
      }
    } catch (error) {
      // The sign-in UI maps any error; boot must not be blocked by it.
      this.redirectErrorSource.next((error as { code?: string })?.code || "auth/unknown");
    }
  }

  /** Navigates away; the returned promise stays pending until the reload. */
  private redirectToGoogle(provider: GoogleAuthProvider, returnUrl?: string): Promise<FirebaseUser> {
    this.rememberReturnUrl(returnUrl);
    return signInWithRedirect(this.firebase.auth, provider).then(
      () => new Promise<FirebaseUser>(() => {}),
    );
  }

  private isMobileInAppBrowser(): boolean {
    return /FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|; wv\)|WhatsApp/i.test(
      navigator.userAgent,
    );
  }

  private isTransportFailure(error: unknown): boolean {
    const code = (error as { code?: string })?.code;
    return code === "functions/unavailable" || code === "functions/deadline-exceeded";
  }

  /** Syncs the server-owned approval claim then re-mints the token, once per
   *  session so it is picked up without blocking sign-in if the refresh fails. */
  private async refreshApprovedClaim(authUser: FirebaseUser): Promise<void> {
    if (!authUser || this.approvedClaimRefreshed) {
      return;
    }
    this.approvedClaimRefreshed = true;
    try {
      await this.claimMemberRole();
      await authUser.getIdToken(true);
    } catch {
      // Sign-in proceeds on the cached token.
    }
  }

  /** The `/users/{uid}` creation trigger is the watchdog for a lost call. */
  private async claimMemberRole(): Promise<void> {
    try {
      await httpsCallable(this.firebase.functions, "claimMemberRole")();
    } catch {
      // Signup must not wedge on a cold callable; the trigger still stamps.
    }
  }

  private getUserFromLocalStorage(): User | null {
    try {
      // minimalist: trust the cached shape, only guard parse failure.
      return JSON.parse(localStorage.getItem("user"));
    } catch {
      return null;
    }
  }

  private setUserInLocalStorage(user: User) {
    localStorage.setItem("user", JSON.stringify(user));
  }

  private removeUserFromLocalStorage() {
    localStorage.removeItem("user");
  }
}
