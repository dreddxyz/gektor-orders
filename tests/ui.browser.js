import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../public/', import.meta.url));
const types = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.woff2': 'font/woff2', '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp'
};

function findBrowser() {
  const env = process.env;
  if (env.CHROME_PATH) return env.CHROME_PATH;
  const candidates = [
    ...[env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).flatMap(dir => [
      join(dir, 'Google/Chrome/Application/chrome.exe'),
      join(dir, 'Microsoft/Edge/Application/msedge.exe')
    ]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', '/snap/bin/chromium'
  ];
  const executable = candidates.find(path => existsSync(path));
  assert.ok(executable, 'Set CHROME_PATH to a Chrome, Edge or Chromium executable');
  return executable;
}

let server, browser, baseURL = process.env.BASE_URL;
before(async () => {
  browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  if (baseURL) return;
  server = createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost');
      const file = resolve(root, pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1)));
      const type = types[extname(file)];
      if (!file.startsWith(resolve(root) + sep) || !type) return res.writeHead(404).end();
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': type }).end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseURL = `http://127.0.0.1:${server.address().port}/`;
});

after(async () => {
  await browser?.close();
  server?.close();
});

for (const width of [1440, 768, 375, 320]) {
  test(`buyer request, invoice and approval at ${width}px`, async t => {
    const page = await browser.newPage({ viewport: { width, height: 850 }, locale: 'ru-RU' });
    t.after(() => page.close());
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const rows = page.locator('#rows > tr');
    const invoice = page.locator('#invoice');
    const checkWidth = async () => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, `Page overflows horizontally by ${overflow}px`);
    };
    const choose = async key => {
      await page.click('#demo-open');
      await page.click(`dialog#demo [data-scenario="${key}"]`);
      await page.locator('dialog#demo').waitFor({ state: 'hidden' });
    };

    await page.goto(baseURL);
    await rows.nth(9).waitFor();
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await checkWidth();
    assert.equal(await rows.count(), 10);
    assert.match(await page.innerText('#total'), /131\s*786\s*₽/);
    assert.ok(await invoice.isVisible());
    const [download] = await Promise.all([page.waitForEvent('download'), invoice.click()]);
    assert.match(download.suggestedFilename(), /\.pdf$/i);
    const pdf = await readFile(await download.path());
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pdf.equals(await readFile(join(root, 'materials/invoice-demo.pdf'))), 'Wrong invoice');

    await rows.first().locator('.item-link').click();
    assert.match(await page.innerText('#item-body'), /DEMO-001/);
    assert.match(await page.innerText('#item-body'), /16\s*304/);
    await page.keyboard.press('Escape');
    await page.click('#pending-shortcut');
    assert.equal(await rows.count(), 1);
    assert.match(await rows.innerText(), /Тройник DN160\/110/);
    assert.doesNotMatch(await rows.innerText(), /₽/);
    assert.match(await page.innerText('#total'), /131\s*786\s*₽/);
    await checkWidth();
    await page.click('[data-filter="all"]');
    await rows.nth(9).waitFor();
    if (width > 375) {
      await page.fill('#search', 'Sinikon');
      await rows.nth(1).waitFor({ state: 'detached' });
      assert.match(await rows.innerText(), /Sinikon/);
      await page.fill('#search', '');
      await rows.nth(9).waitFor();
    }

    await page.fill('#search', 'missing-item-999');
    assert.ok(await page.isVisible('#empty'));
    await page.click('#reset');
    assert.equal(await rows.count(), 10);
    await page.click('#payer-open');
    const payer = page.locator('dialog#payer');
    await payer.waitFor();
    assert.match(await payer.innerText(), /ИНН/);
    await checkWidth();
    await page.keyboard.press('Escape');
    await payer.waitFor({ state: 'hidden' });

    await choose('received');
    assert.ok(await invoice.isHidden());
    assert.doesNotMatch(await page.innerText('#rows'), /₽|DEMO-00/);
    await checkWidth();
    await choose('review');
    await checkWidth();
    await page.click('#approve');
    await page.locator('#approve').waitFor({ state: 'hidden' });
    assert.match(await page.innerText('#payment'), /Не оплачен/i);
    assert.equal(await rows.locator('.flag').innerText(), 'Отдельно');
    await choose('paid');
    assert.match((await page.innerText('#payment')).trim(), /^Оплачен$/i);
    await checkWidth();
    await choose('matching');
    assert.equal(await rows.count(), 10);
    assert.ok(await invoice.isVisible());
    assert.deepEqual(errors, []);
  });
}

test('bad totals block downloads, then a retry restores the original request', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('**/materials/order.json', async route => {
    const data = JSON.parse(await readFile(join(root, 'materials/order.json'), 'utf8'));
    data.totalKopecks++;
    await route.fulfill({ json: data });
  }, { times: 1 });
  await page.goto(baseURL);
  await page.getByText('Попробовать снова').waitFor({ timeout: 5000 });
  assert.ok(await page.isHidden('#invoice'));
  await page.getByText('Попробовать снова').click();
  await page.locator('#invoice').waitFor({ timeout: 8000 });
  assert.equal(await page.locator('#rows > tr').count(), 10);
});
