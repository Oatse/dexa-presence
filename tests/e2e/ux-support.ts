import type { Locator, Page } from '@playwright/test';
import { expect, test } from './support.js';

export async function signIn(page: Page, identifier: string, password: string) {
  await page.getByLabel('NIK atau email').fill(identifier);
  await page.getByLabel('Kata sandi', { exact: true }).fill(password);
  await page.getByLabel('Kata sandi', { exact: true }).press('Enter');
}

export async function tabTo(page: Page, target: Locator, key = 'Tab') {
  for (let step = 0; step < 100; step++) {
    if (await target.evaluate((element) => element === document.activeElement))
      return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

export async function audit(page: Page, name: string) {
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  for (const dialog of await page.locator('dialog[open]').all()) {
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(
      page.viewportSize()!.width + 1,
    );
    expect(box!.y + box!.height).toBeLessThanOrEqual(
      page.viewportSize()!.height + 1,
    );
    expect(
      await dialog.evaluate(
        (element) =>
          element.scrollHeight <= element.clientHeight ||
          ['auto', 'scroll'].includes(getComputedStyle(element).overflowY),
      ),
    ).toBe(true);
  }
  const main = page.locator('main#main');
  if (
    page.viewportSize()!.width < 768 &&
    (await main.count()) &&
    !(await page.locator('dialog[open]').count())
  ) {
    const nav = page.getByRole('navigation', { name: 'Navigasi utama' });
    const navBox = await nav.boundingBox();
    expect(
      await main.evaluate((element) =>
        parseFloat(getComputedStyle(element).paddingBottom),
      ),
    ).toBeGreaterThanOrEqual(navBox!.height);
    const last = main
      .locator('button:visible, a:visible, input:visible, select:visible')
      .last();
    if (await last.count()) {
      await last.scrollIntoViewIfNeeded();
      await page.evaluate(() =>
        scrollTo(0, document.documentElement.scrollHeight),
      );
      expect(
        (await last.boundingBox())!.y + (await last.boundingBox())!.height,
      ).toBeLessThanOrEqual(navBox!.y);
    }
  }
  // Audit screenshots are evidence, not assertions: Chromium sometimes refuses a full-page capture.
  await page
    .screenshot({
      path: `test-results/ux-audit/${page.viewportSize()!.width}-${name}.png`,
      fullPage: true,
    })
    .catch((error: Error) =>
      test
        .info()
        .annotations.push({
          type: 'warning',
          description: `${name}: ${error.message}`,
        }),
    );
}

export async function photos(page: Page, scope: Locator, prefix: string) {
  for (const name of ['Foto masuk', 'Foto pulang']) {
    await scope.getByRole('button', { name, exact: true }).click();
    const viewer = page.getByRole('dialog', { name, exact: true });
    const image = viewer.getByRole('img');
    await expect
      .poll(() =>
        image.evaluate(
          (element: HTMLImageElement) =>
            element.complete && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await audit(page, `${prefix}-${name.replace(' ', '-')}`);
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
  }
}
