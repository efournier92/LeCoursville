import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminService } from 'src/app/services/admin.service';
import { User } from 'src/app/models/user';
import {
  CloudFunctionsService,
  AnalyticsDailyPoint,
  AnalyticsSummary,
  UserActivityResult,
} from 'src/app/services/cloud-functions.service';
import { AdminAnalyticsComponent } from './admin-analytics.component';

const makeSummary = (): AnalyticsSummary => ({
  source: 'fixture',
  range: { days: 30, start: '2026-01-01', end: '2026-01-30' },
  totals: {
    users: 1204,
    sessions: 3567,
    pageViews: 12040,
    bounceRate: 0.416,
    avgSessionSeconds: 96,
    newUsers: 812,
  },
  daily: [],
  topPages: [],
  topEvents: [],
  devices: [],
});

const makePoint = (date: string, sessions: number, users = sessions): AnalyticsDailyPoint => ({
  date,
  sessions,
  users,
});

const makeUser = (id: string, name: string): User => ({
  id,
  name,
  email: `${id}@example.com`,
  roles: { user: true },
  dateRegistered: new Date(2024, 0, 1),
  dateLastActive: new Date(2024, 1, 1).getTime(),
});

const makeActivity = (overrides: Partial<UserActivityResult> = {}): UserActivityResult => ({
  uid: 'user-1',
  user: { uid: 'user-1', name: 'Ada Lovelace', email: 'user-1@example.com' },
  events: [],
  truncated: false,
  ...overrides,
});

const localDay = (date: string): { start: number; end: number } => {
  const [year, month, day] = date.split('-').map(Number);
  return {
    start: new Date(year, month - 1, day).getTime(),
    end: new Date(year, month - 1, day + 1).getTime(),
  };
};

const todayLocal = (): string => {
  const now = new Date();
  const pad = (part: number): string => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};

describe('AdminAnalyticsComponent', () => {
  let component: AdminAnalyticsComponent;
  let fixture: ComponentFixture<AdminAnalyticsComponent>;
  let adminAnalyticsSummary: ReturnType<typeof vi.fn>;
  let adminUserActivity: ReturnType<typeof vi.fn>;
  let queryParams: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let users: BehaviorSubject<User[]>;
  let router: { navigate: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    adminAnalyticsSummary = vi.fn(() => Promise.resolve(makeSummary()));
    adminUserActivity = vi.fn(() => Promise.resolve(makeActivity()));
    queryParams = new BehaviorSubject(convertToParamMap({}));
    users = new BehaviorSubject<User[]>([]);
    router = { navigate: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule],
      providers: [
        {
          provide: CloudFunctionsService,
          useValue: { adminAnalyticsSummary, adminUserActivity },
        },
        {
          provide: AdminService,
          useValue: { allUsersObservable: users.asObservable() },
        },
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: queryParams.asObservable() },
        },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminAnalyticsComponent);
    component = fixture.componentInstance;
  });

  it('maps a normal series across the full viewBox width', () => {
    expect(component.seriesPoints([0, 5, 10], 10)).toBe('0,188 360,98 720,8');
  });

  it('keeps a zero-max series on the flat baseline without NaN', () => {
    const points = component.seriesPoints([0, 0, 0], 0);
    expect(points).toBe('0,188 360,188 720,188');
  });

  it('places a single point at the left edge', () => {
    expect(component.seriesPoints([4], 4)).toBe('0,8');
  });

  it('derives date labels from indices and dedupes short series', () => {
    const daily = Array.from({ length: 30 }, (_, index) =>
      makePoint(`2026-01-${String(index + 1).padStart(2, '0')}`, index));
    component.summary = { ...makeSummary(), daily };

    const labels = component.dateLabels;
    expect(labels.map(label => label.text)).toEqual([
      daily[0].date,
      daily[14].date,
      daily[29].date,
    ]);

    component.summary = { ...makeSummary(), daily: [makePoint('2026-01-01', 1)] };
    expect(component.dateLabels.map(label => label.text)).toEqual(['2026-01-01']);

    component.summary = {
      ...makeSummary(),
      daily: [makePoint('2026-01-01', 1), makePoint('2026-01-02', 2)],
    };
    expect(component.dateLabels.map(label => label.text)).toEqual(['2026-01-01', '2026-01-02']);
  });

  it('clamps percent above 100 and below 0 and returns 0 for a zero total', () => {
    expect(component.percent(150, 100)).toBe(100);
    expect(component.percent(-10, 100)).toBe(0);
    expect(component.percent(5, 0)).toBe(0);
  });

  it('formats durations and fractions', () => {
    expect(component.formatDuration(96)).toBe('1:36');
    expect(component.formatDuration(0)).toBe('0:00');
    expect(component.formatPercent(0.416)).toBe('41.6%');
  });

  it('divides device share by sessions, falling back to the returned-row sum', () => {
    component.summary = {
      ...makeSummary(),
      totals: { ...makeSummary().totals, sessions: 1000 },
      devices: [{ label: 'desktop', value: 250 }, { label: 'mobile', value: 250 }],
    };
    expect(component.deviceShare(250)).toBe(0.25);

    component.summary = {
      ...makeSummary(),
      totals: { ...makeSummary().totals, sessions: 0 },
      devices: [{ label: 'desktop', value: 250 }, { label: 'mobile', value: 250 }],
    };
    expect(component.deviceShare(250)).toBe(0.5);
  });

  it('builds an insight sentence with the top page share and peak day', () => {
    component.summary = {
      ...makeSummary(),
      totals: { ...makeSummary().totals, pageViews: 1000 },
      topPages: [{ label: '/calendar', value: 500 }],
      daily: [makePoint('2026-01-01', 10), makePoint('2026-01-02', 20)],
    };

    expect(component.insight).toContain('/calendar leads with 50.0% of page views.');
    expect(component.insight).toContain('2026-01-02 peaked at 20 sessions.');
  });

  it('does not throw on an empty topPages array', () => {
    component.summary = { ...makeSummary(), daily: [], topPages: [] };
    expect(component.insight).toBe('No page data is available.');
  });

  it('shows the server setup message for a configuration error', async () => {
    const message =
      'Analytics is not configured. Set GA_PROPERTY_ID in functions/.env.lecoursville and redeploy.';
    adminAnalyticsSummary.mockRejectedValueOnce({
      code: 'functions/failed-precondition',
      message,
    });

    await component.load();

    expect(component.errorMessage).toContain(message);
  });

  it('loads a deep-linked user and local day window and renders events', async () => {
    const activity = makeActivity({
      events: [
        {
          eventKey: 'evt-1',
          action: 'sign_in',
          createdAt: new Date(2026, 2, 15, 14, 5).getTime(),
          summary: 'Signed in',
          signIn: {
            provider: 'google',
            ip: '203.0.113.9',
            userAgent: '<img src=x onerror=alert(1)>',
          },
        },
      ],
    });
    adminUserActivity.mockResolvedValueOnce(activity);
    queryParams.next(convertToParamMap({ uid: 'user-1', date: '2026-03-15' }));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const { start, end } = localDay('2026-03-15');
    expect(adminUserActivity).toHaveBeenCalledWith('user-1', start, end);
    expect(component.activityState).toBe('ready');

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('[data-testid="admin-user-activity"]')).toBeTruthy();
    expect((root.querySelector('[data-testid="admin-user-activity-date"]') as HTMLInputElement).value)
      .toBe('2026-03-15');
    expect(root.querySelector('[data-testid="admin-user-activity-day"]')?.textContent?.trim())
      .toBe('2026-03-15');
    expect(root.querySelectorAll('[data-testid="admin-user-activity-event"]')).toHaveLength(1);
    const text = root.querySelector('[data-testid="admin-user-activity-events"]')?.textContent ?? '';
    expect(text).toContain('2026-03-15-1405');
    expect(text).toContain('Signed in');
    expect(text).toContain('Provider: google');
    expect(text).toContain('IP: 203.0.113.9');
    expect(text).toContain('<img src=x onerror=alert(1)>');
    expect(root.querySelector('[data-testid="admin-user-activity-events"] img')).toBeNull();
  });

  it('navigates merged query params on picker and day change and lets the route drive load', async () => {
    users.next([makeUser('user-1', 'Ada Lovelace')]);
    const merged: Record<string, string> = {};
    router.navigate.mockImplementation((_commands: unknown[], extras: { queryParams?: Record<string, string | null> }) => {
      for (const [key, value] of Object.entries(extras.queryParams ?? {})) {
        if (value === null) {
          delete merged[key];
        } else {
          merged[key] = value;
        }
      }
      queryParams.next(convertToParamMap(merged));
      return Promise.resolve(true);
    });

    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('[data-testid="admin-user-activity-hint"]')?.textContent)
      .toContain('Choose a user and a day to view activity.');

    const select = root.querySelector('[data-testid="admin-user-activity-user"]') as HTMLSelectElement;
    select.value = 'user-1';
    select.dispatchEvent(new Event('change'));
    expect(router.navigate).toHaveBeenCalledWith([], {
      relativeTo: expect.anything(),
      queryParams: { uid: 'user-1' },
      queryParamsHandling: 'merge',
    });
    await fixture.whenStable();

    const today = localDay(todayLocal());
    expect(adminUserActivity).toHaveBeenLastCalledWith('user-1', today.start, today.end);

    const dateInput = root.querySelector('[data-testid="admin-user-activity-date"]') as HTMLInputElement;
    dateInput.value = '2026-03-16';
    dateInput.dispatchEvent(new Event('change'));
    expect(router.navigate).toHaveBeenCalledWith([], {
      relativeTo: expect.anything(),
      queryParams: { date: '2026-03-16' },
      queryParamsHandling: 'merge',
    });
    await fixture.whenStable();

    const day16 = localDay('2026-03-16');
    expect(adminUserActivity).toHaveBeenLastCalledWith('user-1', day16.start, day16.end);
    expect(component.selectedDate).toBe('2026-03-16');
  });

  it('shows the empty-day message when the result has no events', async () => {
    adminUserActivity.mockResolvedValueOnce(makeActivity({ events: [] }));
    queryParams.next(convertToParamMap({ uid: 'user-1', date: '2026-03-15' }));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const empty = fixture.nativeElement.querySelector('[data-testid="admin-user-activity-empty"]') as HTMLElement;
    expect(empty).toBeTruthy();
    expect(empty.textContent).toContain('No activity for this user on this day.');
  });

  it('shows the error state when the callable rejects', async () => {
    adminUserActivity.mockRejectedValueOnce({ code: 'permission-denied', message: 'Super only.' });
    queryParams.next(convertToParamMap({ uid: 'user-1', date: '2026-03-15' }));

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const error = fixture.nativeElement.querySelector('[data-testid="admin-user-activity-error"]') as HTMLElement;
    expect(error).toBeTruthy();
    expect(error.textContent).toContain('Super only.');
  });

  it('follows query-param Back and Forward through the subscription', async () => {
    queryParams.next(convertToParamMap({ uid: 'user-1', date: '2026-03-15' }));
    fixture.detectChanges();
    await fixture.whenStable();
    const day15 = localDay('2026-03-15');
    expect(component.selectedUid).toBe('user-1');
    expect(adminUserActivity).toHaveBeenLastCalledWith('user-1', day15.start, day15.end);

    queryParams.next(convertToParamMap({ uid: 'user-2', date: '2026-03-16' }));
    fixture.detectChanges();
    await fixture.whenStable();
    const day16 = localDay('2026-03-16');
    expect(component.selectedUid).toBe('user-2');
    expect(component.selectedDate).toBe('2026-03-16');
    expect(adminUserActivity).toHaveBeenLastCalledWith('user-2', day16.start, day16.end);

    queryParams.next(convertToParamMap({ uid: 'user-1', date: '2026-03-15' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.selectedUid).toBe('user-1');
    expect(component.selectedDate).toBe('2026-03-15');
    expect(adminUserActivity).toHaveBeenLastCalledWith('user-1', day15.start, day15.end);
  });

  it('ignores an invalid date and an invalid uid', async () => {
    queryParams.next(convertToParamMap({ uid: 'user-1', date: '2026-02-30' }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const todayText = todayLocal();
    const today = localDay(todayText);
    expect(component.selectedDate).toBe(todayText);
    expect(adminUserActivity).toHaveBeenCalledWith('user-1', today.start, today.end);

    adminUserActivity.mockClear();
    queryParams.next(convertToParamMap({ uid: 'bad uid!', date: '2026-03-15' }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(adminUserActivity).not.toHaveBeenCalled();
  });
});
