// Browser check for the sleep rework in demo mode (no account, no network). Serve the repo root (python3 -m http.server 18599) and run:
// APP_URL=http://127.0.0.1:18599/index.html node tests/browser/sleep.e2e.cjs   (PLAYWRIGHT=/path/to/playwright, CHROME=/usr/bin/google-chrome if needed)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { NOW, installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await b.newContext({ viewport: { width: 375, height: 667 } }); const p = await ctx.newPage(); p.on('dialog', (d) => d.accept());
  await installClock(p);
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)');
  const D = () => p.evaluate(() => window.__littledays.data);
  // demo may start napping: wake up first so the sheet is the "not asleep" one
  if (await p.evaluate(() => document.querySelector('#bSleep').classList.contains('running'))) { await p.click('#bSleep'); await p.waitForTimeout(300); }
  await p.evaluate(() => { const d = window.__littledays.data; d.entries = d.entries.filter((x) => x.type !== 'sleep'); }); // a clean day: overlap handling is covered in simple-logging.e2e
  const n0 = (await D()).entries.length;
  await p.click('#bSleep'); await p.waitForSelector('[data-sd]');
  const chips = await p.$$eval('[data-sd]', (a) => a.map((x) => ({ t: x.textContent.trim(), w: Math.round(x.getBoundingClientRect().width), h: Math.round(x.getBoundingClientRect().height) })));
  ok(chips.map((c) => c.t).join() === '15m,30m,45m,1h,1h 30m,2h,Custom', 'chips: ' + chips.map((c) => c.t).join(', '));
  const presets = chips.slice(0, -1), custom = chips[chips.length - 1];
  ok(new Set(presets.map((c) => c.w)).size === 1 && custom.w > presets[0].w * 2 && chips.every((c) => c.h >= 44), 'equal width presets, full-width Custom, 44pt tall: ' + chips[0].w + 'x' + chips[0].h);
  ok(await p.$eval('#sheet', (s) => s.scrollHeight <= s.clientHeight + 1), 'sheet fits on one screen at 375x667');
  ok((await p.$eval('#sNow', (x) => x.textContent)).includes('start the timer'), 'timer is the secondary option');
  await p.click('[data-sd="15"]'); await p.waitForTimeout(300);
  let short = await D(); const shortEntry = short.entries[short.entries.length - 1];
  ok(short.entries.length === n0 + 1 && shortEntry.type === 'sleep' && Math.round((shortEntry.end - shortEntry.start) / 6e4) === 15, '15m saves a 15 minute sleep');
  await p.click('#undoBtn'); await p.waitForTimeout(300); ok((await D()).entries.length === n0, 'Undo removes the 15m sleep');
  await p.click('#bSleep'); await p.waitForSelector('[data-sd]');
  await p.click('[data-sd="45"]'); await p.waitForTimeout(300);
  let d = await D(); const e = d.entries[d.entries.length - 1];
  ok(d.entries.length === n0 + 1 && e.type === 'sleep' && Math.round((e.end - e.start) / 6e4) === 45 && Math.abs(NOW - e.end) < 120000, 'two taps (Sleep, 45m) saved a 45m sleep ending just now');
  ok((await p.textContent('#toast')).startsWith('Nice, logged · 45m of sleep'), 'toast: ' + (await p.textContent('#toast')).slice(0, 40));
  await p.click('#undoBtn'); await p.waitForTimeout(300); ok((await D()).entries.length === n0, 'Undo removes it');
  // end time editable
  await p.click('#bSleep'); await p.click('[data-wk="pick"]'); const t = await p.$eval('#wkIn', (i) => { const d = new Date(Date.now() - 3600e3); d.setSeconds(0, 0); const z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); });
  await p.fill('#wkIn', t); await p.click('[data-sd="30"]'); await p.waitForTimeout(300);
  d = await D(); const e2 = d.entries[d.entries.length - 1]; ok(Math.abs((NOW - e2.end) - 3600e3) < 120000 && Math.round((e2.end - e2.start) / 6e4) === 30, 'edited wake-up time (1h ago) is used');
  // timer: one tap starts, one tap ends
  await p.click('#bSleep'); await p.click('#sNow'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!window.__littledays.data.entries.find((x) => x.type === 'sleep' && !x.end)), 'Asleep now starts the timer');
  ok(await p.$eval('#fixEnd', (x) => x.classList.contains('hidden')), 'no "Fix end time?" for a fresh timer');
  // long timer: a timer that started yesterday at 10:30 am (a daytime nap, now well over 4h) offers "Fix end time?"
  await p.evaluate(() => { const s = window.__littledays.data.entries.find((x) => x.type === 'sleep' && !x.end); const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(10, 30, 0, 0); s.start = d.getTime(); });
  await p.waitForTimeout(1300);
  ok(await p.$eval('#fixEnd', (x) => !x.classList.contains('hidden')), 'a long daytime timer offers "Fix end time?"');
  ok((await p.textContent('#fixEnd')).includes('Fix end time?') && !/forgot|forget|too long|missed/i.test(await p.textContent('#fixEnd')), 'wording: ' + (await p.textContent('#fixEnd')).trim());
  await p.click('#fixEnd'); await p.waitForSelector('[data-fe]'); const fe = await p.$$eval('[data-fe]', (a) => a.map((x) => x.textContent.trim()).join());
  ok(fe === '30m,45m,1h,1h 30m,2h,3h', 'fix sheet chips: ' + fe);
  ok(await p.$eval('#sheet', (s) => s.scrollHeight <= s.clientHeight + 1), 'fix sheet fits on one screen');
  await p.click('[data-fe="120"]'); await p.waitForTimeout(300); const sl = (await D()).entries.find((x) => x.type === 'sleep' && x.end && Math.round((x.end - x.start) / 6e4) === 120 && x.start < Date.now() - 12 * 36e5);
  ok(!!sl, 'a chip ends the timer at start + 2h'); ok(await p.$eval('#fixEnd', (x) => x.classList.contains('hidden')), 'the offer goes away');
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); await b.close(); process.exit(fails ? 1 : 0);
})();
