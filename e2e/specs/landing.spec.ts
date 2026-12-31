import { test, expect } from '../helpers/fixture';
import { login } from '../helpers/auth';

const PROD_ROBOTS = 'User-agent: *\nAllow: /\n\nUser-agent: Googlebot-Image\nDisallow: /\n';

test.describe('static landing and search metadata', () => {
  test('/ serves the static landing with indexable metadata and no images', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe('/');

    await expect(page).toHaveTitle('LeCoursville.com');
    await expect(page.getByRole('heading', { name: 'LeCoursville.com', level: 1 })).toBeVisible();
    const lines = (await page.locator('body').innerText())
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    expect(lines).toEqual(['LeCoursville.com', 'Sign In']);
    const bodyText = (await page.evaluate(() => document.body.textContent ?? ''))
      .replace(/\s+/g, ' ')
      .trim();
    expect(bodyText).toBe('LeCoursville.com Sign In');

    const namedMeta = await page.evaluate(() =>
      Array.from(document.querySelectorAll('meta[name]')).map((el) => ({
        name: el.getAttribute('name'),
        content: el.getAttribute('content'),
      })),
    );
    expect(namedMeta).toEqual([
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      {
        name: 'description',
        content: 'LeCoursville is the private family site for the LeCours family.',
      },
      { name: 'robots', content: 'index, noimageindex' },
    ]);
    await expect(page.locator('meta[property]')).toHaveCount(0);
    await expect(page.locator('meta[http-equiv]')).toHaveCount(0);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://lecoursville.com/',
    );
    await expect(page.locator('img')).toHaveCount(0);
    await expect(page.locator('footer')).toHaveCount(0);
    await expect(page.locator('script[src]')).toHaveCount(0);
    const hintScripts = await page.locator('script:not([type="application/ld+json"])').allTextContents();
    expect(hintScripts).toHaveLength(1);
    expect(hintScripts[0]).toContain("location.replace('/signin')");

    const ldScripts = page.locator('script[type="application/ld+json"]');
    await expect(ldScripts).toHaveCount(1);
    const jsonLd = JSON.parse((await ldScripts.textContent()) ?? '{}');
    expect(jsonLd).toEqual({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'LeCoursville',
      url: 'https://lecoursville.com/',
    });

    const signIn = page.getByRole('link', { name: 'Sign In' });
    await expect(signIn).toBeVisible();
    await expect(signIn).toHaveAttribute('href', '/signin');

    const heading = page.getByRole('heading', { name: 'LeCoursville.com', level: 1 });
    const headingBox = await heading.boundingBox();
    const buttonBox = await signIn.boundingBox();
    const viewport = page.viewportSize();
    expect(headingBox).not.toBeNull();
    expect(buttonBox).not.toBeNull();
    expect(viewport).not.toBeNull();
    if (headingBox && buttonBox && viewport) {
      expect(buttonBox.height).toBeGreaterThanOrEqual(48);
      expect(buttonBox.width).toBeGreaterThanOrEqual(240);
      expect(Math.abs(headingBox.x + headingBox.width / 2 - viewport.width / 2)).toBeLessThan(2);
      expect(Math.abs(buttonBox.x + buttonBox.width / 2 - viewport.width / 2)).toBeLessThan(2);
    }
  });

  test('cached user in localStorage redirects / to the sign-in flow', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('user', JSON.stringify({ id: 'u1' }));
    });
    await page.goto('/');
    await page.waitForURL((url) => url.pathname === '/signin');
    await expect(page.getByTestId('auth-email')).toBeVisible();
  });

  test('corrupt user JSON in localStorage does not redirect /', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('user', '{not-json');
    });
    await page.goto('/');
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(page.getByRole('heading', { name: 'LeCoursville.com', level: 1 })).toBeVisible();
  });

  test('signed-in visitor on / is redirected to the promoted route', async ({ page }) => {
    await login(page, 'user');
    const promoted = new URL(page.url()).pathname;
    expect(promoted).not.toBe('/');
    await page.goto('/');
    await page.waitForURL((url) => url.pathname === promoted);
    await expect(page.getByTestId('auth-email')).toHaveCount(0);
  });

  test('Sign In opens /signin with the noindex app shell and auth form', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/signin$/);
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, noimageindex');
  });

  test('/robots.txt serves the exact prod rules', async ({ request }) => {
    const res = await request.get('/robots.txt');
    expect(res.ok()).toBe(true);
    expect(await res.text()).toBe(PROD_ROBOTS);
  });

  test('/sitemap.xml is not served', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(404);
  });

  test('hosting headers keep landing indexable and noindex app routes and assets', async ({ request }) => {
    const root = await request.get('/');
    expect(root.status()).toBe(200);
    expect(root.headers()['cache-control']).toContain('no-cache');
    expect(root.headers()['x-robots-tag']).toBeUndefined();

    for (const route of ['/signin', '/people']) {
      const res = await request.get(route);
      expect(res.status()).toBe(200);
      expect(res.headers()['cache-control']).toContain('no-cache');
      expect(res.headers()['x-robots-tag']).toBe('noindex, noimageindex');
    }

    const app = await request.get('/app.html');
    expect(app.status()).toBe(200);
    expect(app.headers()['cache-control']).toContain('no-cache');

    for (const asset of ['/favicon.png', '/assets/img/logo/L.png']) {
      const res = await request.get(asset);
      expect(res.status()).toBe(200);
      expect(res.headers()['x-robots-tag']).toBe('noindex, noimageindex');
    }
  });
});
