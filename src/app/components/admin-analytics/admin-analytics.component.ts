import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { AdminService } from 'src/app/services/admin.service';
import { User } from 'src/app/models/user';
import { formatAdminTimestamp } from '../shared/timestamp-format';
import {
  CloudFunctionsService,
  AnalyticsSummary,
  AnalyticsDailyPoint,
  UserActivityEvent,
  UserActivityResult,
} from 'src/app/services/cloud-functions.service';

type AnalyticsState = 'loading' | 'ready' | 'error';
type ActivityState = 'idle' | 'loading' | 'ready' | 'error';

const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

interface LocalDate {
  year: number;
  month: number;
  day: number;
}

function parseLocalDate(value: string | null): LocalDate | null {
  if (!value) {
    return null;
  }
  const match = DATE_PATTERN.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function todayLocal(): string {
  const now = new Date();
  const pad = (part: number): string => String(part).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

interface DateLabel {
  text: string;
}

@Component({
    selector: 'app-admin-analytics',
    templateUrl: './admin-analytics.component.html',
    styleUrls: ['./admin-analytics.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AdminAnalyticsComponent implements OnInit, OnDestroy {
  state: AnalyticsState = 'loading';
  summary: AnalyticsSummary | null = null;
  errorMessage = '';

  activityState: ActivityState = 'idle';
  activity: UserActivityResult | null = null;
  activityError = '';
  allUsers: User[] = [];
  selectedUid = '';
  selectedDate = todayLocal();

  private querySub?: Subscription;
  private usersSub?: Subscription;
  private activityRequestId = 0;

  constructor(
    private cloudFunctions: CloudFunctionsService,
    private adminService: AdminService,
    private route: ActivatedRoute,
    private router: Router,
  ) { }

  ngOnInit(): void {
    this.load();
    this.usersSub = this.adminService.allUsersObservable.subscribe((users: User[]) => {
      this.allUsers = Array.isArray(users) ? users : [];
    });
    this.querySub = this.route.queryParamMap.subscribe(params => this.applyQueryParams(params));
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
    this.usersSub?.unsubscribe();
    this.activityRequestId++;
  }

  load(): Promise<void> {
    this.state = 'loading';
    return this.cloudFunctions.adminAnalyticsSummary()
      .then(summary => {
        this.summary = summary;
        this.state = 'ready';
      })
      .catch((err: { code?: string; message?: string }) => {
        const code = err?.code ?? '';
        const setupError = code.includes('failed-precondition') || code.includes('permission-denied');
        this.errorMessage = setupError && err?.message ? err.message : 'Analytics data is unavailable.';
        this.state = 'error';
      });
  }

  onUserChange(uid: string): void {
    const validUid = USER_ID_PATTERN.test(uid) ? uid : '';
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { uid: validUid || null },
      queryParamsHandling: 'merge',
    });
  }

  onDateChange(date: string): void {
    if (!parseLocalDate(date)) {
      return;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { date },
      queryParamsHandling: 'merge',
    });
  }

  retryActivity(): void {
    this.loadActivity();
  }

  get userOptions(): { uid: string; label: string }[] {
    const options = this.allUsers.map(user => ({
      uid: user.id,
      label: user.name || user.email || user.id,
    }));
    const resultUser = this.activity?.user;
    if (resultUser && !options.some(option => option.uid === resultUser.uid)) {
      options.unshift({
        uid: resultUser.uid,
        label: resultUser.name || resultUser.email || resultUser.uid,
      });
    }
    return options;
  }

  get activityEvents(): UserActivityEvent[] {
    return this.activity?.events ?? [];
  }

  formatActivityTimestamp(createdAt: number): string {
    return formatAdminTimestamp(createdAt);
  }

  private applyQueryParams(params: ParamMap): void {
    const uidParam = params.get('uid');
    const dateParam = params.get('date');
    const validDate = parseLocalDate(dateParam);

    if (uidParam === null || uidParam === '') {
      this.selectedUid = '';
      if (validDate && dateParam) {
        this.selectedDate = dateParam;
      }
      this.resetActivity();
      return;
    }
    if (!USER_ID_PATTERN.test(uidParam)) {
      return;
    }
    this.selectedUid = uidParam;
    if (validDate && dateParam) {
      this.selectedDate = dateParam;
    } else if (dateParam === null || dateParam === '') {
      this.selectedDate = todayLocal();
    }
    this.loadActivity();
  }

  private loadActivity(): void {
    if (!this.selectedUid) {
      this.resetActivity();
      return;
    }
    const parsed = parseLocalDate(this.selectedDate) ?? parseLocalDate(todayLocal());
    if (!parsed) {
      this.resetActivity();
      return;
    }
    const startMs = new Date(parsed.year, parsed.month - 1, parsed.day).getTime();
    const endMs = new Date(parsed.year, parsed.month - 1, parsed.day + 1).getTime();
    const requestId = ++this.activityRequestId;
    this.activityState = 'loading';
    this.activity = null;
    this.activityError = '';
    this.cloudFunctions.adminUserActivity(this.selectedUid, startMs, endMs)
      .then(result => {
        if (requestId !== this.activityRequestId) {
          return;
        }
        this.activity = result;
        this.activityState = 'ready';
      })
      .catch((err: { code?: string; message?: string }) => {
        if (requestId !== this.activityRequestId) {
          return;
        }
        const code = err?.code ?? '';
        const setupError = code.includes('failed-precondition') || code.includes('permission-denied');
        this.activityError = setupError && err?.message ? err.message : 'User activity is unavailable.';
        this.activityState = 'error';
      });
  }

  private resetActivity(): void {
    this.activityRequestId++;
    this.activityState = 'idle';
    this.activity = null;
    this.activityError = '';
  }

  get daily(): AnalyticsDailyPoint[] {
    return this.summary?.daily ?? [];
  }

  get trendMax(): number {
    return this.daily.reduce(
      (max, point) => Math.max(max, point.users, point.sessions),
      0,
    );
  }

  get sessionsPoints(): string {
    return this.seriesPoints(this.daily.map(point => point.sessions), this.trendMax);
  }

  get usersPoints(): string {
    return this.seriesPoints(this.daily.map(point => point.users), this.trendMax);
  }

  get sessionsArea(): string {
    return this.areaPath(this.sessionsPoints);
  }

  get gridlineYs(): number[] {
    return [0.25, 0.5, 0.75, 1].map(fraction => this.chartY(fraction));
  }

  get dateLabels(): DateLabel[] {
    const points = this.daily;
    const count = points.length;
    if (count === 0) {
      return [];
    }
    const last = count - 1;
    const seen = new Set<string>();
    return [0, Math.floor(last / 2), last]
      .filter(index => {
        const text = points[index].date;
        if (seen.has(text)) {
          return false;
        }
        seen.add(text);
        return true;
      })
      .map((index): DateLabel => ({
        text: points[index].date,
      }));
  }

  get trendAriaLabel(): string {
    const peak = this.peakDay;
    if (!peak || !this.summary) {
      return 'Sessions and users trend';
    }
    return `Sessions and users from ${this.summary.range.start} to ${this.summary.range.end}. Peak day ${peak.date} with ${peak.sessions} sessions.`;
  }

  get peakDay(): AnalyticsDailyPoint | null {
    return this.daily.reduce<AnalyticsDailyPoint | null>(
      (peak, point) => (!peak || point.sessions > peak.sessions ? point : peak),
      null,
    );
  }

  get topPageValue(): number {
    return this.summary?.topPages[0]?.value ?? 0;
  }

  get topEventValue(): number {
    return this.summary?.topEvents[0]?.value ?? 0;
  }

  get insight(): string {
    if (!this.summary) {
      return '';
    }
    const topPage = this.summary.topPages[0];
    const pageViews = this.summary.totals.pageViews
      || this.summary.topPages.reduce((total, row) => total + row.value, 0);
    const share = this.formatPercent(this.percent(topPage?.value ?? 0, pageViews) / 100);
    const peak = this.peakDay;
    const lead = topPage
      ? `${topPage.label} leads with ${share} of page views.`
      : 'No page data is available.';
    const peakLine = peak
      ? ` ${peak.date} peaked at ${peak.sessions} sessions.`
      : '';
    return `${lead}${peakLine}`;
  }

  seriesPoints(values: number[], max: number): string {
    if (values.length === 0) {
      return '';
    }
    return values.map((value, index) => {
      const x = this.seriesX(index, values.length);
      return `${x},${this.chartY(max === 0 ? 0 : value / max)}`;
    }).join(' ');
  }

  areaPath(points: string): string {
    if (!points) {
      return '';
    }
    const coords = points.split(' ');
    const firstX = coords[0].split(',')[0];
    const lastX = coords[coords.length - 1].split(',')[0];
    const baseline = this.chartY(0);
    return `M${firstX},${baseline} L${coords.join(' L')} L${lastX},${baseline} Z`;
  }

  percent(value: number, total: number): number {
    if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(100, (value / total) * 100));
  }

  formatDuration(seconds: number): string {
    const total = Math.max(0, Math.round(seconds || 0));
    const minutes = Math.floor(total / 60);
    return `${minutes}:${String(total % 60).padStart(2, '0')}`;
  }

  formatPercent(fraction: number): string {
    const value = Number.isFinite(fraction) ? fraction : 0;
    return `${(value * 100).toFixed(1)}%`;
  }

  deviceShare(value: number): number {
    const total = this.deviceDenominator;
    return total === 0 ? 0 : value / total;
  }

  get deviceDenominator(): number {
    const sessions = this.summary?.totals.sessions ?? 0;
    return sessions > 0
      ? sessions
      : (this.summary?.devices ?? []).reduce((total, row) => total + row.value, 0);
  }

  private seriesX(index: number, count: number): number {
    return count <= 1 ? 0 : (index / (count - 1)) * 720;
  }

  private chartY(fraction: number): number {
    return 188 - fraction * 180;
  }
}
