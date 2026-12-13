import { test, expect } from '@playwright/test';

const code = (page) => page.locator('#code');
const fresh = async (page) => {
  await page.goto('pseudocode/');
  await code(page).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
};

test.describe('pseudocode editor', () => {
  test('opens with an example, ready to type', async ({ page }) => {
    await page.goto('pseudocode/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pseudocode editor');
    await expect(code(page)).toHaveValue(/^FUNCTION LinearSearch/);
    await expect(page.locator('#backdrop .tok-keyword').first()).toHaveText('FUNCTION');
  });

  test('Enter fills in closing keywords and indents, keeping capitals', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('FUNCTION Find(x)');
    await page.keyboard.press('Enter');
    await page.keyboard.type('for i TO 10');
    await page.keyboard.press('Enter');
    await page.keyboard.type('IF x THEN');
    await page.keyboard.press('Enter');
    await page.keyboard.type('count++');
    await expect(code(page)).toHaveValue('FUNCTION Find(x)\n\tfor i TO 10\n\t\tIF x THEN\n\t\t\tcount++\n\t\tENDIF\n\tendfor\nENDFUNCTION');
  });

  test('ELSE moves back to line up with its IF, and Ctrl+Z undoes it', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('IF a THEN');
    await page.keyboard.press('Enter');
    await page.keyboard.type('b');
    await page.keyboard.press('Enter');
    await page.keyboard.type('ELSE');
    await expect(code(page)).toHaveValue('IF a THEN\n\tb\nELSE\nENDIF');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(code(page)).toHaveValue('IF a THEN\n\tb\n\tELSE\nENDIF');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(code(page)).toHaveValue('IF a THEN\n\tb\nELSE\nENDIF');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('c');
    await expect(code(page)).toHaveValue('IF a THEN\n\tb\nELSE\n\tc\nENDIF');
  });

  test('Tab and Shift+Tab indent selected lines, and Esc then Tab leaves', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await page.keyboard.type('b');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Tab');
    await expect(code(page)).toHaveValue('\ta\n\tb');
    await page.keyboard.press('Shift+Tab');
    await expect(code(page)).toHaveValue('a\nb');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Tab');
    await expect(code(page)).not.toBeFocused();
  });

  test('work is kept after a reload, in separate slots', async ({ page }) => {
    await fresh(page);
    await page.keyboard.type('WHILE x');
    await page.selectOption('#slot', '1');
    await expect(code(page)).toHaveValue('');
    await page.reload();
    await expect(page.locator('#slot')).toHaveValue('1');
    await page.selectOption('#slot', '0');
    await expect(code(page)).toHaveValue('WHILE x');
    await expect(page.locator('#slot option').first()).toHaveText('Slot 1 · WHILE x');
  });

  test('can use spaces instead of tabs', async ({ page }) => {
    await fresh(page);
    await page.click('#settings-toggle');
    await page.selectOption('#indent-unit', '4');
    await code(page).click();
    await page.keyboard.type('REPEAT');
    await page.keyboard.press('Enter');
    await expect(code(page)).toHaveValue('REPEAT\n    \nUNTIL');
    await page.keyboard.press('Backspace');
    await expect(code(page)).toHaveValue('REPEAT\n\nUNTIL');
  });

  test('copies everything', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('pseudocode/');
    await page.click('#copy');
    await expect(page.locator('#message')).toHaveText(/Copied \d+ lines/);
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(await code(page).inputValue());
  });

  test('fits a phone screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('pseudocode/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
