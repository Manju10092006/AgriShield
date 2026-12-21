const { chromium } = require(process.env.AGRISHIELD_PLAYWRIGHT_PACKAGE || 'playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assets = path.resolve(__dirname, '../dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const route = new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html');
  if (!/^\/[\w/.-]+$/.test(route) || route.includes('..')) return res.writeHead(404).end();
  const file = path.join(assets, route);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] });
  fs.createReadStream(file).pipe(res);
});
const key = 'agrishield.examination-dates.v1';
(async () => {
  let browser;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ headless: true });
    for (const width of [390, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      await page.clock.setFixedTime(new Date(2026, 5, 20, 12));
      const errors = [];
      let status = 503;
      let capacity = true;
      let submissions = 0;
      page.on('pageerror', error => errors.push(error));
      await page.route('**/*', route => {
        const url = route.request().url();
        if (url.startsWith(base + '/')) return route.continue();
        const headers = { 'access-control-allow-origin': base };
        if (url === 'https://api.example.invalid/health') return route.fulfill({ json: {}, headers });
        if (url === 'https://api.example.invalid/predict') {
          submissions++;
          return route.fulfill({
            status, headers: { ...headers, 'access-control-expose-headers': 'Retry-After',
              ...(status === 503 ? { 'retry-after': '2' } : {}) },
            json: status === 200 ? { predicted_class: 'synthetic', confidence: .45 }
              : { detail: capacity ? 'Crop prediction busy. Please retry.' : 'Crop prediction unavailable.' },
          });
        }
        return route.abort();
      });
      await page.goto(base);
      assert(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
      assert(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth));
      await page.keyboard.press('Tab');
      assert(await page.locator('a.skip').evaluate(el => el === document.activeElement));
      await page.getByRole('link', { name: 'Start crop examination' }).press('Enter');
      assert.equal(page.url(), base + '/dashboard/');
      const details = page.locator('#exam-history summary');
      const save = page.getByRole('button', { name: 'Save examination date' });
      const clear = page.getByRole('button', { name: 'Clear saved dates' });
      const feedback = page.locator('#exam-history-status');
      const analyze = page.getByRole('button', { name: 'Analyze crop photo' });
      await details.click();
      assert(await save.isDisabled());
      const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);
      await page.locator('#photo-file').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      const zoom = page.getByRole('button', { name: 'Zoom photos' });
      await zoom.press('Enter');
      const fit = page.getByRole('button', { name: 'Fit photos' });
      assert.equal(await fit.getAttribute('aria-pressed'), 'true');
      assert(await fit.evaluate(el => el === document.activeElement));
      assert(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth));
      await fit.press('Space');
      assert.equal(await zoom.getAttribute('aria-pressed'), 'false');
      await page.locator('#clear').press('Enter');
      assert(await page.locator('#choose').evaluate(el => el === document.activeElement));
      await page.locator('#photo-file').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await analyze.press('Enter');
      const busy = page.getByRole('heading', { name: 'Prediction service busy' });
      await busy.waitFor();
      assert(await busy.evaluate(el => el === document.activeElement));
      assert(await analyze.isEnabled());
      assert(await save.isDisabled());
      assert.equal(submissions, 1);
      capacity = false;
      await analyze.press('Enter');
      await page.getByRole('heading', { name: 'Prediction unavailable' }).waitFor();
      assert.equal(submissions, 2);
      assert(await save.isDisabled());
      status = 200;
      await analyze.click();
      await page.getByRole('heading', { name: 'Inconclusive result' }).waitFor();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
      await page.evaluate(() => localStorage.setItem('unrelated', 'keep'));
      await save.click();
      await save.click();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), '["2026-06-20"]');
      assert(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth));
      await page.reload();
      await details.click();
      assert.equal(await page.locator('#exam-dates time').textContent(), '2026-06-20');
      page.once('dialog', dialog => dialog.dismiss());
      await clear.click();
      assert.equal(await page.locator('#exam-dates time').count(), 1);
      page.once('dialog', dialog => dialog.accept());
      await clear.click();
      assert.equal(await page.evaluate(key => localStorage.getItem(key), key), null);
      assert.equal(await page.evaluate(() => localStorage.getItem('unrelated')), 'keep');
      await page.addInitScript(() => {
        for (const method of ['getItem', 'setItem', 'removeItem']) {
          Storage.prototype[method] = () => { throw new DOMException('Blocked', 'SecurityError'); };
        }
      });
      await page.reload();
      await details.click();
      assert.match(await feedback.textContent(), /could not be read/);
      await page.locator('#photo-file').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await analyze.click();
      await page.getByRole('heading', { name: 'Inconclusive result' }).waitFor();
      await save.click();
      assert.match(await feedback.textContent(), /Could not save/);
      page.once('dialog', dialog => dialog.accept());
      await clear.click();
      assert.match(await feedback.textContent(), /Could not clear/);
      assert.deepEqual(errors, []);
      await page.close();
      console.log('PASS', width, 'keyboard zoom and clear focus, reduced motion, opt-in date only, deduplication, reload, cancellation, clear, storage denied');
    }
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
