// web-v51 (option C) browser check, demo mode. Serve the repo root and run:
// APP_URL=http://127.0.0.1:18599/index.html node tests/browser/side-v51.e2e.cjs   (PLAYWRIGHT=..., CHROME=... if needed)
// Covers: default on, Hide sides (+Undo), Settings toggle brings it back, "Start on", pump follows the setting, the old device setting stays on,
// two caregivers sharing one baby row (the realtime UPDATE is simulated), and large text.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const open = async (pre, pct) => {
    const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block', isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); p.on('dialog', (d) => d.accept()); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); await installClock(p);
    await p.goto(URL); await p.evaluate(() => localStorage.clear()); if (pre) await p.evaluate(pre); await p.reload();
    if (pct) await p.addStyleTag({ content: `html{font-size:${(17 * pct / 100).toFixed(2)}px !important}` });
    await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)'); await p.waitForTimeout(250);
    await p.evaluate(() => { const d = window.__littledays.data; d.entries.forEach((e) => { if (!e.end) e.end = Date.now(); }); });
    return p;
  };
  const hide = (p) => p.evaluate(() => document.querySelector('#toast').classList.remove('on', 'hasact'));
  const chips = (p, sel) => p.$$eval(sel, (a) => ({ n: a.length, even: a.every((x) => Math.abs(x.getBoundingClientRect().width - a[0].getBoundingClientRect().width) < 2), h44: a.every((x) => x.getBoundingClientRect().height >= 43.5) }));
  const side = (p) => p.evaluate(() => window.__littledays.data.baby.track_side);

  // ---- 1. default on, Start on, Hide sides, Undo, Settings ----
  let p = await open();
  await p.evaluate(() => { const d = window.__littledays.data; d.entries.push({ id: 'ls1', type: 'feed', subtype: 'breast', start: Date.now() - 2 * 6e4, end: Date.now() - 1e3, by: d.me, details: { lastSide: 'L', left: 9 } }); });
  await p.click('#bFeed'); await p.waitForSelector('[data-bs]');
  let c = await chips(p, '[data-bs]'); ok(c.n === 3 && c.even && c.h44, 'default: Breast tab shows even 44pt Left / Right / Both chips with nothing set');
  ok(/Start on Right/.test(await p.textContent('#sheet')), 'quick log says "Start on Right" after a Left feed');
  ok(!/Last:/.test(await p.textContent('#sheet')), 'no "Last:" wording left');
  ok(await p.isVisible('#hideSidesB') && (await p.$eval('#hideSidesB', (e) => e.getBoundingClientRect().height)) >= 43.5, 'Hide sides link is there and 44pt');
  await p.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/breast-light.png' : '/tmp/breast-light.png' });
  await p.click('#fTimer'); await p.waitForSelector('#hideSidesT');
  ok(/Start on Right/.test(await p.textContent('#sheet')) && await p.isVisible('.side[data-s=R]'), 'timer says "Start on Right" with L / R and a Hide sides link');
  await p.click('#fCancel'); await p.waitForTimeout(250); await hide(p);
  await p.click('#bFeed'); await p.waitForSelector('#hideSidesB'); await p.click('#hideSidesB'); await p.waitForTimeout(300);
  ok((await side(p)) === false && !(await p.$('[data-bs]')), 'Hide sides turns the setting off (track_side false) and removes the chips');
  ok(/Sides hidden/.test(await p.textContent('#toast')) && /Undo/.test(await p.textContent('#toast')), 'toast says sides are hidden and offers Undo');
  await p.click('#undoBtn'); await p.waitForTimeout(300); ok((await side(p)) === true && !!(await p.$('[data-bs]')), 'Undo turns it back on');
  await p.click('#hideSidesB'); await p.waitForTimeout(300); await hide(p);
  // pump follows the setting
  await p.evaluate(() => document.querySelector('#scrim').classList.remove('on')); await p.click('#bFeed'); await p.click('[data-t=pump]'); await p.waitForSelector('[data-pa]');
  ok(!(await p.$('[data-ps]')), 'pump: no side row while sides are hidden');
  await p.evaluate(() => document.querySelector('#scrim').classList.remove('on'));
  await p.click('nav [data-v=family]'); await p.waitForTimeout(250);
  ok(!(await p.$eval('#trackSideOn', (e) => e.checked)), 'Settings: Track nursing side shows off after hiding');
  await p.$eval('#trackSideOn', (e) => e.click()); await p.waitForTimeout(250);
  ok((await side(p)) === true, 'Settings toggle turns it back on');
  await p.click('nav [data-v=today]'); await p.click('#bFeed'); await p.click('[data-t=pump]'); await p.waitForSelector('[data-pa]');
  ok(await p.isVisible('[data-ps=L]'), 'pump: sides come back with the setting');
  ok(!p.errs.length, 'no page errors: ' + p.errs.join('|')); await p.context().close();

  // ---- 2. existing users ----
  p = await open(() => localStorage.setItem('littledays.prefs', JSON.stringify({ trackSide: true })));
  ok((await side(p)) === true, 'old device setting ON is carried to the baby and stays on');
  await p.click('#bFeed'); await p.waitForSelector('[data-bs]'); ok(await p.isVisible('[data-bs=L]'), 'and the chips show'); await p.context().close();
  p = await open(() => localStorage.setItem('littledays.prefs', JSON.stringify({ trackSide: false })));
  await p.click('#bFeed'); await p.waitForSelector('[data-bs]'); ok(await p.isVisible('[data-bs=L]'), 'old default (false, never a real choice) now gets the option C default: sides shown'); await p.context().close();

  // ---- 3. two caregivers share one baby row: A hides, B (a second page) receives the same row update ----
  const mk = async () => open();
  const A = await mk(), B = await mk();
  await A.click('#bFeed'); await A.waitForSelector('#hideSidesB'); await A.click('#hideSidesB'); await A.waitForTimeout(300);
  const row = await A.evaluate(() => ({ id: window.__littledays.data.baby.id, track_side: window.__littledays.data.baby.track_side }));
  // what the realtime babies UPDATE handler does for caregiver B
  await B.evaluate((r) => { Object.assign(window.__littledays.data.baby, r); }, row);
  await B.click('#bFeed'); await B.waitForTimeout(300);
  ok(row.track_side === false && !(await B.$('[data-bs]')), 'caregiver B sees sides hidden after caregiver A hid them');
  await B.evaluate(() => document.querySelector('#scrim').classList.remove('on'));
  await B.evaluate(() => { Object.assign(window.__littledays.data.baby, { track_side: true }); });
  await B.click('#bFeed'); await B.waitForSelector('[data-bs]'); ok(true, 'and sees them again when turned back on (null/true both show)');
  await A.context().close(); await B.context().close();

  // ---- 4. large text 135%: Breast sheet, timer, Settings row ----
  for (const theme of ['light', 'dark']) {
    p = await open(null, 135); if (theme === 'dark') { await p.click('#nightBtn'); await p.waitForTimeout(200); }
    await p.evaluate(() => { const d = window.__littledays.data; d.entries.push({ id: 'ls1', type: 'feed', subtype: 'breast', start: Date.now() - 2 * 6e4, end: Date.now() - 1e3, by: d.me, details: { lastSide: 'L', left: 9 } }); });
    await p.click('#bFeed'); await p.waitForSelector('[data-bs]'); await p.waitForTimeout(250);
    c = await chips(p, '[data-bs]'); ok(c.n === 3 && c.even && c.h44, `135% ${theme}: chips even and 44pt`);
    ok(await p.evaluate(() => { const e = document.querySelector('#sheet'); return e.scrollWidth <= e.clientWidth + 1 && [...document.querySelectorAll('.nextHint,.hideSides')].every((x) => x.scrollWidth <= x.clientWidth + 1 && x.getBoundingClientRect().right <= innerWidth); }), `135% ${theme}: Start on and Hide sides are not cut off`);
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/breast-135-${theme}.png` });
    ok(!p.errs.length, `135% ${theme}: no page errors`); await p.context().close();
  }
  await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();
