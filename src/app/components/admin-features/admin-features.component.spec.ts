import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestSharedModule } from '../../../test-shared.module';
import { AppModule } from '../../app.module';
import { AdminFeaturesComponent } from './admin-features.component';
import { FeatureFlagAuditRecord, FeatureFlagsService } from 'src/app/services/feature-flags.service';
import { AuthService } from 'src/app/services/auth.service';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';

// The explicit flag ids the page must render: a dropped FEATURES entry or a
// duplicate both fail here instead of cancelling out in a length compare.
const EXPECTED_FEATURE_IDS = [
  'people', 'contacts', 'calendar', 'dynamicCalendarPrinter', 'songs', 'music',
  'videos', 'enablePhotoAlbums', 'expressions', 'chat', 'googleSignIn',
];
const EXPECTED_FEATURE_COUNT = EXPECTED_FEATURE_IDS.length;

describe('AdminFeaturesComponent', () => {
  let component: AdminFeaturesComponent;
  let fixture: ComponentFixture<AdminFeaturesComponent>;
  let mockFeatureFlagsService: jasmine.SpyObj<FeatureFlagsService>;
  let auditSource: BehaviorSubject<FeatureFlagAuditRecord[]>;

  beforeEach(async () => {
    auditSource = new BehaviorSubject<FeatureFlagAuditRecord[]>([]);
    const spy = jasmine.createSpyObj('FeatureFlagsService', [
      'getAllFeatureFlags',
      'setFeatureFlag',
      'getPromotedRoute',
      'setPromotedRoute',
      'getPendingPromotedRoute',
      'setPendingPromotedRoute',
      'addFeatureFlagAudit',
      'getFeatureFlagAudit',
      'flagsReady',
    ]);
    spy.getAllFeatureFlags.and.returnValue(of({}));
    spy.getPromotedRoute.and.returnValue(of(null));
    spy.setPromotedRoute.and.returnValue(Promise.resolve());
    spy.getPendingPromotedRoute.and.returnValue(of(null));
    spy.setPendingPromotedRoute.and.returnValue(Promise.resolve());
    spy.addFeatureFlagAudit.and.returnValue(Promise.resolve());
    spy.getFeatureFlagAudit.and.returnValue(auditSource.asObservable());
    spy.flagsReady.and.returnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [AppModule, TestSharedModule, MatSlideToggleModule],
      declarations: [AdminFeaturesComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: FeatureFlagsService, useValue: spy },
        { provide: AuthService, useValue: { userObservable: of({ id: 'admin-1', email: 'admin@e2e.local' }) } },
      ]
    }).compileComponents();

    mockFeatureFlagsService = TestBed.inject(FeatureFlagsService) as jasmine.SpyObj<FeatureFlagsService>;
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('on init, calls featureFlagsService.getAllFeatureFlags()', () => {
    expect(mockFeatureFlagsService.getAllFeatureFlags).toHaveBeenCalled();
  });

  it('renders exactly the expected feature rows', () => {
    fixture.detectChanges();
    const items = fixture.nativeElement.querySelectorAll('.feature-row');
    expect(items.length).toBe(EXPECTED_FEATURE_COUNT);

    const ids = Array.from(
      fixture.nativeElement.querySelectorAll('[data-testid^="feature-toggle-"]') as NodeListOf<HTMLElement>,
    ).map(el => el.getAttribute('data-testid')!.replace('feature-toggle-', ''));
    expect(ids.sort()).toEqual([...EXPECTED_FEATURE_IDS].sort());
  });

  it('gives every feature toggle an accessible name', () => {
    const toggles = Array.from(
      fixture.nativeElement.querySelectorAll('mat-slide-toggle') as NodeListOf<HTMLElement>,
    );

    expect(toggles.length).toBe(EXPECTED_FEATURE_COUNT);
    // The visible label sits inside the toggle, so it is the control's
    // accessible name (Material renders it as the mdc-label content).
    toggles.forEach(toggle => expect(toggle.textContent?.trim()).toBeTruthy());
  });

  it('structures the Promoted Route card with titled sections and two Landing Page labels', () => {
    const card = fixture.nativeElement.querySelector('.promoted-route-card') as HTMLElement;
    expect(card.querySelector('.admin-card-title')?.textContent?.trim()).toBe('Promoted Route');

    const headings = Array.from(card.querySelectorAll('.promoted-route-subtitle'))
      .map((el: HTMLElement) => el.textContent?.trim());
    expect(headings).toEqual(['Approved Users', 'Pending Users']);

    const labels = Array.from(card.querySelectorAll('mat-label'))
      .map((el: HTMLElement) => el.textContent?.trim());
    expect(labels.filter(text => text === 'Landing Page').length).toBe(2);
  });

  it('renders the three surface group labels', () => {
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.feature-group-label') as NodeListOf<HTMLElement>,
    ).map((el) => el.textContent?.trim());
    expect(labels).toEqual(['People', 'Content', 'System']);
  });

  it('renders dynamicCalendarPrinter under the Content group', () => {
    const groups = Array.from(
      fixture.nativeElement.querySelectorAll('.feature-group') as NodeListOf<HTMLElement>,
    );
    const content = groups.find(
      group => group.querySelector('.feature-group-label')?.textContent?.trim() === 'Content',
    );
    expect(content).toBeTruthy();
    expect(content!.querySelector('[data-testid="feature-toggle-dynamicCalendarPrinter"]')).not.toBeNull();
    for (const group of groups) {
      if (group !== content) {
        expect(group.querySelector('[data-testid="feature-toggle-dynamicCalendarPrinter"]')).toBeNull();
      }
    }
  });

  it('renders chat under the Content group', () => {
    const groups = Array.from(
      fixture.nativeElement.querySelectorAll('.feature-group') as NodeListOf<HTMLElement>,
    );
    const content = groups.find(
      group => group.querySelector('.feature-group-label')?.textContent?.trim() === 'Content',
    );
    expect(content).toBeTruthy();
    expect(content!.querySelector('[data-testid="feature-toggle-chat"]')).not.toBeNull();
    for (const group of groups) {
      if (group !== content) {
        expect(group.querySelector('[data-testid="feature-toggle-chat"]')).toBeNull();
      }
    }
  });

  it('renders and writes the dynamic calendar printer toggle by its stable id', async () => {
    const toggle = fixture.nativeElement.querySelector(
      '[data-testid="feature-toggle-dynamicCalendarPrinter"]',
    ) as HTMLElement;
    expect(toggle.textContent).toContain('Dynamic Calendar Printer');
    const switchButton = toggle.querySelector('button[role="switch"]') as HTMLButtonElement;
    expect(switchButton.getAttribute('aria-checked')).toBe('false');

    await component.onToggle('dynamicCalendarPrinter', true);
    expect(mockFeatureFlagsService.setFeatureFlag).toHaveBeenCalledWith('dynamicCalendarPrinter', true);
  });

  it('shows a loading skeleton until the flags arrive', () => {
    fixture.destroy();
    const ready$ = new Subject<boolean>();
    const flags$ = new Subject<Record<string, never>>();
    mockFeatureFlagsService.flagsReady.and.returnValue(ready$);
    mockFeatureFlagsService.getAllFeatureFlags.and.returnValue(flags$);
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="features-loading"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('.feature-row').length).toBe(0);

    ready$.next(true);
    flags$.next({});
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="features-loading"]')).toBeFalsy();
    expect(fixture.nativeElement.querySelectorAll('.feature-row').length).toBe(EXPECTED_FEATURE_COUNT);
  });

  it('shows a retryable error and recovers after retrying', () => {
    fixture.destroy();
    let attempt = 0;
    mockFeatureFlagsService.getAllFeatureFlags.and.callFake(() => {
      attempt += 1;
      return attempt === 1
        ? throwError(() => new Error('offline'))
        : of({});
    });
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.loadError).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-load-error')).toBeTruthy();

    component.retry();
    fixture.detectChanges();

    expect(component.loadError).toBe('');
    expect(fixture.nativeElement.querySelectorAll('.feature-row').length).toBe(EXPECTED_FEATURE_COUNT);
  });

  it('isEnabled() returns true when Firebase flag is null (default ON)', () => {
    component.flagsMap = {};
    expect(component.isEnabled('music')).toBe(true);
  });

  it('isEnabled() returns true when Firebase flag has enabled: true', () => {
    component.flagsMap = { music: { enabled: true, updatedAt: Date.now() } };
    expect(component.isEnabled('music')).toBe(true);
  });

  it('isEnabled() returns false when Firebase flag has enabled: false', () => {
    component.flagsMap = { music: { enabled: false, updatedAt: Date.now() } };
    expect(component.isEnabled('music')).toBe(false);
  });

  it('onToggle() calls featureFlagsService.setFeatureFlag() with correct args', () => {
    component.onToggle('music', true);
    expect(mockFeatureFlagsService.setFeatureFlag).toHaveBeenCalledWith('music', true);
  });

  it('clicking a toggle calls onToggle() with the new boolean value', () => {
    component.onToggle('videos', false);
    expect(mockFeatureFlagsService.setFeatureFlag).toHaveBeenCalledWith('videos', false);
  });

  it('reverts the toggle and shows an error when the write is rejected', async () => {
    component.flagsMap = { music: { enabled: true, updatedAt: Date.now() } };
    fixture.detectChanges();
    mockFeatureFlagsService.setFeatureFlag.and.callFake(() => Promise.reject(new Error('offline')));

    const switchButton = fixture.nativeElement.querySelector(
      '[data-testid="feature-toggle-music"] button[role="switch"]',
    ) as HTMLButtonElement;
    expect(switchButton.getAttribute('aria-checked')).toBe('true');

    switchButton.click();
    fixture.detectChanges();
    await fixture.whenStable();
    await Promise.resolve();
    fixture.detectChanges();

    expect(mockFeatureFlagsService.setFeatureFlag).toHaveBeenCalledWith('music', false);
    expect(component.isEnabled('music')).toBe(true);
    const reverted = fixture.nativeElement.querySelector(
      '[data-testid="feature-toggle-music"] button[role="switch"]',
    ) as HTMLButtonElement;
    expect(reverted.getAttribute('aria-checked')).toBe('true');
    expect(
      fixture.nativeElement.querySelector('[data-testid="features-toggle-error"]'),
    ).not.toBeNull();
  });

  it('writes one audit row per successful toggle change', async () => {
    component.flagsMap = { music: { enabled: true, updatedAt: Date.now() } };
    fixture.detectChanges();

    await component.onToggle('music', false);

    expect(mockFeatureFlagsService.addFeatureFlagAudit).toHaveBeenCalledWith(
      jasmine.objectContaining({
        flagId: 'music',
        field: 'enabled',
        from: true,
        to: false,
        actorUid: 'admin-1',
        actorEmail: 'admin@e2e.local',
      }),
    );
  });

  it('records the promoted route as the changed field', async () => {
    mockFeatureFlagsService.getPromotedRoute.and.returnValue(of('/calendar'));
    fixture.destroy();
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    await component.onPromotedRouteChange('/chat');

    expect(mockFeatureFlagsService.addFeatureFlagAudit).toHaveBeenCalledWith(
      jasmine.objectContaining({
        flagId: 'promotedRoute',
        field: 'promotedRoute',
        from: '/calendar',
        to: '/chat',
        actorUid: 'admin-1',
        actorEmail: 'admin@e2e.local',
      }),
    );
  });

  it('keeps the toggle when the audit write fails and shows an inline note', async () => {
    spyOn(console, 'error');
    component.flagsMap = { music: { enabled: true, updatedAt: Date.now() } };
    mockFeatureFlagsService.addFeatureFlagAudit.and.returnValue(Promise.reject(new Error('offline')));

    await component.onToggle('music', false);
    await Promise.resolve();
    fixture.detectChanges();

    expect(mockFeatureFlagsService.setFeatureFlag).toHaveBeenCalledWith('music', false);
    expect(component.isEnabled('music')).toBe(true);
    const note = fixture.nativeElement.querySelector('[data-testid="feature-audit-notice"]');
    expect(note?.textContent).toContain('saved but could not be added to the audit trail');
  });

  it('renders the empty audit state', () => {
    expect(
      fixture.nativeElement.querySelector('[data-testid="feature-audit-empty"]')?.textContent?.trim(),
    ).toBe('No flag changes recorded yet.');
  });

  it('renders the latest ten audit changes newest first with absolute time and from/to values', () => {
    const entries: FeatureFlagAuditRecord[] = Array.from({ length: 12 }, (_, index) => ({
      flagId: index % 2 === 0 ? 'music' : 'promotedRoute',
      field: index % 2 === 0 ? 'enabled' : 'promotedRoute',
      from: index % 2 === 0 ? true : '/calendar',
      to: index % 2 === 0 ? false : '/chat',
      actorUid: `admin-${index}`,
      actorEmail: `admin-${index}@e2e.local`,
      at: new Date(2026, 0, index + 1, 9, 30).getTime(),
    }));
    auditSource.next(entries);
    fixture.detectChanges();

    expect(component.auditHistory.length).toBe(10);
    expect(component.auditHistory[0].at).toBe(entries[11].at);

    const rows = fixture.nativeElement.querySelectorAll(
      '[data-testid="feature-audit-table"] tbody tr',
    ) as NodeListOf<HTMLElement>;
    expect(rows.length).toBe(10);
    expect(rows[0].textContent).toContain('admin-11@e2e.local');
    expect(rows[0].textContent).toContain('Promoted Route');
    expect(rows[0].textContent).toContain('/calendar');
    expect(rows[0].textContent).toContain('/chat');
    expect(rows[0].textContent).toMatch(/\d{4}-\d{2}-\d{2}-\d{4}/);
    expect(rows[1].textContent).toContain('Audio');
    expect(rows[1].textContent).toContain('On');
    expect(rows[1].textContent).toContain('Off');
  });

  it('reverts the promoted route and shows the toggle error when the write fails', async () => {
    mockFeatureFlagsService.getPromotedRoute.and.returnValue(of('/calendar'));
    fixture.destroy();
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    expect(component.promotedRoute).toBe('/calendar');

    mockFeatureFlagsService.setPromotedRoute.and.returnValue(Promise.reject(new Error('offline')));
    await component.onPromotedRouteChange('/chat');
    fixture.detectChanges();

    expect(component.promotedRoute).toBe('/calendar');
    expect(
      fixture.nativeElement.querySelector('[data-testid="features-toggle-error"]'),
    ).not.toBeNull();
    expect(mockFeatureFlagsService.addFeatureFlagAudit).not.toHaveBeenCalled();
  });

  it('warns when the selected promoted route belongs to a flag that is off', () => {
    mockFeatureFlagsService.getPromotedRoute.and.returnValue(of('/chat'));
    fixture.destroy();
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.flagsMap = { chat: { enabled: false, updatedAt: Date.now() } };
    fixture.detectChanges();

    expect(component.promotedRouteWarning).toContain('Chat is currently off');
  });

  it('renders exactly the pending landing route options', () => {
    expect(component.pendingRouteOptions).toEqual([
      { label: 'Photos', route: '/photos' },
      { label: 'Videos', route: '/media/video' },
      { label: 'Audio', route: '/media/audio' },
      { label: 'Account', route: '/account' },
    ]);
  });

  it('warns when the pending route is off the allowlist or its flag is off', () => {
    fixture.destroy();
    fixture = TestBed.createComponent(AdminFeaturesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    for (const route of ['/calendar', '/expressions', '/upload']) {
      component.promotedRoutePending = route;
      expect(component.pendingRouteWarning).toContain('not an allowed pending landing page');
    }

    component.promotedRoutePending = '/media/audio';
    component.flagsMap = { music: { enabled: false, updatedAt: Date.now() } };
    expect(component.pendingRouteWarning).toContain('Audio is currently off');
  });

  it('shows the absolute local changed time from the flag updatedAt', () => {
    component.flagsMap = {
      music: { enabled: true, updatedAt: new Date(2026, 0, 2, 3, 4).getTime() },
    };
    fixture.detectChanges();

    expect(component.changedLabel('music')).toBe('Changed 2026-01-02-0304');
  });
});
