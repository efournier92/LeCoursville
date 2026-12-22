import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewEncapsulation } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { Person } from 'src/app/models/person';
import { User } from 'src/app/models/user';
import { AnalyticsService } from 'src/app/services/analytics.service';
import { AuthService } from 'src/app/services/auth.service';
import { PeopleService } from 'src/app/services/people.service';
import {
  CalendarPage,
  CalendarPrintOptions,
  MONTH_NAMES,
  WEEKDAY_NAMES,
  buildCalendarPages,
} from './calendar-print.model';
import { calendarPrintPagesHtml } from './calendar-print-html';
import { fitCalendarLayout } from './calendar-print-layout';
import { CALENDAR_COLOR_OPTIONS, CALENDAR_COLORS, DEFAULT_CALENDAR_COLOR } from 'src/app/config/calendar-colors';

@Component({
    selector: 'app-calendar-print',
    templateUrl: './calendar-print.component.html',
    styleUrls: ['./calendar-print.component.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CalendarPrintComponent implements OnInit, OnDestroy, AfterViewInit {
  private static readonly PAPER_WIDTH_PX = 1056;
  readonly months = MONTH_NAMES;
  readonly weekdays = WEEKDAY_NAMES;
  readonly inkSwatches = CALENDAR_COLOR_OPTIONS;
  options: CalendarPrintOptions;
  scope: 'year' | 'month' = 'year';
  selectedMonth: number;
  customizeOpen = false;
  pages: CalendarPage[] = [];
  pagesHtml: SafeHtml = '';
  inkColor = CALENDAR_COLORS[DEFAULT_CALENDAR_COLOR].hex;
  status: 'loading' | 'ready' | 'error' = 'loading';
  yearError = '';

  private people: Person[] = [];
  private peopleSub?: Subscription;
  private loadedSub?: Subscription;
  private errorSub?: Subscription;
  private retrySub?: Subscription;
  private userSub?: Subscription;
  private dataLoaded = false;
  private pagesBuilt = false;
  private prefsApplied = false;
  private rootEl: HTMLElement | null = null;
  private resizeObserver?: ResizeObserver;
  private previewScale = 0;

  constructor(
    private peopleService: PeopleService,
    private analyticsService: AnalyticsService,
    private authService: AuthService,
    private route: ActivatedRoute,
    private sanitizer: DomSanitizer,
    private host: ElementRef<HTMLElement>,
  ) {
    const now = new Date();
    this.selectedMonth = now.getMonth() + 1;
    this.options = {
      year: now.getFullYear(),
      months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      includeBirthdays: true,
      includeAnniversaries: true,
      includeDeceased: false,
      includeHolidays: true,
    };
  }

  ngAfterViewInit(): void {
    this.scheduleFit();
  }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const year = Number(params.get('year'));
    const month = Number(params.get('month'));
    if (Number.isInteger(year) && year >= 1900 && year <= 2100) {
      this.options.year = year;
    }
    if (Number.isInteger(month) && month >= 1 && month <= 12) {
      this.selectedMonth = month;
    }
    this.applyScope();

    this.subscribeToPeople();
    this.subscribeToPrefs();

    this.analyticsService.logEvent('calendar_print_open', {
      year: this.options.year,
      month: this.selectedMonth,
    });
  }

  ngOnDestroy(): void {
    this.peopleSub?.unsubscribe();
    this.loadedSub?.unsubscribe();
    this.errorSub?.unsubscribe();
    this.retrySub?.unsubscribe();
    this.userSub?.unsubscribe();
    this.resizeObserver?.disconnect();
  }

  retry(): void {
    this.peopleSub?.unsubscribe();
    this.loadedSub?.unsubscribe();
    this.errorSub?.unsubscribe();
    this.retrySub?.unsubscribe();
    this.status = 'loading';
    this.dataLoaded = false;
    this.pagesBuilt = false;
    this.pages = [];
    this.pagesHtml = '';
    this.scheduleFit();
    // PeopleService exposes no reload API; getPeople() is the only path that opens a fresh stream.
    // minimalist: call PeopleService.reload() here if the service grows one.
    this.retrySub = this.peopleService.getPeople().valueChanges().subscribe({
      next: people => {
        this.people = people;
        this.dataLoaded = true;
        this.rebuild();
        this.status = this.pagesBuilt ? 'ready' : 'loading';
      },
      error: () => (this.status = 'error'),
    });
  }

  get selectedInkSwatch() {
    return this.inkSwatches.find(swatch => swatch.hex === this.inkColor) ?? this.inkSwatches[0];
  }

  get yearValid(): boolean {
    const year = Number(this.options.year);
    return Number.isInteger(year) && year >= 1900 && year <= 2100;
  }

  get printDisabled(): boolean {
    return !this.yearValid || this.status === 'error' || !this.dataLoaded || !this.pagesBuilt;
  }

  get statusText(): string {
    if (!this.yearValid) {
      return 'Enter a year between 1900 and 2100.';
    }
    if (!this.dataLoaded || !this.pagesBuilt) {
      return 'Loading calendar…';
    }
    return `${this.pages.length} ${this.pages.length === 1 ? 'page' : 'pages'}`;
  }

  stepYear(delta: number): void {
    const next = Number(this.options.year || 0) + delta;
    this.options.year = next;
    this.onOptionsChange();
  }

  onOptionsChange(): void {
    this.yearError = this.yearValid ? '' : 'Enter a year between 1900 and 2100.';
    this.applyScope();
  }

  onMonthChange(value: number | string): void {
    this.selectedMonth = Number(value);
    this.applyScope();
  }

  applyScope(): void {
    this.options.months = this.scope === 'month'
      ? [this.selectedMonth]
      : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    this.rebuild();
  }

  async print(): Promise<void> {
    if (this.printDisabled) {
      return;
    }

    this.analyticsService.logEvent('calendar_print_run', {
      year: this.options.year,
      months: this.options.months,
      includeBirthdays: this.options.includeBirthdays,
      includeAnniversaries: this.options.includeAnniversaries,
      includeDeceased: this.options.includeDeceased,
      includeHolidays: this.options.includeHolidays,
    });

    const previousTitle = document.title;
    document.title = this.pages.length === 1
      ? this.pages[0].title
      : 'LeCoursville Family Calendar';
    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      fitCalendarLayout(this.host.nativeElement);
      window.print();
    } finally {
      document.title = previousTitle;
    }
  }

  onInkChange(hex: string): void {
    this.inkColor = hex;
    this.scheduleFit();
  }

  private scheduleFit(): void {
    const run = (): void => {
      this.measurePreviewScale();
      fitCalendarLayout(this.host.nativeElement);
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      run();
    }
  }

  private measurePreviewScale(): void {
    const root = this.host.nativeElement.querySelector('.calendar-print-root') as HTMLElement | null;
    if (!root) {
      return;
    }
    if (root !== this.rootEl) {
      this.resizeObserver?.disconnect();
      this.rootEl = root;
      this.previewScale = 0;
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.measurePreviewScale());
        this.resizeObserver.observe(root);
      }
    }
    const styles = getComputedStyle(root);
    const contentWidth = root.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    if (contentWidth <= 0) {
      return;
    }
    const scale = contentWidth / CalendarPrintComponent.PAPER_WIDTH_PX;
    if (Math.abs(scale - this.previewScale) < 0.0001) {
      return;
    }
    this.previewScale = scale;
    root.style.setProperty('--calendar-print-scale', String(scale));
  }

  private subscribeToPeople(): void {
    this.peopleSub?.unsubscribe();
    this.loadedSub?.unsubscribe();
    this.errorSub?.unsubscribe();
    this.loadedSub = this.peopleService.peopleLoaded$.subscribe(
      loaded => {
        if (loaded) {
          this.dataLoaded = true;
          this.status = this.pagesBuilt ? 'ready' : 'loading';
        }
      },
      () => (this.status = 'error'),
    );
    this.errorSub = this.peopleService.loadError$.subscribe(
      error => {
        if (error) {
          this.status = 'error';
        }
      },
      () => (this.status = 'error'),
    );
    this.peopleSub = this.peopleService.people$.subscribe(
      people => {
        this.people = people;
        this.rebuild();
        if (this.dataLoaded && this.pagesBuilt) {
          this.status = 'ready';
        }
      },
      () => (this.status = 'error'),
    );
  }

  // Prefs live on the async user record, so apply them once it lands instead of the constructor.
  private subscribeToPrefs(): void {
    this.userSub?.unsubscribe();
    this.userSub = this.authService.userObservable.subscribe(
      (user: User) => {
        if (this.prefsApplied || !user?.id) {
          return;
        }
        this.prefsApplied = true;
        const prefs = user.prefs?.calendar ?? {};
        this.options.includeBirthdays = prefs.showBirthdays ?? true;
        this.options.includeAnniversaries = prefs.showAnniversaries ?? true;
        this.options.includeDeceased = prefs.showNotLiving ?? false;
        this.options.includeHolidays = prefs.showHolidays ?? true;
        this.rebuild();
      },
      () => (this.status = 'error'),
    );
  }

  private rebuild(): void {
    if (!this.yearValid) {
      this.pages = [];
      this.pagesBuilt = false;
      this.pagesHtml = '';
      return;
    }
    this.pages = buildCalendarPages(this.people, this.options);
    this.pagesHtml = this.sanitizer.bypassSecurityTrustHtml(calendarPrintPagesHtml(this.pages));
    this.pagesBuilt = true;
    this.scheduleFit();
  }
}
