import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import { AdminBadgeService } from './admin-badge.service';
import { AdminService } from './admin.service';
import { RtdbService } from './rtdb.service';

describe('AdminBadgeService', () => {
  let service: AdminBadgeService;
  let rtdbSpy: jasmine.SpyObj<RtdbService>;
  let users$: BehaviorSubject<unknown>;

  beforeEach(() => {
    rtdbSpy = jasmine.createSpyObj('RtdbService', ['list', 'orderByChild', 'equalTo']);
    rtdbSpy.orderByChild.and.returnValue('orderByChild' as any);
    rtdbSpy.equalTo.and.returnValue('equalTo' as any);
    users$ = new BehaviorSubject<unknown>({});

    TestBed.configureTestingModule({
      providers: [
        AdminBadgeService,
        { provide: RtdbService, useValue: rtdbSpy },
        {
          provide: AdminService,
          useValue: { allUsersObservable: users$.asObservable() },
        },
      ],
    });
    service = TestBed.inject(AdminBadgeService);
  });

  it('pendingUploads counts pending upload rows', async () => {
    rtdbSpy.list.and.returnValue({
      valueChanges: () => of([{ status: 'pending' }, { status: 'pending' }]),
    });

    expect(await firstValueFrom(service.pendingUploads())).toBe(2);
    expect(rtdbSpy.orderByChild).toHaveBeenCalledWith('status');
    expect(rtdbSpy.equalTo).toHaveBeenCalledWith('pending');
    expect(rtdbSpy.list).toHaveBeenCalledWith('userUploads', ['orderByChild', 'equalTo']);
  });

  it('actionableSupportItems sums recovery, data requests, non-approved accounts, and pending uploads', async () => {
    rtdbSpy.equalTo.and.callFake((status: string) => status as any);
    rtdbSpy.list.and.callFake((path: string, query: any[]) => ({
      valueChanges: () => of(
        path === 'recoveryRequests' && query[1] === 'open'
          ? [{ status: 'open' }, { status: 'open' }]
          : path === 'recoveryRequests' && query[1] === 'pending'
            ? [{ status: 'pending' }]
            : path === 'dataRequests' && query[1] === 'open'
              ? [{ status: 'open' }]
              : path === 'userUploads' && query[1] === 'pending'
                ? [{ status: 'pending' }, { status: 'pending' }]
                : [],
      ),
    }));
    users$.next([
      { id: 'u1', roles: { user: true } },
      { id: 'u2', roles: { admin: true } },
      { id: 'u3', roles: {} },
    ]);

    expect(await firstValueFrom(service.actionableSupportItems())).toBe(7);
    expect(rtdbSpy.equalTo).toHaveBeenCalledWith('open');
    expect(rtdbSpy.equalTo).toHaveBeenCalledWith('pending');
    expect(rtdbSpy.list).toHaveBeenCalledWith('recoveryRequests', ['orderByChild', 'open']);
    expect(rtdbSpy.list).toHaveBeenCalledWith('recoveryRequests', ['orderByChild', 'pending']);
    expect(rtdbSpy.list).toHaveBeenCalledWith('dataRequests', ['orderByChild', 'open']);
    expect(rtdbSpy.list).toHaveBeenCalledWith('userUploads', ['orderByChild', 'pending']);
  });

  it('ignores the seeded empty object until the user list arrives', async () => {
    rtdbSpy.list.and.returnValue({ valueChanges: () => of([]) });

    expect(await firstValueFrom(service.actionableSupportItems())).toBe(0);
  });
});
