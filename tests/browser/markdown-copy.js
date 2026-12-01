const {test, expect} = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

module.exports = () => test.describe('Markdown code copy', () => {
  let directory;
  let url;
  const code = 'echo "你好"\n  printf "%s\\n" "<hello> & world"\n';

  test.beforeEach(() => {
    directory = fs.mkdtempSync(path.join(__dirname, 'fixtures', 'markdown-copy-'));
    url = `/${path.basename(directory)}/copy.md`;
    fs.writeFileSync(path.join(directory, 'copy.md'), '# Copy\n\n```sh\n' + code + '```\n');
  });

  test.afterEach(() => fs.rmSync(directory, {recursive: true, force: true}));

  test('copies code to the system clipboard over HTTP', async ({page, context, browserName, baseURL}) => {
    test.skip(browserName !== 'chromium', 'Clipboard read permission is available in Chromium');
    await page.route('http://webdir.test/**', async route => {
      const target = new URL(route.request().url());
      const response = await route.fetch({url: `${baseURL}${target.pathname}${target.search}`});
      await route.fulfill({response});
    });
    await page.goto(`http://webdir.test${url}`);
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    const button = page.locator('#article .copy-code');
    await button.focus();
    await button.click();
    await expect(button).toHaveText('COPIED');

    await context.grantPermissions(['clipboard-read'], {origin: baseURL});
    await page.goto(url);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  });

  for (const outcome of ['success', 'false', 'throw']) {
    test(`copy without Clipboard API: ${outcome}`, async ({page}) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(outcome => {
        Object.defineProperty(navigator, 'clipboard', {value: undefined});
        window.copiedTexts = [];
        document.execCommand = command => {
          if (command !== 'copy') return false;
          if (outcome === 'throw') throw new Error('Copy failed');
          if (outcome === 'false') return false;
          const field = document.activeElement;
          window.copiedTexts.push(field.value.slice(field.selectionStart, field.selectionEnd));
          return true;
        };
      }, outcome);
      await page.goto(url);
      const button = page.locator('#article .copy-code');
      const fieldsBefore = await page.locator('textarea').count();
      await button.focus();
      await button.click();
      await expect(button).toHaveText(outcome === 'success' ? 'COPIED' : '复制失败，请手动复制');
      expect(await page.evaluate(() => window.copiedTexts)).toEqual(outcome === 'success' ? [code] : []);
      await expect(page.locator('textarea')).toHaveCount(fieldsBefore);
      await expect(button).toBeFocused();
      await expect(button).toHaveText('COPY');
      expect(errors).toEqual([]);
    });
  }
});
