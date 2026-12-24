import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';
import { expectNoHorizontalOverflow } from '../helpers/overflow';
import { expectMinTouchTarget } from '../helpers/touch';

test.describe('people', () => {
  test('top bars do not overflow horizontally at 900px and 768px', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    try {
      for (const width of [900, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/people');
        await expectNoHorizontalOverflow(page.locator('app-page-toolbar .page-toolbar'));
        await expectNoHorizontalOverflow(page.locator('mat-toolbar'));
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('filter bar placeholders share one font size', async ({ page }) => {
    await login(page, 'admin');
    const original = page.viewportSize()!;
    try {
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/people');
        await page.locator('.family-filter-form-field').waitFor();
        const sizes = await page.evaluate(() => {
          const input = document.querySelector('.filter-people-form-field input') as HTMLInputElement;
          const selectPlaceholder = document.querySelector('.family-filter-form-field .mat-mdc-select-placeholder') as HTMLElement;
          const inputLabel = document.querySelector('.filter-people-form-field .mat-mdc-floating-label') as HTMLElement;
          const selectLabel = document.querySelector('.family-filter-form-field .mat-mdc-floating-label') as HTMLElement;
          return [
            getComputedStyle(input, '::placeholder').fontSize,
            getComputedStyle(selectPlaceholder).fontSize,
            getComputedStyle(inputLabel).fontSize,
            getComputedStyle(selectLabel).fontSize,
          ];
        });
        expect(new Set(sizes).size).toBe(1);
        await expectNoHorizontalOverflow(page.locator('app-page-toolbar .page-toolbar'));
        const clipped = await page.evaluate(() => {
          const fields = Array.from(document.querySelectorAll('.page-toolbar-content .mat-mdc-form-field'));
          return fields.some(field => field.scrollWidth > field.clientWidth);
        });
        expect(clipped).toBe(false);
      }
    } finally {
      await page.setViewportSize(original);
    }
  });

  test('list renders the seeded people grouped by family', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await expect(page.getByText('Alice Anderson').first()).toBeVisible();
    await expect(page.getByText('Ben Brown').first()).toBeVisible();
    await expect(page.getByText('Carol Clark').first()).toBeVisible();
    await expect(page.getByText('Dave Davis').first()).toBeVisible();
    await expect(page.getByText('Edith Evans').first()).toBeVisible();
    await expect(page.getByText('Frank Foster').first()).toBeVisible();
    // Rows added for the print and unknown-year cases must render too.
    await expect(page.getByText('Greta Gonzalez').first()).toBeVisible();
    await expect(page.getByText('Grace Grant').first()).toBeVisible();
    await expect(page.getByText('Henry Grant').first()).toBeVisible();
    await expect(page.getByText('Alexandria Montgomery').first()).toBeVisible();
    await expect(page.getByText('Maximiliana Wolfeschlegelsteinhausenbergerdorff').first()).toBeVisible();
    await expect(page.getByText('Dense1 Dawson').first()).toBeVisible();
    await expect(page.getByText(/Alder's Family/)).toBeVisible();
    await expect(page.getByText(/Cedar's Family/)).toBeVisible();
  });

  test('first-generation names align with the family heading and sit left of the tree roots', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    const group = page.locator('.family-group').first();
    const heading = group.locator('.family-link');
    const firstGenName = group.locator('.first-generation-row .first-gen-person').first();
    const rootName = group.locator('.tree-rows .person-name').first();
    await expect(heading).toBeVisible();
    await expect(firstGenName).toBeVisible();
    await expect(rootName).toBeVisible();
    const [headingBox, firstGenBox, rootBox] = await Promise.all([
      heading.boundingBox(),
      firstGenName.boundingBox(),
      rootName.boundingBox(),
    ]);
    expect(headingBox && firstGenBox && rootBox).toBeTruthy();
    // The first generation is flush with the heading.
    expect(Math.abs(firstGenBox!.x - headingBox!.x)).toBeLessThanOrEqual(1);
    // Its children start one indent step to the right.
    expect(rootBox!.x - firstGenBox!.x).toBeGreaterThanOrEqual(12);
  });

  test('search narrows the list', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByLabel('Search').fill('Alice');
    await expect(page.getByText('Alice Anderson').first()).toBeVisible();
    await expect(page.getByText('Ben Brown')).toHaveCount(0);
    await page.getByLabel('Search').fill('zzznope');
    await expect(
      page.getByText('We couldn\'t find any people matching "zzznope".'),
    ).toBeVisible();
  });

  test('family filter still filters the list', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.locator('.family-filter-form-field mat-select').click({ force: true });
    await page.getByRole('option', { name: 'Alder' }).click();
    await expect(page.getByText('Alice Anderson').first()).toBeVisible();
    await expect(page.getByText('Ben Brown')).toHaveCount(0);
  });

  test('?family= applies the family filter', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people?family=Alder');
    await expect(page.getByText('Alice Anderson').first()).toBeVisible();
    await expect(page.getByText('Ben Brown')).toHaveCount(0);
  });

  test('?clan= alias applies the filter and rewrites the URL to family', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people?clan=Alder');
    await expect(page.getByText('Alice Anderson').first()).toBeVisible();
    await expect(page.getByText('Ben Brown')).toHaveCount(0);
    await page.waitForFunction(() => {
      const params = new URLSearchParams(location.search);
      return params.get('family') === 'Alder' && !params.has('clan');
    });
  });

  test('person detail modal opens and shows name and family', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByText('Alice Anderson').first().click();
    await expect(page.locator('app-person-detail-modal h2')).toContainText('Alice Anderson');
    await expect(page.locator('app-person-detail-modal')).toContainText('Alder');
  });

  test('first-generation rows are keyboard-operable buttons that open the detail modal', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');

    const spans = page.locator('.first-gen-person');
    await expect(spans.first()).toBeVisible();
    const count = await spans.count();
    for (let i = 0; i < count; i += 1) {
      await expect(spans.nth(i)).toHaveAttribute('role', 'button');
      await expect(spans.nth(i)).toHaveAttribute('tabindex', '0');
    }

    // Focus directly: WebKit's Tab traversal skips non-text controls by default.
    const first = spans.first();
    const name = ((await first.textContent()) ?? '').trim();
    await first.focus();
    await expect(first).toBeFocused();
    await page.keyboard.press('Enter');
    const modal = page.locator('app-person-detail-modal');
    await expect(modal.locator('h2')).toContainText(name);
    await modal.locator('.close-button').click();
    await expect(modal).toHaveCount(0);
  });

  test('person modal close glyph is centred in its icon button', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByText('Alice Anderson').first().click();
    const button = page.locator('app-person-detail-modal .close-button');
    await expect(button).toBeVisible();

    const offset = await button.evaluate((btn) => {
      const icon = btn.querySelector('.mat-icon')!.getBoundingClientRect();
      const box = btn.getBoundingClientRect();
      return {
        x: icon.x + icon.width / 2 - (box.x + box.width / 2),
        y: icon.y + icon.height / 2 - (box.y + box.height / 2),
      };
    });
    expect(Math.abs(offset.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(offset.y)).toBeLessThanOrEqual(1);
  });

  test('hovering a tree row underlines the name without a background fill', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    const row = page.locator('.tree-row', { hasText: 'Edith Evans' });
    const name = row.locator('.person-name');
    const before = await row.evaluate(el => getComputedStyle(el).backgroundColor);

    await name.hover();

    await expect(name).toHaveCSS('text-decoration-line', 'underline');
    const after = await row.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(after).toBe(before);
  });

  test('deceased person modal hides Contact and shows the Died row', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByText('Edith Evans').first().click();
    const modal = page.locator('app-person-detail-modal');
    await expect(modal.locator('h2')).toContainText('Edith Evans');
    await expect(modal.getByText('Contact', { exact: true })).toHaveCount(0);
    await expect(modal.getByText('Died', { exact: true })).toBeVisible();
    await expect(modal).toContainText('June 15, 2015');
  });

  test('birthday link opens the calendar on the next birthday', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByText('Alice Anderson').first().click();
    const modal = page.locator('app-person-detail-modal');
    await expect(modal.locator('h2')).toContainText('Alice Anderson');

    await modal.locator('.detail-row', { hasText: 'Birthday' }).locator('.value.link').click();
    await page.waitForURL(/\/calendar/);

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const thisYear = now.getFullYear();
    const thisYearBirthday = new Date(thisYear, 2, 10);
    const expectedYear = thisYearBirthday.getTime() < now.getTime() ? thisYear + 1 : thisYear;

    const url = new URL(page.url());
    expect(url.searchParams.get('month')).toBe('3');
    expect(url.searchParams.get('year')).toBe(String(expectedYear));
    await expect(page.locator('.calendar-month-label')).toHaveText('March');
    await expect(page.locator('.calendar-year-label')).toHaveText(String(expectedYear));
  });

  test('anniversary link opens the calendar on the next anniversary', async ({ page }) => {
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByText('Carol Clark').first().click();
    const modal = page.locator('app-person-detail-modal');
    await expect(modal.locator('h2')).toContainText('Carol Clark');

    await modal.locator('.detail-row', { hasText: 'Anniversary' }).locator('.value.link').click();
    await page.waitForURL(/\/calendar/);

    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const thisYear = now.getFullYear();
    const thisYearAnniversary = new Date(thisYear, 10, 14);
    const expectedYear = thisYearAnniversary.getTime() < now.getTime() ? thisYear + 1 : thisYear;

    const url = new URL(page.url());
    expect(url.searchParams.get('month')).toBe('11');
    expect(url.searchParams.get('year')).toBe(String(expectedYear));
    await expect(page.locator('.calendar-month-label')).toHaveText('November');
    await expect(page.locator('.calendar-year-label')).toHaveText(String(expectedYear));
  });

  test('birthday date link and age pill share a line at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'admin');
    await page.goto('/people');
    await page.getByText('Alice Anderson').first().click();

    const row = page.locator('app-person-detail-modal .detail-row', { hasText: 'Birthday' });
    const link = row.locator('.value.link');
    const age = row.locator('.age');
    await expect(link).toBeVisible();
    await expect(age).toBeVisible();

    const [linkBox, ageBox] = await Promise.all([link.boundingBox(), age.boundingBox()]);
    const linkCenterY = linkBox!.y + linkBox!.height / 2;
    const ageCenterY = ageBox!.y + ageBox!.height / 2;
    expect(Math.abs(linkCenterY - ageCenterY)).toBeLessThanOrEqual(4);
  });
});

test.describe('mobile touch targets', () => {
  test('clickable person names clear the 24px target at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/people');
    await expect(page.locator('.people-container')).toBeVisible();
    await expectMinTouchTarget(page, '.person-name.clickable');
  });
});

test.describe('mobile convergence', () => {
  test('people list separates members and keeps names on the ink scale at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, 'user');
    await page.goto('/people');
    await expect(page.locator('.people-container')).toBeVisible();
    const separators = page.locator('.person-separator[aria-hidden="true"]');
    await expect(separators.first()).toBeVisible();
    expect(await separators.count()).toBeGreaterThanOrEqual(1);
    // /people renders first-generation names as .first-gen-person.
    const clickable = page.locator('.first-gen-person:not(.deceased)').first();
    await expect(clickable).toBeVisible();
    await expectMinTouchTarget(page, '.first-gen-person');
    const clickableColor = await clickable.evaluate((el) => getComputedStyle(el).color);
    const probeColor = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-ink)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(clickableColor).toBe(probeColor);
    // Names must not read as the green link color.
    const linkColor = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-link)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    expect(clickableColor).not.toBe(linkColor);
  });
});
