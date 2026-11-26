import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { AuthService } from './auth.service';

import { User, isApprovedUser } from 'src/app/models/user';
import { RoutingService } from 'src/app/services/routing.service';
import { Observable, of, race } from 'rxjs';
import { filter, map, take, timeout, catchError } from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class AuthAdminGuardService  {
  user: User;

  constructor(
    public authService: AuthService,
    public routingService: RoutingService,
    private router: Router,
  ) { }

  canActivate(
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot,
  ): Observable<boolean | UrlTree> {
    // Wait for the first RTDB-backed record — skip the initial empty {}.
    const userReady = this.authService.userObservable.pipe(
      filter((user: any) => !!user?.id),
      take(1),
      map((user: any) => ({ user })),
    );
    // A signed-out visitor has no record to wait for: redirect as soon as the
    // auth state resolves, rather than burning the RTDB tolerance on a stream
    // that will never emit, so the sign-in page appears promptly.
    const signedOut = this.authService.authResolved$.pipe(
      filter((resolved: boolean) => resolved === true && this.authService.isSignedOut()),
      take(1),
      map(() => ({ signedOut: true as const })),
    );
    const redirectToSignIn = () =>
      this.router.createUrlTree(['/'], { queryParams: { returnUrl: state.url } });

    return race(userReady, signedOut).pipe(
      // ponytail: 20s safety timeout for a signed-in user whose RTDB record is
      // slow to restore (e.g. a reload under load). Signed-out visitors take the
      // signedOut branch above and never wait this long.
      timeout(20000),
      map((result: any) => {
        if (result.signedOut) {
          return redirectToSignIn();
        }
        const user = result.user;
        if (user?.roles?.admin === true || user?.roles?.super === true) {
          return true;
        }
        // Pending users get the configured pending landing page, approved
        // non-admins the approved one.
        return this.router.parseUrl(
          this.routingService.getPromotedRoute(isApprovedUser(user)),
        );
      }),
      catchError(() => of(redirectToSignIn())),
    );
  }
}
