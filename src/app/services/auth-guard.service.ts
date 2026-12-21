import { Injectable } from '@angular/core';
import { AuthService } from './auth.service';
import { RoutingService } from 'src/app/services/routing.service';
import { Observable, of, race } from 'rxjs';
import { catchError, filter, map, take, timeout } from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class AuthGuardService {

  constructor(
    public authService: AuthService,
    public routingService: RoutingService
  ) { }

  /**
   * Wait for auth to resolve before deciding. A hard reload starts before
   * Firebase restores the session, so a synchronous localStorage check bounces
   * real signed-in users to Sign In. Mirror the admin guard: stay patient for
   * the RTDB record, but redirect at once once auth resolves signed out.
   */
  canActivate(): Observable<boolean> {
    const userReady = this.authService.userObservable.pipe(
      filter((user: any) => !!user?.id),
      take(1),
      map(() => true),
    );
    const signedOut = this.authService.authResolved$.pipe(
      filter((resolved: boolean) => resolved === true && this.authService.isSignedOut()),
      take(1),
      map(() => false),
    );

    return race(userReady, signedOut).pipe(
      // Safety valve for a signed-in session whose RTDB record is slow. Must
      // exceed the 120s reload-stress tolerance in e2e/specs/loading.spec.ts,
      // otherwise a legitimate reload under load bounces to sign-in. A
      // signed-out visitor takes the signedOut branch and never waits this long.
      timeout(180_000),
      map((allowed: boolean) => {
        if (!allowed) {
          this.routingService.NavigateToSignIn();
        }
        return allowed;
      }),
      catchError(() => {
        this.routingService.NavigateToSignIn();
        return of(false);
      }),
    );
  }
}
