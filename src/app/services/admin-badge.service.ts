import { Injectable } from '@angular/core';
import { combineLatest, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { isApprovedUser, User } from 'src/app/models/user';
import { AdminService } from './admin.service';
import { RtdbService } from './rtdb.service';

interface StatusRow {
  status?: string;
}

/** Nav badge counts. Each call opens its listener on subscribe and closes it on unsubscribe. */
@Injectable({ providedIn: 'root' })
export class AdminBadgeService {
  constructor(private rtdb: RtdbService, private adminService: AdminService) {}

  pendingUploads(): Observable<number> {
    // userUploads is indexed on status in database.rules.json.
    return this.count('userUploads', 'pending');
  }

  actionableSupportItems(): Observable<number> {
    // RTDB has no "not equal" index; outstanding is the sum of the live statuses,
    // keeping each query on the indexed `status` field.
    return combineLatest([
      this.count('recoveryRequests', 'open'),
      this.count('recoveryRequests', 'pending'),
      this.count('dataRequests', 'open'),
      this.pendingApprovals(),
      this.pendingUploads(),
    ]).pipe(map(([recoveryOpen, recoveryPending, dataOpen, pendingApprovals, pendingUploads]) =>
      recoveryOpen + recoveryPending + dataOpen + pendingApprovals + pendingUploads));
  }

  private pendingApprovals(): Observable<number> {
    return this.adminService.allUsersObservable.pipe(
      // The service seeds the stream with an empty object; wait for the list.
      map((users: User[]) => Array.isArray(users)
        ? users.filter(user => !isApprovedUser(user)).length
        : 0),
    );
  }

  private count(path: string, status: string): Observable<number> {
    return this.rtdb.list<StatusRow>(path, [
      this.rtdb.orderByChild('status'),
      this.rtdb.equalTo(status),
    ]).valueChanges().pipe(map(rows => rows.length));
  }
}
