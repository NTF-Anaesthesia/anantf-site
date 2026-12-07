// Playwright check at 390 px, light and dark: every screen loads, no horizontal scroll, no console errors.
// Needs a static server at the repository root: python3 -m http.server 8080 (BASE overrides).
import { chromium } from 'playwright';
const BASE = process.env.BASE ?? 'http://localhost:8080/tci/';
const SHOTS = process.env.SHOTS; // optional folder for screenshots
const screens = ['match', 'pump', 'curves', 'explore', 'more', 'calibrate', 'refs', 'assumptions', 'settings'];
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
let failures = 0;
for (const scheme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push('request failed ' + r.url()));
  for (const s of screens) {
    await page.goto(`${BASE}#/${s}`);
    await page.waitForSelector('#main');
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 0) { failures++; console.log(`FAIL ${scheme} ${s}: horizontal scroll ${over}px`); }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${scheme}-${s}.png`, fullPage: true });
  }
  // core answer present and matches the reference patient
  await page.goto(`${BASE}#/match`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  const m = await page.textContent('[data-testid=matched]');
  if (!/Schnider Ce 9\.6[67]/.test(m ?? '')) { failures++; console.log(`FAIL ${scheme}: matched text "${m}"`); }
  // input changes the answer
  await page.fill('input[name=age]', '85');
  await page.fill('input[name=height]', '168');
  await page.fill('input[name=weight]', '65');
  const m2 = await page.textContent('[data-testid=matched]');
  if (!/8\.5[67]/.test(m2 ?? '')) { failures++; console.log(`FAIL ${scheme}: 85 y matched "${m2}"`); }
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  console.log(`${scheme}: body ${bg}; ${errors.length} console errors`);
  if (errors.length) { failures++; console.log(errors.join('\n')); }
  await ctx.close();
}
// Going back lands where the screen was scrolled (browser Back, and the bar's back button); forward starts at the top.
// A short, slow phone so More scrolls too. Taps go through el.click() so Playwright doesn't scroll the link into view first.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 520 }, isMobile: true, hasTouch: true });
  await ctx.route(/^https:\/\/doi\.org\//, (r) => r.fulfill({ contentType: 'text/html', body: '<p>source</p>' }));
  const page = await ctx.newPage();
  // a slow phone: the browser's own restore races the redraw and loses (a fast desktop hides it)
  await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const y = () => page.evaluate(() => Math.round(scrollY));
  const tap = (sel) => page.locator(sel).first().evaluate((e) => e.click());
  const settle = () => page.waitForTimeout(400);
  const expect = async (what, want) => { const got = await y(); if (got !== want) { failures++; console.log(`FAIL scroll: ${what}: scrollY ${got}, want ${want}`); } };
  await page.goto(`${BASE}#/match`); await page.waitForSelector('#main');
  await page.evaluate(() => scrollTo(0, 500)); await settle();
  await expect('match scrolls', 500);
  await tap('a.app-tab[href="#/more"]'); await settle();
  await expect('More opens at the top', 0);
  await page.evaluate(() => scrollTo(0, 120)); await settle();
  await tap('a[href="#/assumptions"]'); await settle();
  await expect('Assumptions opens at the top', 0);
  await page.evaluate(() => scrollTo(0, 700)); await settle();
  await page.goBack(); await settle();
  await expect('browser Back to More', 120);
  await page.goForward(); await settle();
  await expect('browser Forward to Assumptions', 700);
  await tap('a.app-back'); await settle();
  await expect('bar back button to More', 120);
  await page.goBack(); await page.goBack(); await page.goBack(); await settle();
  if (!page.url().endsWith('#/match')) { failures++; console.log(`FAIL scroll: three Backs should reach match, at ${page.url()}`); }
  await expect('browser Back to match', 500);
  await page.goto(`${BASE}#/refs`); await page.waitForSelector('#main');
  await page.evaluate(() => scrollTo(0, 300)); await settle();
  await tap('a[href^="#/refs?k="]'); await settle();
  if (await y() <= 300) { failures++; console.log(`FAIL scroll: a [source] link should jump down to its source, scrollY ${await y()}`); }
  await page.goBack(); await settle();
  await expect('browser Back from a source jump', 300);
  await page.evaluate(() => scrollTo(0, 2000)); await settle();
  await tap('a[href^="https://doi.org/"]'); await page.waitForURL(/doi\.org/);
  await page.goBack(); await page.waitForSelector('#main'); await settle();
  await expect('browser Back from a DOI page', 2000);
  if (errors.length) { failures++; console.log(errors.join('\n')); }
  console.log('scroll: back restores, forward at top');
  await ctx.close();
}
await browser.close();
console.log(failures ? `${failures} failure(s)` : 'e2e ok');
process.exit(failures ? 1 : 0);
