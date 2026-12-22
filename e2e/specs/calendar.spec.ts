import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { expectNoHorizontalOverflow } from '../helpers/overflow';
import { readDb, writeDb } from '../helpers/admin-db';

let prefsUid: string | null = null;
let savedCalendarPrefs: unknown = null;

async function adminUid(): Promise<string | null> {
  const users = await readDb<Record<string, { email?: string }>>('users');
  return Object.entries(users ?? {}).find(([, user]) => user?.email === 'admin@e2e.local')?.[0] ?? null;
}

test.describe('calendar', () => {
  test.afterEach(async () => {
    // Restore user prefs first: a failing feature-flag write must not skip it.
    if (prefsUid) {
      await writeDb(`users/${prefsUid}/prefs/calendar`, savedCalendarPrefs);
      prefsUid = null;
      savedCalendarPrefs = null;
    }
    await writeDb('features/dynamicCalendarPrinter/enabled', false);
  });

  test.beforeEach(async () => {
    // Default is legacy mode; enable the generated printer for this suite.
    await writeDb('features/dynamicCalendarPrinter/enabled', true);
  });

  test('top bar keeps filters on one horizontal row without label overlap', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 1280, height: 900 });
    try {
      await page.goto('/calendar');
      const filters = page.locator('.calendar-toolbar-filters');
      await expect(filters).toHaveCSS('flex-direction', 'row');

      const gaps = await filters.locator('mat-slide-toggle').evaluateAll((toggles) =>
        toggles.map((toggle) => {
          const track = toggle.querySelector('.mdc-switch__track');
          const label = toggle.querySelector('label');
          if (!track || !label) return null;
          return label.getBoundingClientRect().left - track.getBoundingClientRect().right;
        }));
      expect(gaps).not.toContain(null);
      for (const gap of gaps) {
        expect(gap, `label/track gap ${gaps.join(',')}`).toBeGreaterThanOrEqual(0);
      }

      const handles = await filters.locator('mat-slide-toggle').evaluateAll((toggles) =>
        toggles.map((toggle) => {
          const track = toggle.querySelector('.mdc-switch__track');
          const handle = toggle.querySelector('.mdc-switch__handle');
          if (!track || !handle) return null;
          const t = track.getBoundingClientRect();
          const h = handle.getBoundingClientRect();
          return { track: { left: t.left, right: t.right, top: t.top, bottom: t.bottom },
            handle: { left: h.left, right: h.right, top: h.top, bottom: h.bottom } };
        }));
      expect(handles).not.toContain(null);
      for (const box of handles) {
        expect(box!.handle.right - box!.handle.left, `handle boxes ${JSON.stringify(handles)}`).toBeGreaterThan(0);
        expect(box!.handle.left, `handle left ${JSON.stringify(box)}`).toBeGreaterThanOrEqual(box!.track.left - 1);
        expect(box!.handle.right, `handle right ${JSON.stringify(box)}`).toBeLessThanOrEqual(box!.track.right + 1);
        expect(box!.handle.top, `handle top ${JSON.stringify(box)}`).toBeGreaterThanOrEqual(box!.track.top - 1);
        expect(box!.handle.bottom, `handle bottom ${JSON.stringify(box)}`).toBeLessThanOrEqual(box!.track.bottom + 1);
      }

      const bar = await page.locator('app-page-toolbar .page-toolbar').boundingBox();
      expect(bar).not.toBeNull();
      expect(bar!.height).toBeLessThan(120);
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('top bar does not overflow horizontally at 900px and 768px', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    try {
      for (const width of [900, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/calendar');
        // The month grid is an intentional horizontal scroller, so only the
        // toolbar is asserted here.
        await expectNoHorizontalOverflow(page.locator('app-page-toolbar .page-toolbar'));
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('all seven day columns fit the viewport at desktop and 900px', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    try {
      for (const width of [1280, 900]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/calendar');
        await expect(page.locator('.cal-days')).toBeVisible();
        const grid = page.locator('.calendar-month-view-container');
        const saturday = page.locator('.cal-header .cal-cell').last();
        await expect(saturday).toContainText('Saturday');
        const gridBox = await grid.boundingBox();
        const satBox = await saturday.boundingBox();
        expect(gridBox).not.toBeNull();
        expect(satBox).not.toBeNull();
        // Grid never extends past the viewport and Saturday is fully visible.
        expect(gridBox!.x + gridBox!.width).toBeLessThanOrEqual(width);
        expect(satBox!.x).toBeGreaterThanOrEqual(0);
        expect(satBox!.x + satBox!.width).toBeLessThanOrEqual(width);
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('pinned month shows the seeded birthday and anniversary', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=11');
    // Carol & Dave anniversary is seeded on November 14. (Anniversary titles
    // render as split spans: primary + '&' + spouse.)
    await expect(page.locator('.event-anniv', { hasText: 'Dave Davis' }).first()).toBeVisible();
    await expect(page.locator('.calendar-month-label')).toHaveText('November');
    await expect(page.locator('.calendar-year-label')).toHaveText('2026');
  });

  test('a birthday in another month is NOT shown in the pinned month', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=11');
    // Alice's birthday is seeded in March.
    await expect(page.locator('.event-birth', { hasText: 'Alice Anderson' })).toHaveCount(0);
  });

  test('view switch changes the month, year, and rendered events', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    const monthLabel = page.locator('.calendar-month-label');
    await expect(monthLabel).toHaveText('March');
    await expect(page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()).toBeVisible();

    await page.locator('.calendar-nav-btn').last().click();
    await expect(monthLabel).toHaveText('April');
    await expect(page.locator('.event-birth', { hasText: 'Ben Brown' }).first()).toBeVisible();
    await expect(page.locator('.event-birth', { hasText: 'Alice Anderson' })).toHaveCount(0);

    // Previous restores the month and its events.
    await page.locator('.calendar-nav-btn').first().click();
    await expect(monthLabel).toHaveText('March');
    await expect(page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()).toBeVisible();
  });

  test('print opens the generated calendar route', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    await page.getByRole('button', { name: 'Print' }).click();
    await expect(page).toHaveURL(/\/calendar\/print/);
    await expect(page.getByTestId('calendar-print-page')).toHaveCount(12);
    const firstPage = page.getByTestId('calendar-print-page').first();
    await expect(firstPage.getByTestId('calendar-print-month-name')).toHaveText('January');
    await expect(firstPage.getByTestId('calendar-print-year-label')).toHaveText('2026');
    await expect(firstPage.getByTestId('calendar-print-brand')).toHaveText(/^LeCours Family$/i);
  });

  test('event tags use the family color and fall back to brand', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    // Alice is family-1 #F44336; Nora has no family, so brand applies.
    const alder = page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()
      .locator('.calendar-cell-event-container');
    const noFamily = page.locator('.event-birth', { hasText: 'Nora Nobody' }).first()
      .locator('.calendar-cell-event-container');
    await expect(alder).toBeVisible();
    await expect(noFamily).toBeVisible();
    await expect(alder).toHaveCSS('border-left-color', 'rgb(244, 67, 54)');
    await expect(noFamily).toHaveCSS('border-left-color', 'rgb(39, 116, 74)');

    // A second family proves the accent follows the family, not the event type.
    await page.goto('/calendar?year=2026&month=4');
    const cedar = page.locator('.event-birth', { hasText: 'Ben Brown' }).first()
      .locator('.calendar-cell-event-container');
    await expect(cedar).toBeVisible();
    await expect(cedar).toHaveCSS('border-left-color', 'rgb(33, 150, 243)');

    // Anniversaries resolve the family color through their anchor person too.
    await page.goto('/calendar?year=2026&month=11');
    const anniversary = page.locator('.event-anniv', { hasText: 'Dave Davis' }).first()
      .locator('.calendar-cell-event-container');
    await expect(anniversary).toBeVisible();
    await expect(anniversary).toHaveCSS('border-left-color', 'rgb(244, 67, 54)');

    // Family identity is not colour-only: the tag carries the family name.
    await page.goto('/calendar?year=2026&month=3');
    const alderTag = page.locator('.event-birth', { hasText: 'Alice Anderson' }).first();
    await expect(alderTag.locator('.calendar-cell-event-container')).toHaveAttribute('title', 'Family: Alder');
    await expect(alderTag.locator('.calendar-cell-event-container')).toContainText('Alder');
  });

  test('today marker uses a brand circle and a brand cell wash', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const today = page.locator('.cal-day-cell.cal-today');
    await expect(today).toBeVisible();
    await expect(today.locator('.cal-day-number')).toHaveCSS('background-color', 'rgb(39, 116, 74)');
    await expect(today.locator('.cal-day-number')).toHaveCSS('color', 'rgb(255, 255, 255)');
    const wash = await today.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(wash).not.toBe('rgba(0, 0, 0, 0)');
  });

  test('wrapped tag labels share one left edge', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    const label = page.locator('.event-birth', { hasText: 'Bartholomew' }).first()
      .locator('.event-title-link').first();
    await expect(label).toBeVisible();
    await expect(label).toHaveCSS('text-indent', '0px');

    const lineLefts = await label.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).map((rect) => Math.round(rect.left));
    });
    expect(lineLefts.length).toBeGreaterThan(1);
    expect(new Set(lineLefts).size, `wrapped line offsets ${lineLefts.join(',')}`).toBe(1);

    await page.goto('/calendar?year=2026&month=12');
    const holiday = page.locator('.event-holiday', { hasText: 'Christmas Day' }).first()
      .locator('.event-title-holiday');
    await expect(holiday).toBeVisible();
    await expect(holiday).toHaveCSS('text-indent', '0px');
  });

  test('anniversary ampersand row keeps both names on one left edge', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    const anniversary = page.locator('.event-anniv', { hasText: 'Alexandria' }).first();
    const primary = anniversary.locator('.event-title-link').first();
    const spouse = anniversary.locator('.event-title-spouse-link').first();
    await expect(primary).toBeVisible();
    await expect(spouse).toBeVisible();
    await expect(primary).toHaveCSS('text-indent', '0px');
    await expect(spouse).toHaveCSS('text-indent', '0px');

    const lefts = await Promise.all([primary, spouse].map((locator) =>
      locator.evaluate((el) => Math.round(el.getBoundingClientRect().left))));
    expect(Math.abs(lefts[0] - lefts[1]), `name offsets ${lefts.join(',')}`).toBeLessThanOrEqual(1);
  });

  test('event tags are inset 4px from the day cell edge', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    const tag = page.locator('.event-birth .calendar-cell-event-container').first();
    await expect(tag).toBeVisible();
    const inset = await tag.evaluate((el) => {
      const cell = el.closest('.cal-day-cell');
      if (!cell) return null;
      return Math.round(el.getBoundingClientRect().left - cell.getBoundingClientRect().left);
    });
    expect(inset).toBe(4);
  });

  test('month picker selection changes the month and events, and closes on outside click or Escape', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    const pill = page.locator('.calendar-month-year-pill');
    const panel = page.locator('.calendar-datepicker-panel');
    await expect(panel).toHaveCount(0);

    await pill.click();
    await expect(panel).toBeVisible();
    await expect(pill).toHaveAttribute('aria-expanded', 'true');

    // Select November: the header, year, and rendered anniversary must all change.
    await panel.locator('.calendar-datepicker-cell').nth(10).click();
    await expect(panel).toHaveCount(0);
    await expect(pill).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.calendar-month-label')).toHaveText('November');
    await expect(page.locator('.calendar-year-label')).toHaveText('2026');
    await expect(page.locator('.event-anniv', { hasText: 'Dave Davis' }).first()).toBeVisible();

    await pill.click();
    await expect(panel).toBeVisible();
    await page.locator('.calendar-nav-row').click({ position: { x: 4, y: 4 } });
    await expect(panel).toHaveCount(0);
    await expect(pill).toHaveAttribute('aria-expanded', 'false');

    await pill.click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(pill).toBeFocused();
  });

  test('Now returns to the current month from a different year and month', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2024&month=1');

    await expect(page.locator('.calendar-month-label')).toHaveText('January');
    await expect(page.locator('.calendar-year-label')).toHaveText('2024');

    const today = page.locator('.calendar-today-btn');
    await expect(today).toHaveText('Now');
    await today.click();

    const now = new Date();
    const monthName = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(now);
    await expect(page.locator('.calendar-month-label')).toHaveText(monthName);
    await expect(page.locator('.calendar-year-label')).toHaveText(String(now.getFullYear()));
    await expect(page).toHaveURL(new RegExp(`month=${now.getMonth() + 1}`));
    // Already on the current month now, so the shortcut retires itself.
    await expect(today).toBeHidden();
  });

  test('Today shortcut hides while already on the current month', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    await expect(page.locator('.calendar-today-btn')).toHaveCount(0);
    await page.goto('/calendar?year=2024&month=1');
    await expect(page.locator('.calendar-today-btn')).toBeVisible();
  });

  test('view toggle and Today shortcut sit right-aligned in the nav row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2024&month=1');
    const row = page.locator('.calendar-nav-row');
    const pill = page.locator('.calendar-month-year-pill');
    const today = page.locator('.calendar-today-btn');
    const toggle = page.locator('.calendar-view-toggle');
    await expect(today).toBeVisible();
    await expect(toggle).toBeVisible();
    const rowBox = (await row.boundingBox())!;
    const pillBox = (await pill.boundingBox())!;
    const todayBox = (await today.boundingBox())!;
    const toggleBox = (await toggle.boundingBox())!;
    // Same row: vertical centers line up.
    const pillCenterY = pillBox.y + pillBox.height / 2;
    const todayCenterY = todayBox.y + todayBox.height / 2;
    expect(Math.abs(pillCenterY - todayCenterY)).toBeLessThan(4);
    // The toggle holds the far right edge of the row.
    expect(Math.abs((toggleBox.x + toggleBox.width) - (rowBox.x + rowBox.width))).toBeLessThan(2);
    // Now sits immediately to its left.
    expect(todayBox.x + todayBox.width).toBeLessThanOrEqual(toggleBox.x + 1);
    expect(todayBox.x).toBeGreaterThanOrEqual(pillBox.x + pillBox.width);
  });

  test('nav row keeps its vertical rhythm at desktop and 390px', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');

    const navRow = page.locator('.calendar-nav-row');
    const toolbar = page.locator('app-page-toolbar');
    await expect(navRow).toHaveCSS('margin-top', '20px');
    await expect(navRow).toHaveCSS('margin-bottom', '20px');
    const desktopMargins = await navRow.evaluate((el) => {
      const styles = getComputedStyle(el);
      return { top: parseFloat(styles.marginTop), bottom: parseFloat(styles.marginBottom) };
    });
    expect(desktopMargins.top).toBe(desktopMargins.bottom);
    const desktopToolbar = (await toolbar.boundingBox())!;
    const desktopGap = (await navRow.boundingBox())!.y - (desktopToolbar.y + desktopToolbar.height);
    expect(Math.round(desktopGap)).toBe(20);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/calendar');
    await expect(navRow).toHaveCSS('margin-top', '20px');
    await expect(navRow).toHaveCSS('margin-bottom', '20px');
    const mobileMargins = await navRow.evaluate((el) => {
      const styles = getComputedStyle(el);
      return { top: parseFloat(styles.marginTop), bottom: parseFloat(styles.marginBottom) };
    });
    expect(mobileMargins.top).toBe(mobileMargins.bottom);
    const mobileToolbar = (await toolbar.boundingBox())!;
    const mobileGap = (await navRow.boundingBox())!.y - (mobileToolbar.y + mobileToolbar.height);
    expect(Math.round(mobileGap)).toBe(20);
  });

  test('mobile toolbar collapses filters behind a Filters button and shows the filled Print Calendar action', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.goto('/calendar');
      const filters = page.locator('.calendar-toolbar-filters');
      const toggle = page.locator('.calendar-filters-toggle');
      // Collapsed by default: the switches are hidden until the button opens them.
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(filters).toBeHidden();

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(filters).toBeVisible();
      const columns = await filters.evaluate((el) =>
        getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length);
      expect(columns).toBe(2);

      await expect(page.locator('.calendar-print-button')).toBeHidden();
      const print = page.locator('.calendar-print-button-mobile');
      await expect(print).toBeVisible();
      await expect(print).toHaveText(/Print Calendar/);
      await expect(print).toHaveCSS('background-color', 'rgb(39, 116, 74)');
      const printBox = await print.boundingBox();
      expect(printBox).not.toBeNull();
      expect(printBox!.height).toBeGreaterThanOrEqual(44);
      expect(printBox!.width).toBeGreaterThanOrEqual(200);

      const clips = await filters.locator('mat-slide-toggle').evaluateAll((toggles) =>
        toggles.map((toggle) => toggle.scrollWidth - toggle.clientWidth));
      for (const clip of clips) {
        expect(clip).toBeLessThanOrEqual(1);
      }

      const pageOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(pageOverflow).toBeLessThanOrEqual(0);
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('legacy picker uses the shared scale and the primary action treatment', async ({ page }) => {
    await writeDb('features/dynamicCalendarPrinter/enabled', false);
    await login(page, 'admin');
    await page.goto('/calendar');
    await page.getByRole('button', { name: 'Print' }).click();

    await expect(page.getByTestId('calendar-legacy-picker')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Print Calendar' })).toBeVisible();
    const year = new Date().getFullYear().toString();
    await expect(page.getByRole('button', { name: year, exact: true })).toBeVisible();

    await expect(page.locator('.calendar-printer-action-btn')).toHaveCSS('background-color', 'rgb(39, 116, 74)');

    const content = page.locator('.mat-mdc-dialog-content');
    await expect(content).toBeVisible();
    const padding = await content.evaluate((el) => {
      const styles = getComputedStyle(el);
      return { top: parseFloat(styles.paddingTop), left: parseFloat(styles.paddingLeft) };
    });
    // The shared dialog scale sets a 12px content top gap under the modal polish.
    expect(padding.top).toBeGreaterThanOrEqual(12);
    expect(padding.left).toBeGreaterThanOrEqual(24);
  });

  test('passed-away filter uses plain language, not the old jargon', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    await expect(page.getByRole('switch', { name: 'Show deceased' })).toBeVisible();
    await expect(page.getByText('Include Not Living')).toHaveCount(0);
  });

  test('Print is a labelled control with a print icon', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const print = page.getByRole('button', { name: 'Print', exact: true });
    await expect(print).toBeEnabled();
    await expect(print.locator('mat-icon')).toHaveText('print');
  });

  test('legacy picker summarises the active filters as they change', async ({ page }) => {
    prefsUid = await adminUid();
    savedCalendarPrefs = prefsUid
      ? await readDb(`users/${prefsUid}/prefs/calendar`)
      : null;
    await writeDb('features/dynamicCalendarPrinter/enabled', false);
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    await page.getByRole('switch', { name: 'Birthdays' }).click();
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await expect(page.locator('.calendar-printer-summary')).toContainText(
      'Including anniversaries.',
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('.calendar-printer-container')).toHaveCount(0);

    await page.getByRole('switch', { name: 'Anniversaries' }).click();
    await page.getByRole('button', { name: 'Print', exact: true }).click();
    await expect(page.locator('.calendar-printer-summary')).toContainText(
      'No event types selected.',
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('.calendar-printer-container')).toHaveCount(0);
  });

  test('birthday, anniversary, and notLiving toggles each change rendered events', async ({ page }) => {
    prefsUid = await adminUid();
    savedCalendarPrefs = prefsUid
      ? await readDb(`users/${prefsUid}/prefs/calendar`)
      : null;
    await login(page, 'admin');

    await page.goto('/calendar?year=2026&month=3');
    const alice = page.locator('.event-birth', { hasText: 'Alice Anderson' });
    await expect(alice.first()).toBeVisible();
    await page.getByRole('switch', { name: 'Birthdays' }).click();
    await expect(alice).toHaveCount(0);
    await page.getByRole('switch', { name: 'Birthdays' }).click();
    await expect(alice.first()).toBeVisible();

    await page.goto('/calendar?year=2026&month=11');
    const anniversary = page.locator('.event-anniv', { hasText: 'Dave Davis' });
    await expect(anniversary.first()).toBeVisible();
    await page.getByRole('switch', { name: 'Anniversaries' }).click();
    await expect(anniversary).toHaveCount(0);
    await page.getByRole('switch', { name: 'Anniversaries' }).click();
    await expect(anniversary.first()).toBeVisible();

    await page.goto('/calendar?year=2026&month=1');
    const edith = page.locator('.event-birth', { hasText: 'Edith Evans' });
    const notLiving = page.getByRole('switch', { name: 'Show deceased' });
    if ((await notLiving.getAttribute('aria-checked')) === 'true') await notLiving.click();
    await expect(edith).toHaveCount(0);
    await notLiving.click();
    await expect(edith.first()).toBeVisible();
    await notLiving.click();
    await expect(edith).toHaveCount(0);
  });

  test('warm route with an empty dataset shows the hint, not a stale skeleton', async ({ page }) => {
    prefsUid = await adminUid();
    savedCalendarPrefs = prefsUid
      ? await readDb(`users/${prefsUid}/prefs/calendar`)
      : null;
    const people = await readDb('people');
    try {
      await login(page, 'admin');
      await page.goto('/calendar?year=2026&month=3');
      await expect(page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()).toBeVisible();

      // Holidays are events too; turn them off so an empty people list is truly empty.
      await page.getByRole('switch', { name: 'Holidays' }).click();
      await writeDb('people', null);

      await expect(page.getByText("We couldn't find any events.")).toBeVisible();
      await expect(page.locator('.calendar-skeleton')).toHaveCount(0);
      await expect(page.locator('app-calendar-view')).toBeVisible();
    } finally {
      await writeDb('people', people);
    }
  });

  test('mobile month grid shows seven aligned fluid columns without horizontal scroll', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.goto('/calendar');
      await expect(page.locator('.cal-days')).toBeVisible();

      const headers = page.locator('.cal-header .cal-cell');
      await expect(headers).toHaveCount(7);
      const cells = page.locator('.cal-days .cal-cell-row').first().locator('.cal-day-cell');
      await expect(cells).toHaveCount(7);

      const headerLefts = await headers.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().left));
      const cellLefts = await cells.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().left));
      for (let i = 0; i < 7; i++) {
        expect(Math.abs(headerLefts[i] - cellLefts[i])).toBeLessThanOrEqual(1);
      }

      const saturday = headers.last();
      await expect(saturday).toBeVisible();
      const satBox = await saturday.boundingBox();
      expect(satBox).not.toBeNull();
      expect(satBox!.x + satBox!.width).toBeLessThanOrEqual(390);
      await expectNoHorizontalOverflow(page.locator('.calendar-scroll-container'));

      // Weekday names shorten to one letter at phone width.
      await expect(page.locator('.cal-header-short').first()).toBeVisible();
      await expect(page.locator('.cal-header-full').first()).toBeHidden();

      // The short glyph is aria-hidden, so every columnheader keeps the full
      // weekday as its accessible name.
      await expect(headers.first()).toHaveAccessibleName('Sunday');
      await expect(headers.last()).toHaveAccessibleName('Saturday');
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('mobile grid hides the desktop chip layer and keeps dots and 64px cells', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.goto('/calendar?year=2026&month=3');
      await expect(page.locator('.cal-events-desktop').first()).toBeHidden();
      await expect(page.locator('.day-dot').first()).toBeVisible();

      // Every day cell keeps UI-018's 64px minimum height.
      const cellBox = await page.locator('.cal-days .cal-day-cell').first().boundingBox();
      expect(cellBox!.height).toBeGreaterThanOrEqual(64);
      await expectNoHorizontalOverflow(page.locator('.calendar-scroll-container'));
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('very narrow phone fits seven fluid columns without panning', async ({ page }) => {
    // Supersedes the 44px-column scroll contract: a panned grid hid the
    // Saturday column with no affordance, which is a worse defect than 39px
    // cells. Cells keep the 64px height floor, so the touch box stays large.
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 700 });
    try {
      await page.goto('/calendar?year=2026&month=3');
      const headers = page.locator('.cal-header .cal-cell');
      await expect(headers).toHaveCount(7);
      const widths = await headers.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().width));
      for (const width of widths) expect(width).toBeGreaterThanOrEqual(24);

      // The grid shrinks to the box instead of panning sideways.
      const overflow = await page.locator('.calendar-scroll-container').evaluate(
        (el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      const last = await headers.last().boundingBox();
      const box = await page.locator('.calendar-scroll-container').boundingBox();
      expect(last && box).toBeTruthy();
      expect(last!.x + last!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('holidays show on the calendar and the filter persists across reloads', async ({ page }) => {
    prefsUid = await adminUid();
    savedCalendarPrefs = prefsUid
      ? await readDb(`users/${prefsUid}/prefs/calendar`)
      : null;

    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=12');

    const christmas = page.locator('.event-holiday', { hasText: 'Christmas Day' });
    await expect(christmas.first()).toBeVisible();
    await expect(page.getByTestId('calendar-toggle-holidays')).toBeVisible();

    const holidayCheckbox = page.getByRole('switch', { name: 'Holidays' });
    await holidayCheckbox.click();
    await expect(christmas).toHaveCount(0);
    await expect.poll(async () => {
      if (!prefsUid) return true;
      const prefs = await readDb<{ showHolidays?: boolean }>(`users/${prefsUid}/prefs/calendar`);
      return prefs?.showHolidays;
    }).toBe(false);

    await page.reload();
    await expect(page.locator('.calendar-month-label')).toHaveText('December');
    await expect(page.getByRole('switch', { name: 'Holidays' })).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('.event-holiday', { hasText: 'Christmas Day' })).toHaveCount(0);

    await page.getByRole('switch', { name: 'Holidays' }).click();
    await expect(page.locator('.event-holiday', { hasText: 'Christmas Day' }).first()).toBeVisible();
  });

  test('holidays sort before people events on the same day', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=7');

    const july4 = page.locator('.cal-day-control[aria-label^="July 4,"]');
    const firstChip = july4.locator('.cal-events-desktop .calendar-cell-container').first();
    await expect(firstChip).toHaveClass(/event-holiday/);
    await expect(firstChip).toContainText('Independence Day');

    await july4.locator('.cal-day-number').click();
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    const timelineJuly4 = timeline.locator('.calendar-timeline-full .week-agenda-item').filter({
      has: page.locator('.week-agenda-date[aria-label*="July 4,"]'),
    }).first();
    await expect(timelineJuly4.locator('.week-agenda-events .calendar-cell-container').first())
      .toHaveClass(/event-holiday/);
  });

  test('clicking an event opens the person modal', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    const birthEvent = page.locator('.event-birth', { hasText: 'Alice Anderson' }).first();
    await birthEvent.locator('.event-title-link').click();
    await expect(page.locator('app-person-detail-modal h2')).toContainText('Alice Anderson');
  });

  test('overflow and person controls are keyboard operable', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=7');

    const more = page.getByRole('button', { name: /\+\d+ more/ }).first();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await more.press('Space');
    await expect(page.getByRole('button', { name: 'Show less' }).first()).toHaveAttribute('aria-expanded', 'true');

    await page.goto('/calendar?year=2026&month=3');
    const person = page.getByRole('button', { name: 'Alice Anderson' }).first();
    await person.press('Space');
    await expect(page.locator('app-person-detail-modal h2')).toContainText('Alice Anderson');
  });

  test('desktop view toggle swaps the month grid for Upcoming and the Timeline', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    const toggle = page.locator('.calendar-view-toggle');
    await expect(toggle).toBeVisible();

    await toggle.locator('mat-button-toggle', { hasText: 'Timeline' }).click();
    await expect(page.locator('.calendar-month-view-container')).toBeHidden();
    // The row stays rendered so the toggle can switch back; only the month nav hides.
    await expect(page.locator('.calendar-nav-row')).toBeVisible();
    await expect(page.locator('.calendar-nav-inner')).toBeHidden();
    await expect(toggle).toBeVisible();

    const timeline = page.locator('.calendar-timeline-view');
    await expect(timeline).toBeVisible();
    await expect(timeline.locator('app-week-agenda')).toHaveCount(2);

    const upcoming = timeline.locator('.calendar-timeline-upcoming');
    await expect(upcoming.getByRole('heading', { name: 'Upcoming' })).toBeVisible();
    const full = timeline.locator('.calendar-timeline-full');
    await expect(full.getByRole('heading', { name: 'Timeline' })).toBeVisible();

    const upcomingBox = (await upcoming.boundingBox())!;
    const fullBox = (await full.boundingBox())!;
    expect(upcomingBox.y + upcomingBox.height).toBeLessThanOrEqual(fullBox.y);
    expect(Math.abs(upcomingBox.width - fullBox.width)).toBeLessThanOrEqual(1);

    await toggle.locator('mat-button-toggle', { hasText: 'Month' }).click();
    await expect(page.locator('.calendar-month-view-container')).toBeVisible();
    await expect(page.locator('.calendar-nav-row')).toBeVisible();
    await expect(page.locator('.calendar-timeline-view')).toHaveCount(0);
  });

  test('desktop Upcoming caps at three event days above a Timeline with empty days and infinite scroll', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    const upcoming = timeline.locator('.calendar-timeline-upcoming');
    await expect(upcoming.getByRole('heading', { name: 'Upcoming' })).toBeVisible();

    const upcomingItems = upcoming.locator('.week-agenda-item');
    const upcomingCount = await upcomingItems.count();
    expect(upcomingCount).toBeGreaterThanOrEqual(1);
    expect(upcomingCount).toBeLessThanOrEqual(3);
    await expect(upcoming.locator('.week-agenda-empty')).toHaveCount(0);
    await expect(upcoming.locator('.week-agenda-full-btn')).toHaveCount(0);

    const full = timeline.locator('.calendar-timeline-full');
    await expect(full.getByRole('heading', { name: 'Timeline' })).toBeVisible();
    const fullItems = full.locator('.week-agenda-item');
    const initialCount = await fullItems.count();
    expect(initialCount).toBeGreaterThanOrEqual(21);
    await expect(full.locator('.week-agenda-empty').first()).toBeVisible();

    const scroller = full.locator('.week-agenda-scroll');
    await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect.poll(async () => fullItems.count()).toBeGreaterThan(initialCount);
  });

  test('mobile hides the view toggle and inline Expand still opens the agenda', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.goto('/calendar?year=2026&month=3');
      await expect(page.locator('.calendar-view-toggle')).toBeHidden();

      const expand = page.locator('.calendar-timeline-preview .week-agenda-full-btn');
      await expect(expand).toBeVisible();
      await expand.click();

      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: 'Timeline' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Close agenda' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('mobile timeline preview shows the next three days that have events', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      await page.goto('/calendar');
      const preview = page.locator('.calendar-timeline-preview');
      await expect(preview).toBeVisible();

      const items = preview.locator('.week-agenda-item');
      await expect(items.first()).toBeVisible();
      const count = await items.count();
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(3);
      await expect(preview.locator('.week-agenda-empty')).toHaveCount(0);
      for (let i = 0; i < count; i++) {
        await expect(items.nth(i).locator('.week-agenda-events .calendar-cell-container').first())
          .toBeVisible();
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('picking a day in the timeline selects it in the month grid', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    const row = timeline.locator('.calendar-timeline-full').getByRole('button', { name: /March 5,/ }).first();
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await expect(row).toHaveAttribute('aria-pressed', 'true');

    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Month' }).click();
    await expect(page.locator('.cal-day-control[aria-label^="March 5,"]')).toHaveAttribute('aria-selected', 'true');
  });

  test('timeline keeps the ampersand right after the first name', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=11');
    // The timeline anchors to today when today is in view, so pick the seeded
    // Nov 14 anniversary day first or it falls outside the window.
    // Click the day number so the event chip does not swallow the click.
    await page.locator('.cal-day-control[aria-label^="November 14,"] .cal-day-number').click();
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    const couple = timeline.locator('.calendar-timeline-full .is-anniversary').first();
    await couple.scrollIntoViewIfNeeded();
    await expect(couple.locator('.event-ampersand-inline')).toBeVisible();

    const nameBox = (await couple.locator('.event-title-link').boundingBox())!;
    const ampBox = (await couple.locator('.event-ampersand-inline').boundingBox())!;
    // Same row, and the ampersand trails the name rather than the far edge.
    expect(Math.abs((ampBox.y + ampBox.height / 2) - (nameBox.y + nameBox.height / 2))).toBeLessThan(6);
    expect(ampBox.x - (nameBox.x + nameBox.width)).toBeLessThan(12);
  });

  test('wrapped calendar chip locks the year badge to the first title line', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');

    const chip = page.locator('.event-birth', { hasText: 'Bartholomew' }).first()
      .locator('.calendar-cell-event-container');
    await expect(chip).toBeVisible();
    await expect(chip).toHaveCSS('align-items', 'baseline');

    const geometry = await chip.evaluate((el) => {
      const badge = el.querySelector<HTMLElement>('.calendar-years-since-container');
      const title = el.querySelector<HTMLElement>('.event-title-link');
      if (!badge || !title || !title.firstChild) return null;
      const range = document.createRange();
      range.selectNodeContents(title.firstChild);
      const lines = Array.from(range.getClientRects());
      const firstLine = lines[0];
      const chipRect = el.getBoundingClientRect();
      const badgeRect = badge.getBoundingClientRect();
      return {
        lineCount: lines.length,
        chipHeight: chipRect.height,
        badgeHeight: badgeRect.height,
        badgeCenter: badgeRect.top + badgeRect.height / 2,
        firstLineCenter: firstLine.top + firstLine.height / 2,
      };
    });
    expect(geometry).not.toBeNull();
    // The seeded long surname wraps the title, so the badge sits on line one
    // rather than centering against the taller chip.
    expect(geometry!.lineCount).toBeGreaterThan(1);
    expect(geometry!.chipHeight).toBeGreaterThan(geometry!.badgeHeight);
    expect(Math.abs(geometry!.badgeCenter - geometry!.firstLineCenter)).toBeLessThanOrEqual(3);

    // A single-line chip uses the same baseline alignment.
    const singleLine = page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()
      .locator('.calendar-cell-event-container');
    await expect(singleLine).toHaveCSS('align-items', 'baseline');
  });

  test('desktop timeline packs event tiles into a wrapping row of auto-width tiles', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=7');
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    await expect(timeline).toBeVisible();

    // July 4 carries the holiday plus ten seeded birthdays, so its event row
    // holds several tiles at once.
    const july4 = timeline.locator('.calendar-timeline-full .week-agenda-item').filter({
      has: page.locator('.week-agenda-date[aria-label*="July 4,"]'),
    }).first();
    await expect(july4).toBeVisible();
    const eventsRow = july4.locator('.week-agenda-events');
    const tiles = eventsRow.locator('.calendar-cell-event-container');
    await expect(tiles.first()).toBeVisible();

    const containerWidth = await eventsRow.evaluate((el) => el.getBoundingClientRect().width);
    const boxes = await tiles.evaluateAll((els) => els.map((el) => {
      const rect = el.getBoundingClientRect();
      return { top: Math.round(rect.top), width: rect.width };
    }));
    expect(boxes.length).toBeGreaterThanOrEqual(2);

    // Two or more tiles share the same top offset, i.e. the same row.
    const countsByTop = new Map<number, number>();
    for (const box of boxes) countsByTop.set(box.top, (countsByTop.get(box.top) ?? 0) + 1);
    expect(Math.max(...countsByTop.values())).toBeGreaterThanOrEqual(2);

    // No tile stretches the full row width.
    for (const box of boxes) {
      expect(box.width, `tile widths ${boxes.map((b) => b.width).join(',')}`).toBeLessThan(containerWidth);
    }
  });

  test('desktop timeline chips fill their row height with a centered title', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    // March 10 carries only Alice Anderson's birthday, so its single chip sets
    // the row height and any vertical chip margin would open a visible gap.
    await page.locator('.cal-day-control[aria-label^="March 10,"] .cal-day-number').click();
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    const row = timeline.locator('.calendar-timeline-full .week-agenda-item').filter({
      has: page.locator('.week-agenda-date[aria-label*="March 10,"]'),
    }).first();
    await row.scrollIntoViewIfNeeded();
    const eventsRow = row.locator('.week-agenda-events');
    const chip = eventsRow.locator('.calendar-cell-event-container').first();
    await expect(chip).toBeVisible();

    const geometry = await row.evaluate((el) => {
      const events = el.querySelector<HTMLElement>('.week-agenda-events')!;
      const chip = events.querySelector<HTMLElement>('.calendar-cell-event-container')!;
      const title = chip.querySelector<HTMLElement>('.event-title-link, .event-title-holiday')!;
      const styles = getComputedStyle(el);
      const rowContentHeight = el.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
      const chipRect = chip.getBoundingClientRect();
      const titleRect = title.getBoundingClientRect();
      return {
        rowContentHeight,
        chipHeight: chipRect.height,
        chipCenter: chipRect.top + chipRect.height / 2,
        titleCenter: titleRect.top + titleRect.height / 2,
      };
    });
    // The chip fills the row's content box with no vertical margin, and its
    // title is centered.
    expect(Math.abs(geometry.rowContentHeight - geometry.chipHeight)).toBeLessThanOrEqual(1);
    expect(Math.abs(geometry.chipCenter - geometry.titleCenter)).toBeLessThanOrEqual(2);
  });

  test('desktop timeline locks the age badge to the first name line on wrapped anniversaries', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    // March 15 carries Alexandria Montgomery & Bartholomew
    // Wolfeschlegelsteinhausenbergerdorff, whose long names wrap the chip.
    await page.locator('.cal-day-control[aria-label^="March 15,"] .cal-day-number').click();
    await page.locator('.calendar-view-toggle mat-button-toggle', { hasText: 'Timeline' }).click();

    const timeline = page.locator('.calendar-timeline-view');
    const chip = timeline.locator('.calendar-timeline-full .event-anniv', { hasText: 'Alexandria Montgomery' }).first()
      .locator('.calendar-cell-event-container');
    await chip.scrollIntoViewIfNeeded();
    await expect(chip).toBeVisible();
    await expect(chip).toHaveCSS('align-items', 'baseline');

    const geometry = await chip.evaluate((el) => {
      const badge = el.querySelector<HTMLElement>('.calendar-years-since-container')!;
      const firstName = el.querySelector<HTMLElement>('.event-title-link')!;
      const title = el.querySelector<HTMLElement>('.calendar-event-title-container')!;
      const badgeRect = badge.getBoundingClientRect();
      const nameRect = firstName.getBoundingClientRect();
      const titleRect = title.getBoundingClientRect();
      return {
        badgeCenter: badgeRect.top + badgeRect.height / 2,
        nameCenter: nameRect.top + nameRect.height / 2,
        titleHeight: titleRect.height,
        oneLine: parseFloat(getComputedStyle(firstName).lineHeight),
      };
    });
    // The badge tracks the first name line, not the center of the 3-line stack.
    expect(Math.abs(geometry.badgeCenter - geometry.nameCenter)).toBeLessThanOrEqual(4);
    // The long seeded names wrap, so the title stack exceeds one name line.
    expect(geometry.titleHeight).toBeGreaterThan(geometry.oneLine);
  });
});

test.describe('control standard geometry', () => {
  test('Print button is the filled pill variant: 44px tall, radius 999, brand fill', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/calendar');
    const print = page.locator('.calendar-print-button');
    await expect(print).toBeVisible();
    const style = await print.evaluate((el) => {
      const s = getComputedStyle(el);
      return { height: s.height, radius: s.borderRadius, bg: s.backgroundColor, border: s.borderTopWidth };
    });
    expect(style.height).toBe('44px');
    expect(style.radius).toBe('999px');
    expect(style.bg).toBe('rgb(39, 116, 74)');
    expect(style.border).toBe('0px');
  });
});

test.describe('mobile convergence', () => {
  test('deceased and holidays toggles share a row at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await login(page, 'user');
    await page.goto('/calendar?year=2026&month=11');
    await page.locator('.calendar-filters-toggle').click();
    const deceased = page.locator('mat-slide-toggle.calendar-checkbox', { hasText: 'Deceased' });
    const holidays = page.locator('mat-slide-toggle.calendar-checkbox', { hasText: 'Holidays' });
    await expect(deceased).toBeVisible();
    await expect(holidays).toBeVisible();
    const [deceasedBox, holidaysBox] = await Promise.all([
      deceased.boundingBox(),
      holidays.boundingBox(),
    ]);
    expect(deceasedBox).not.toBeNull();
    expect(holidaysBox).not.toBeNull();
    const deceasedCenter = deceasedBox!.y + deceasedBox!.height / 2;
    const holidaysCenter = holidaysBox!.y + holidaysBox!.height / 2;
    expect(Math.abs(deceasedCenter - holidaysCenter)).toBeLessThanOrEqual(4);
  });
});
