import { test, expect } from '../helpers/fixture';
import { login, logout } from '../helpers/auth';
import { readDb, writeDb, deleteDb } from '../helpers/admin-db';

type Rgb = { r: number; g: number; b: number };

const parseRgb = (value: string): Rgb => {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return { r: 0, g: 0, b: 0 };
  const [r, g, b] = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
  return { r, g, b };
};

const channel = (value: number) => {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
};

const luminance = ({ r, g, b }: Rgb) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

const contrast = (fg: string, bg: string) => {
  const a = luminance(parseRgb(fg));
  const b = luminance(parseRgb(bg));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

/** Text color plus the first opaque background up the ancestor chain. */
async function surfaceColors(locator: import('@playwright/test').Locator) {
  return locator.evaluate((el) => {
    const opaque = (value: string) => {
      const match = value.match(/rgba?\(([^)]+)\)/);
      if (!match) return false;
      const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
      return (parts[3] ?? 1) > 0;
    };
    const text = getComputedStyle(el).color;
    let node: Element | null = el;
    while (node && !opaque(getComputedStyle(node).backgroundColor)) {
      node = node.parentElement;
    }
    const background = node ? getComputedStyle(node).backgroundColor : 'rgb(255, 255, 255)';
    return { text, background };
  });
}

async function expectReadable(locator: import('@playwright/test').Locator) {
  await expect(locator).toBeVisible();
  const { text, background } = await surfaceColors(locator);
  expect(contrast(text, background), `${text} on ${background}`).toBeGreaterThanOrEqual(4.5);
}

/**
 * Dark mode: the toolbar toggle is session-only; the Account page persists
 * the per-user preference at users/{uid}/prefs/theme.
 * Light is the floor for every unknown state; guests never render dark.
 */

const USER_EMAIL = 'user@e2e.local';
const OTHER_EMAIL = 'other@e2e.local';
let uid: string | null = null;
let otherUid: string | null = null;
let adminUid: string | null = null;
let otherRoles: unknown = { user: true };

test.beforeAll(async () => {
  const users = (await readDb<Record<string, { email?: string; roles?: unknown }>>('users')) ?? {};
  uid = Object.keys(users).find((id) => users[id]?.email === USER_EMAIL) ?? null;
  otherUid = Object.keys(users).find((id) => users[id]?.email === OTHER_EMAIL) ?? null;
  adminUid = Object.keys(users).find((id) => users[id]?.email === 'admin@e2e.local') ?? null;
  otherRoles = users[otherUid ?? '']?.roles ?? { user: true };
  expect(uid, 'seeded user@e2e.local must resolve to a uid').toBeTruthy();
  expect(otherUid, 'seeded other@e2e.local must resolve to a uid').toBeTruthy();
  expect(adminUid, 'seeded admin@e2e.local must resolve to a uid').toBeTruthy();
});

test.afterEach(async () => {
  // Restore the seeded no-prefs state even when an assertion failed.
  await deleteDb(`users/${uid}/prefs`);
});

const body = (page: import('@playwright/test').Page) =>
  // The app template nests a <body class="app-container"> inside app-root;
  // the real document body (carrying the token background) is the first.
  page.locator('body').first();

test('fresh user with no prefs defaults to light', async ({ page }) => {
  await login(page, 'user');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).not.toHaveClass(/theme-dark/);
  await expect(body(page)).toHaveCSS('background-color', 'rgb(243, 244, 246)');
});

test('toggle switches the document to dark', async ({ page }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(body(page)).not.toHaveCSS('background-color', 'rgb(243, 244, 246)');
});

test('theme control exposes a two-option sun/moon pill with switch semantics', async ({ page }) => {
  await login(page, 'user');
  const toggle = page.getByTestId('theme-toggle');
  const sun = page.getByTestId('theme-icon-sun');
  const moon = page.getByTestId('theme-icon-moon');
  await expect(toggle).toHaveAttribute('role', 'switch');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  // The accessible name stays constant: state is carried by aria-checked.
  await expect(toggle).toHaveAccessibleName('Dark mode');
  // Both options are always present; the active one carries the highlight.
  await expect(sun).toBeVisible();
  await expect(sun).toHaveText(/light_mode/);
  await expect(moon).toBeVisible();
  await expect(moon).toHaveText(/dark_mode/);
  await expect(sun).toHaveClass(/is-active/);
  await expect(moon).not.toHaveClass(/is-active/);
  // The active option's background must differ from the inactive one.
  const [sunBg, moonBg] = await Promise.all([
    sun.evaluate((el) => getComputedStyle(el).backgroundColor),
    moon.evaluate((el) => getComputedStyle(el).backgroundColor),
  ]);
  expect(sunBg).not.toBe(moonBg);

  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toHaveAccessibleName('Dark mode');
  await expect(sun).toBeVisible();
  await expect(moon).toBeVisible();
  await expect(moon).toHaveClass(/is-active/);
  await expect(sun).not.toHaveClass(/is-active/);
  const [sunDarkBg, moonDarkBg] = await Promise.all([
    sun.evaluate((el) => getComputedStyle(el).backgroundColor),
    moon.evaluate((el) => getComputedStyle(el).backgroundColor),
  ]);
  expect(moonDarkBg).not.toBe(sunDarkBg);

  await toggle.click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
});

test('theme toggle has no lit circle on hover', async ({ page }) => {
  await login(page, 'user');
  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await page.hover('[data-testid="theme-toggle"]');
  await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // The two-option pill itself stays visible on hover.
  await expect(page.getByTestId('theme-icon-sun')).toBeVisible();
  await expect(page.getByTestId('theme-icon-moon')).toBeVisible();
});

test('theme toggle sits immediately left of the desktop nav items', async ({ page }) => {
  await login(page, 'user');
  const logo = page.locator('.toolbar-logo');
  const toggle = page.getByTestId('theme-toggle');
  const people = page.getByRole('link', { name: 'People' });
  const account = page.getByRole('link', { name: 'Account' });
  const toolbar = page.locator('mat-toolbar');
  await expect(logo).toBeVisible();
  await expect(toggle).toBeVisible();
  await expect(people).toBeVisible();
  await expect(account).toBeVisible();
  const logoBox = await logo.boundingBox();
  const toggleBox = await toggle.boundingBox();
  const pillBox = await toggle.locator('app-theme-pill').boundingBox();
  const peopleBox = await people.boundingBox();
  const accountBox = await account.boundingBox();
  const toolbarBox = await toolbar.boundingBox();
  expect(logoBox && toggleBox && pillBox && peopleBox && accountBox && toolbarBox).toBeTruthy();
  // The pill must sit fully inside the button on both axes: no circular
  // button edge peeking past the wider pill.
  expect(toggleBox!.x).toBeLessThanOrEqual(pillBox!.x);
  expect(pillBox!.x + pillBox!.width).toBeLessThanOrEqual(toggleBox!.x + toggleBox!.width);
  expect(toggleBox!.y).toBeLessThanOrEqual(pillBox!.y);
  expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(toggleBox!.y + toggleBox!.height);
  // Logo stays within the 64px toolbar row (it had blown up when the left
  // cluster lost its definite height).
  expect(logoBox!.height).toBeLessThanOrEqual(64);
  const glyphBox = await page.locator('.toolbar-icon').boundingBox();
  expect(glyphBox).toBeTruthy();
  // Grown for desktop presence: ~85% of the 64px bar.
  expect(glyphBox!.height).toBeGreaterThan(51);
  expect(glyphBox!.height).toBeLessThan(58);
  expect(toolbarBox!.height).toBe(64);
  // Logo on the left, then the toggle immediately left of the nav items.
  expect(logoBox!.x + logoBox!.width).toBeLessThanOrEqual(toggleBox!.x);
  expect(toggleBox!.x + toggleBox!.width).toBeLessThanOrEqual(peopleBox!.x);
  expect(peopleBox!.x).toBeLessThanOrEqual(accountBox!.x);
  // The toggle is adjacent to the first nav item, not centered in the gap.
  const navGap = peopleBox!.x - (toggleBox!.x + toggleBox!.width);
  expect(navGap).toBeGreaterThanOrEqual(8);
  expect(navGap).toBeLessThanOrEqual(14);
  // It moved right of where the old centered position sat.
  const oldGapCenter = (logoBox!.x + logoBox!.width + peopleBox!.x) / 2;
  const toggleCenterX = toggleBox!.x + toggleBox!.width / 2;
  expect(toggleCenterX).toBeGreaterThan(oldGapCenter);
  // Toggle keeps its 44px target.
  expect(toggleBox!.height).toBe(44);
  // Toggle stays vertically centered in the toolbar.
  const toggleCenter = toggleBox!.y + toggleBox!.height / 2;
  const toolbarCenter = toolbarBox!.y + toolbarBox!.height / 2;
  expect(Math.abs(toggleCenter - toolbarCenter)).toBeLessThanOrEqual(2);
});

test('theme switch operates by keyboard', async ({ page }) => {
  await login(page, 'user');
  const toggle = page.getByTestId('theme-toggle');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Space');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
});

test('session toggle survives a reload in the same tab', async ({ page }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  // The toolbar override is session-scoped (sessionStorage): it survives a
  // reload in this tab but never touches the account preference.
  await page.getByTestId('theme-toggle').waitFor({ state: 'visible', timeout: 30000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('toggling off restores light and persists', async ({ page }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(body(page)).toHaveCSS('background-color', 'rgb(243, 244, 246)');
  await page.reload();
  await page.getByTestId('theme-toggle').waitFor({ state: 'visible', timeout: 30000 });
  // The visible toggle proves the user node resolved; aria-checked proves the
  // stored preference loaded before asserting "no attribute".
  await expect(page.getByTestId('theme-toggle')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
});

test('signed-out sign-in page shows a working theme toggle', async ({ page }) => {
  await page.goto('/signin');
  // Wait for auth to resolve: sign-out clears the session override, which
  // would race the toggles below if the form paints first.
  await expect(page.getByTestId('nav-links-skeleton')).toHaveCount(0);
  await expect(page.getByTestId('auth-email')).toBeVisible();
  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await toggle.click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
});

test('selected auth mode tab stays distinct in dark mode', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.getByTestId('nav-links-skeleton')).toHaveCount(0);
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const active = page.getByTestId('auth-mode-signin');
  const inactive = page.getByTestId('auth-mode-create');
  const track = page.locator('.auth-mode-switch');
  const [activeBg, inactiveBg, trackBg] = await Promise.all([
    active.evaluate((el) => getComputedStyle(el).backgroundColor),
    inactive.evaluate((el) => getComputedStyle(el).backgroundColor),
    track.evaluate((el) => getComputedStyle(el).backgroundColor),
  ]);

  // The selected pill must not collapse into the track or the unselected tab.
  expect(activeBg).not.toBe(trackBg);
  expect(activeBg).not.toBe(inactiveBg);
  const delta = (a: string, b: string) => {
    const ca = parseRgb(a);
    const cb = parseRgb(b);
    return Math.abs(ca.r - cb.r) + Math.abs(ca.g - cb.g) + Math.abs(ca.b - cb.b);
  };
  expect(delta(activeBg, trackBg)).toBeGreaterThan(12);
});

test('guest never renders dark', async ({ page }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // The Sign out button lives on the Account page ('/account').
  await page.getByRole('link', { name: 'Account' }).click();
  await logout(page);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  await expect(body(page)).toHaveCSS('background-color', 'rgb(243, 244, 246)');
});

test('toolbar toggle is session-only and leaves the account pref untouched', async ({ page }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // The account preference must remain unset (no RTDB write).
  await expect.poll(() => readDb(`users/${uid}/prefs/theme`), { timeout: 5000 }).toBeNull();
  // And the account card reflects no saved preference.
  await page.getByRole('link', { name: 'Account' }).click();
  const pref = page.getByTestId('account-always-dark');
  await expect(pref).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('.account-theme-label')).toHaveText('Always Light');
});

test('account "Always use dark mode" persists to RTDB and a fresh session', async ({ page }) => {
  await login(page, 'user');
  await page.getByRole('link', { name: 'Account' }).click();
  const pref = page.getByTestId('account-always-dark');
  await expect(pref).toHaveAttribute('aria-checked', 'false');
  const label = page.locator('.account-theme-label');
  await expect(label).toHaveText('Always Light');
  await pref.click();
  await expect(pref).toHaveAttribute('aria-checked', 'true');
  await expect(label).toHaveText('Always Dark');
  await expect
    .poll(() => readDb(`users/${uid}/prefs/theme`), { timeout: 10000 })
    .toBe('dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // The pref write emits a user update; it must not trigger the promoted-route
  // bounce and yank us off Account.
  await expect(page).toHaveURL('/account');
  // Simulate a new session: drop the per-tab override, then reload. The
  // account preference alone must restore dark mode.
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.getByTestId('theme-toggle').waitFor({ state: 'visible', timeout: 30000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('account theme toggle keeps you on the account page', async ({ page }) => {
  await login(page, 'user');
  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page).toHaveURL('/account');
  const pref = page.getByTestId('account-always-dark');
  // The shared pill is the same structure as the topbar's: two options, one active.
  await expect(pref.locator('app-theme-pill .theme-pill-opt')).toHaveCount(2);
  await expect(pref.locator('app-theme-pill .theme-pill-opt.is-active')).toHaveCount(1);
  await pref.click();
  await expect(pref).toHaveAttribute('aria-checked', 'true');
  // Regression: the profile write used to emit a user update that re-ran the
  // promoted-route bounce, sending the user to /calendar mid-toggle.
  await expect(page).toHaveURL('/account');
  await expect(pref).toBeVisible();
});

test('clicking anywhere on the account theme chip toggles it', async ({ page }) => {
  await login(page, 'user');
  await page.getByRole('link', { name: 'Account' }).click();
  const pref = page.getByTestId('account-always-dark');
  await expect(pref).toHaveAttribute('aria-checked', 'false');
  // Click the text label, not the icon pair: the whole chip is the control.
  await page.locator('.account-theme-label').click();
  await expect(pref).toHaveAttribute('aria-checked', 'true');
});

test('mobile: logo left, theme toggle and hamburger grouped at the right', async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 800 });
  await login(page, 'user');
  const logo = page.locator('.toolbar-logo');
  const toggle = page.getByTestId('theme-toggle');
  const burger = page.locator('.menu-icon-container');
  await expect(logo).toBeVisible();
  await expect(toggle).toBeVisible();
  await expect(burger).toBeVisible();
  const logoBox = await logo.boundingBox();
  const toggleBox = await toggle.boundingBox();
  const burgerBox = await burger.boundingBox();
  expect(logoBox && toggleBox && burgerBox).toBeTruthy();
  // Logo left, then the toggle and hamburger grouped at the right edge. The
  // centered slot read as the page's primary control on a phone.
  expect(logoBox!.x + logoBox!.width).toBeLessThanOrEqual(toggleBox!.x);
  expect(toggleBox!.x + toggleBox!.width).toBeLessThanOrEqual(burgerBox!.x);
  const adjacency = burgerBox!.x - (toggleBox!.x + toggleBox!.width);
  expect(adjacency).toBeGreaterThanOrEqual(10);
  expect(adjacency).toBeLessThanOrEqual(24);
  const toolbar = await page.locator('mat-toolbar').boundingBox();
  expect(toolbar).toBeTruthy();
  expect(toolbar!.x + toolbar!.width - (burgerBox!.x + burgerBox!.width)).toBeLessThanOrEqual(24);
  // The toggle sits in the right third of the bar, not the middle.
  const toggleCenterX = toggleBox!.x + toggleBox!.width / 2;
  expect(toggleCenterX).toBeGreaterThan(toolbar!.x + toolbar!.width * 0.6);

  const glyphBox = await page.locator('.toolbar-icon').boundingBox();
  expect(glyphBox).toBeTruthy();
  // Phone cap: ~75% of the 64px bar.
  expect(glyphBox!.height).toBeGreaterThan(45);
  expect(glyphBox!.height).toBeLessThan(51);

  await toggle.click();
  // WebKit does not focus buttons on click, so never assert focus here.
  await expect(toggle).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(toggle).toHaveCSS('outline-style', 'none');
  const clickToggleBox = await toggle.boundingBox();
  const clickBurgerBox = await burger.boundingBox();
  expect(clickToggleBox && clickBurgerBox).toBeTruthy();
  expect(clickBurgerBox!.x - (clickToggleBox!.x + clickToggleBox!.width)).toBeGreaterThanOrEqual(10);
  // Clicking must not shift the right cluster.
  expect(Math.abs(clickToggleBox!.x - toggleBox!.x)).toBeLessThanOrEqual(1);
});

test('light dialog scrim separates the sheet from the pale page', async ({ page }) => {
  await login(page, 'admin');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  await page.goto('/admin/songs');
  await expect(page.getByTestId('admin-songs-table')).toBeVisible();
  await page.getByTestId('admin-add-song').click();
  await page.getByTestId('admin-paste-input').fill('Title: E2E Light Scrim\n\nA lyric line');
  await page.getByTestId('admin-parse-button').click();
  await expect(page.getByTestId('song-draft-dialog')).toBeVisible();
  await expect(page.locator('.cdk-overlay-backdrop')).toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0.45)',
  );
  // The overlay layer is raised above the fixed top nav, so the scrim dims the
  // header instead of the header painting over it.
  await expect(page.locator('.cdk-overlay-container')).toHaveCSS('z-index', '1200');
  const topAtHeader = await page.evaluate(() => {
    const toolbar = document.querySelector('mat-toolbar')!.getBoundingClientRect();
    const top = document.elementFromPoint(toolbar.left + 10, toolbar.top + toolbar.height / 2);
    return top?.className ?? '';
  });
  expect(topAtHeader).toContain('cdk-overlay-backdrop');
  await page.getByTestId('draft-cancel').click();
  await expect(page.getByTestId('song-draft-dialog')).toHaveCount(0);
});

test('dark dialog scrim separates the sheet from the dark page', async ({ page }) => {
  try {
    await login(page, 'admin');
    await writeDb(`users/${adminUid}/prefs/theme`, 'dark');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.goto('/admin/songs');
    await expect(page.getByTestId('admin-songs-table')).toBeVisible();
    await page.getByTestId('admin-add-song').click();
    await page.getByTestId('admin-paste-input').fill('Title: E2E Scrim\n\nA lyric line');
    await page.getByTestId('admin-parse-button').click();
    await expect(page.getByTestId('song-draft-dialog')).toBeVisible();
    await expect(page.locator('.cdk-overlay-backdrop')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0.55)',
    );
    await page.getByTestId('draft-cancel').click();
    await expect(page.getByTestId('song-draft-dialog')).toHaveCount(0);
  } finally {
    await deleteDb(`users/${adminUid}/prefs`);
  }
});

test('no console errors during theme flows', async ({ page, collector }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');
  expect(
    collector.errors.filter((e) => !e.includes('[Emulator]')),
    'no console/page errors beyond the allowlist',
  ).toEqual([]);
});

test('dark mode keeps filled brand controls on brand green with white ink', async ({ page }) => {
  await login(page, 'user');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const print = page.locator('.calendar-print-button');
  await expect(print).toBeVisible();
  // Brand solid (#2D5A27) survives dark mode; text stays white.
  const { text, background } = await surfaceColors(print);
  expect(background).toBe('rgb(39, 116, 74)'); // emerald brand-solid
  expect(text).toBe('rgb(255, 255, 255)');
  await expectReadable(print);
  // M3 filled buttons (Edit profile) follow the same brand-green + white rule.
  await page.getByRole('link', { name: 'Account' }).click();
  const edit = page.getByRole('button', { name: 'Edit profile' });
  await expect(edit).toBeVisible();
  const editColors = await surfaceColors(edit);
  expect(editColors.background).toBe('rgb(39, 116, 74)'); // emerald brand-solid
  expect(editColors.text).toBe('rgb(255, 255, 255)');
  await expectReadable(edit);
});

test('dark mode destructive confirm stays red with white ink', async ({ page }) => {
  try {
    await login(page, 'admin');
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.goto('/admin/photos');
    await expect(page.locator('.admin-album-grid')).toBeVisible();
    await page.getByRole('button', { name: 'New Photo Album' }).click();
    const createDialog = page.locator('mat-dialog-container');
    await createDialog.getByLabel('Album title').fill('E2E Dark Throwaway');
    await createDialog.getByRole('button', { name: 'Create' }).click();
    const throwaway = page.locator('.admin-album-card', { hasText: 'E2E Dark Throwaway' });
    await expect(throwaway).toBeVisible();
    await throwaway.click();
    await expect(page.locator('.album-photos-panel')).toBeVisible();
    await page.locator('.album-photos-actions').getByRole('button', { name: 'Delete Album' }).click();
    const confirm = page.locator('app-confirm-dialog');
    await expect(confirm).toBeVisible({ timeout: 30_000 });
    const confirmButton = confirm.getByRole('button', { name: 'Delete album' });
    // The class must beat the html-level dark filled-button override.
    const { text, background } = await surfaceColors(confirmButton);
    expect(background).toBe('rgb(179, 38, 30)');
    expect(text).toBe('rgb(255, 255, 255)');
    await expectReadable(confirmButton);
    await expect(confirmButton.locator('mat-icon')).toBeVisible();
    await confirmButton.click();
    await expect(throwaway).toBeHidden();
  } finally {
    const albums = (await readDb<Record<string, { title?: string }>>('photoAlbums')) ?? {};
    for (const [key, album] of Object.entries(albums)) {
      if (album.title === 'E2E Dark Throwaway') await deleteDb(`photoAlbums/${key}`);
    }
  }
});

test('family trees privacy link stays readable in both themes', async ({ page }) => {
  await login(page, 'user');
  await page.goto('/family-trees/archive-1');
  await expect(page.getByTestId('family-trees-page')).toBeVisible();
  const link = page.locator('.site-footer [data-testid="data-privacy-link"]');
  await expectReadable(link);
  const light = await surfaceColors(link);

  await page.goto('/media/explorer');
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/family-trees/archive-1');
  await expect(page.getByTestId('family-trees-page')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expectReadable(link);
  const dark = await surfaceColors(link);
  expect(dark.background, 'footer surface follows the theme').not.toBe(light.background);
});

test('pending banner stays readable in both themes', async ({ page }) => {
  await writeDb(`users/${otherUid}/roles`, {});
  try {
    await login(page, 'other');
    const banner = page.locator('.pending-banner');
    await expect(banner).toHaveCSS('font-weight', '700');
    await expect(banner.locator('.pending-banner-icon')).toBeVisible();
    await expectReadable(banner);
    const light = await surfaceColors(banner);

    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expectReadable(banner);
    const dark = await surfaceColors(banner);
    expect(dark.background, 'banner surface follows the theme').not.toBe(light.background);
  } finally {
    await writeDb(`users/${otherUid}/roles`, otherRoles);
  }
});

test('family trees elevates surfaces locally and keeps selected labels readable in dark', async ({ page }) => {
  await login(page, 'user');
  await page.goto('/family-trees/archive-1');
  await expect(page.getByTestId('family-chart')).toBeVisible();
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const surfaces = await page.evaluate(() => {
    const bg = (sel: string) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      return el ? getComputedStyle(el).backgroundColor : null;
    };
    return {
      ground: bg('[data-testid="family-trees-page"]'),
      content: bg('.family-trees-content'),
      toolbar: bg('.page-toolbar'),
      branch: bg('.family-branch'),
      search: bg('.family-trees-search .mat-mdc-text-field-wrapper'),
      memberCount: bg('.member-count'),
    };
  });
  expect(surfaces.ground).toBe('rgb(17, 20, 24)');
  expect(surfaces.content).toBe('rgba(0, 0, 0, 0)');
  expect(surfaces.toolbar).not.toBe(surfaces.ground);
  expect(surfaces.branch).toBe(surfaces.toolbar);
  expect(surfaces.search).not.toBe(surfaces.toolbar);
  expect(surfaces.memberCount).toBe('rgba(0, 0, 0, 0)');

  await page.getByTestId('family-unit-fa-3').click();
  await expect(page.getByTestId('family-panel')).toBeVisible();
  await expect(page.getByTestId('family-unit-fa-3')).toHaveAttribute('aria-pressed', 'true');
  const drawer = await page.evaluate(() => {
    const bg = (sel: string) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      return el ? getComputedStyle(el).backgroundColor : null;
    };
    const color = (sel: string) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      return el ? getComputedStyle(el).color : null;
    };
    return {
      drawer: bg('[data-testid="family-drawer"]'),
      selected: color('[data-testid="family-unit-fa-3"] .nm'),
      pinned: bg('[data-testid="family-node-fa-3"]'),
    };
  });
  expect(drawer.drawer).toBe(surfaces.branch);
  expect(drawer.selected).toBe('rgb(140, 205, 163)');
  expect(drawer.pinned).not.toBe('rgba(0, 0, 0, 0)');
  const pinnedChannels = drawer.pinned!.match(/[\d.]+/g)!.slice(0, 3).map(Number);
  expect(Math.max(...pinnedChannels) - Math.min(...pinnedChannels)).toBeLessThanOrEqual(8);
  await expectReadable(page.locator('[data-testid="family-panel"] .life-row .label').first());
});

test('admin family trees stays readable in both themes', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/family-trees');
  const row = page.getByTestId('archive-row-archive-1');
  await expect(row).toBeVisible();
  const cell = row.locator('td').first();
  await expectReadable(cell);
  const light = await surfaceColors(cell);

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(row).toBeVisible();
  await expectReadable(cell);
  const dark = await surfaceColors(cell);
  expect(dark.background, 'table surface follows the theme').not.toBe(light.background);
});

test('person tree renders theme-aware rows in both themes', async ({ page }) => {
  await login(page, 'user');
  await page.goto('/people');
  const root = page.locator('.first-gen-person', { hasText: 'Alice' });
  await expect(root).toBeVisible();
  await root.click();
  const modal = page.locator('app-person-detail-modal');
  await expect(modal.locator('.close-button')).toBeVisible();
  const bar = modal.locator('.generation-bar').first();
  await expect(bar).toBeVisible();
  const lightBar = await bar.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(lightBar, 'generation tint is opaque').not.toBe('rgba(0, 0, 0, 0)');
  await expectReadable(modal.locator('.person-name').first());
  const light = await surfaceColors(modal.locator('.person-name').first());
  await modal.locator('.close-button').click();
  await expect(modal).toHaveCount(0);

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await root.click();
  await expect(modal.locator('.close-button')).toBeVisible();
  await expect(modal.locator('.generation-bar').first()).toBeVisible();
  await expectReadable(modal.locator('.person-name').first());
  const dark = await surfaceColors(modal.locator('.person-name').first());
  expect(dark.background, 'tree surface follows the theme').not.toBe(light.background);
});

test('account card surface follows the dark theme', async ({ page }) => {
  await login(page, 'user');
  // A fresh load at '/' bounces a signed-in user to the promoted route
  // (app.component), so reach the account card the way users do: the
  // Account toolbar link (client-side, no reload).
  await page.locator('#lecoursville-navbar-links').getByRole('link', { name: 'Account' }).click();
  const card = page.locator('.auth-card--account');
  await expect(card).toBeVisible();
  const light = await card.evaluate((el) => getComputedStyle(el).backgroundColor);

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // Dark --color-surface is #1B1F24; color-mix 86% keeps that hue at 0.86 alpha.
  // Browsers serialize the mix either as rgba() or color(srgb ...), so match both.
  await expect(card).toHaveCSS(
    'background-color',
    /^(rgba\(27, 31, 36, 0\.86\)|color\(srgb 0\.1058\d* 0\.1215\d* 0\.1411\d* \/ 0\.86\))$/,
  );
  const dark = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(dark, 'card surface follows the theme').not.toBe(light);
});

test('topnav toolbar keeps the theme-invariant brand solid green in both themes', async ({ page }) => {
  await login(page, 'user');
  const toolbar = page.locator('mat-toolbar').first();
  await expect(toolbar).toBeVisible();
  await expect(toolbar).toHaveCSS('background-color', 'rgb(39, 116, 74)'); // emerald brand-solid

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(toolbar).toHaveCSS('background-color', 'rgb(39, 116, 74)'); // emerald brand-solid
});

test('filled brand buttons match the toolbar in both themes', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/admin/families');
  const addFamily = page.getByRole('button', { name: /Add Family/ });
  await expect(addFamily).toBeVisible();
  await expect(addFamily).toHaveCSS('background-color', 'rgb(39, 116, 74)');

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(addFamily).toHaveCSS('background-color', 'rgb(39, 116, 74)');
});

test('calendar family tag bars clear 3:1 against the tag fill in dark', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/calendar?year=2026&month=3');
  const bar = page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()
    .locator('.calendar-cell-event-container');
  await expect(bar).toBeVisible();
  await expect(bar).toHaveCSS('border-left-width', '4px');

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const ratio = await bar.evaluate((el) => {
    const style = getComputedStyle(el);
    return { bar: style.borderLeftColor, surface: style.backgroundColor };
  });
  expect(contrast(ratio.bar, ratio.surface)).toBeGreaterThanOrEqual(3);
});

test('tag bars raise a low-contrast family colour to 3:1 in both themes', async ({ page }) => {
  const family = await readDb<{ hexColor: string }>('families/family-1');
  try {
    // A raw yellow admin value is 1.04:1 on the light tag fill.
    await writeDb('families/family-1/hexColor', '#FFFF00');
    await login(page, 'admin');
    await page.goto('/calendar?year=2026&month=3');
    const bar = page.locator('.event-birth', { hasText: 'Alice Anderson' }).first()
      .locator('.calendar-cell-event-container');
    await expect(bar).toBeVisible();

    const light = await bar.evaluate((el) => {
      const style = getComputedStyle(el);
      return { bar: style.borderLeftColor, surface: style.backgroundColor };
    });
    expect(light.bar).not.toBe('rgb(255, 255, 0)');
    expect(contrast(light.bar, light.surface)).toBeGreaterThanOrEqual(3);

    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const dark = await bar.evaluate((el) => {
      const style = getComputedStyle(el);
      return { bar: style.borderLeftColor, surface: style.backgroundColor };
    });
    expect(contrast(dark.bar, dark.surface)).toBeGreaterThanOrEqual(3);
  } finally {
    await writeDb('families/family-1/hexColor', family?.hexColor ?? '#F44336');
  }
});

test('dark today marker uses a lighter-on-dark circle and a visible wash', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/calendar');
  // Wait for auth to resolve: the session override is cleared on restore,
  // which can race the click on WebKit under full-suite load.
  await expect(page.getByTestId('nav-links-skeleton')).toHaveCount(0);
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  const today = page.locator('.cal-day-cell.cal-today');
  await expect(today).toBeVisible();
  // Dark brand primary #8CCDA3 fill with the dark ground as ink.
  await expect(today.locator('.cal-day-number')).toHaveCSS('background-color', 'rgb(140, 205, 163)');
  await expect(today.locator('.cal-day-number')).toHaveCSS('color', 'rgb(17, 20, 24)');
  // The 18% brand-over-transparent wash survives both serialization forms.
  await expect(today).toHaveCSS(
    'background-color',
    /^(rgba\(140, 205, 163, 0\.18\)|color\(srgb 0\.549\d* 0\.8039\d* 0\.639\d* \/ 0\.18\))$/,
  );
});

test('audio play control is brand green in light and white in dark', async ({ page }) => {
  await login(page, 'admin');
  await page.goto('/media/audio');
  await page.getByText('E2E Audio').first().click();

  const play = page.locator('.audio-player-toggle');
  await expect(play).toBeVisible();
  // Light: filled brand green with on-brand ink.
  await expect(play).toHaveCSS('background-color', 'rgb(39, 116, 74)');
  await expect(play).toHaveCSS('color', 'rgb(255, 255, 255)');

  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // Dark: white transport control, dark ink, so it stays the primary action.
  await expect(play).toHaveCSS('background-color', 'rgb(230, 233, 237)');
  await expect(play).toHaveCSS('color', 'rgb(27, 31, 36)');
});
