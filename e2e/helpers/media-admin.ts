import { expect, Page } from '@playwright/test';

/** Opens the admin media create dialog from the page-toolbar primary button. */
export async function openMediaForm(page: Page, section: 'video' | 'audio'): Promise<void> {
  await page.getByTestId(section === 'audio' ? 'admin-audio-open-form' : 'admin-video-open-form').click();
  await expect(page.locator('mat-dialog-container')).toBeVisible();
}
