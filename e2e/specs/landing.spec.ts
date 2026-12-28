import { test, expect } from '../helpers/fixture';

test.describe('static landing and search metadata', () => {
  test('/ serves the static landing with indexable metadata and no images', async ({ page }) => {
    const response = await page.goto('/');
    expect(response?.status()).toBe(200);
    expect(new URL(page.url()).pathname).toBe('/');

    await expect(page).toHaveTitle('LeCoursville');
    await expect(page.getByRole('heading', { name: 'LeCoursville', level: 1 })).toBeVisible();
    await expect(page.locator('img')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, noimageindex');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://lecoursville.com/');

    const signIn = page.getByRole('link', { name: 'Sign In' });
    await expect(signIn).toBeVisible();
    await expect(signIn).toHaveAttribute('href', '/signin');

    const jsonLd = JSON.parse(
      (await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}',
    );
    expect(jsonLd['@type']).toBe('WebSite');
    expect(jsonLd.name).toBe('LeCoursville');
    expect(jsonLd.alternateName).toEqual([
      'lecoursville',
      'lecoursville.com',
      'LeCoursville Family',
    ]);
    expect(jsonLd.url).toBe('https://lecoursville.com/');
  });

  test('Sign In opens /signin with the noindex app shell and auth form', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/signin$/);
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, noimageindex');
  });

  test('/robots.txt serves the prod rules and sitemap reference', async ({ request }) => {
    const res = await request.get('/robots.txt');
    expect(res.ok()).toBe(true);
    const text = await res.text();
    expect(text).toContain('User-agent: *');
    expect(text).toContain('Allow: /');
    expect(text).toContain('User-agent: Googlebot-Image');
    expect(text).toContain('Disallow: /');
    expect(text).toContain('Sitemap: https://lecoursville.com/sitemap.xml');
  });

  test('/sitemap.xml contains only the homepage', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.ok()).toBe(true);
    const xml = await res.text();
    const locs = Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g)).map((match) => match[1]);
    expect(locs).toEqual(['https://lecoursville.com/']);
  });
});
