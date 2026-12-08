// Browser check for web-v43 simpler logging, in demo mode (no account, no network). Serve the repo root (python3 -m http.server 18599) and run:
// APP_URL=http://127.0.0.1:18599/index.html node tests/browser/simple-logging.e2e.cjs   (PLAYWRIGHT=/path/to/playwright, CHROME=/usr/bin/google-chrome if needed)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { NOW, installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await b.newContext({ viewport: { width: 375, height: 667 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('dialog', (d) => d.accept()); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await installClock(p);
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)');
  const D = () => p.evaluate(() => window.__littledays.data); const last = async () => { const d = await D(); return d.entries[d.entries.length - 1]; };
  const stopRunning = async () => { await p.evaluate(() => { const d = window.__littledays.data; d.entries.forEach((e) => { if (!e.end && e.type !== 'sleep' || (e.type === 'sleep' && !e.end)) e.end = Date.now(); }); }); };
  await stopRunning();
  const hide = () => p.evaluate(() => document.querySelector('#toast').classList.remove('on', 'hasact'));
  // web-v49: the day's entries are right on Today again, under the counts card
  const goLog = async () => { await p.click('nav [data-v=today]'); await p.waitForSelector('#v-today.on #timeline'); };
  const goHome = () => p.click('nav [data-v=today]');

  // ---- 1. Diaper: one tap saves ----
  let n0 = (await D()).entries.length;
  await p.click('#bDiaper'); await p.click('.dbtn[data-k=poop]'); await p.waitForTimeout(300);
  let e = await last();
  ok((await D()).entries.length === n0 + 1 && e.type === 'diaper' && e.subtype === 'poop', 'one tap on Poop saved a dirty diaper');
  ok(await p.$eval('#scrim', (s) => !s.classList.contains('on')), 'no second sheet opened after a dirty diaper');
  const t1 = await p.textContent('#toast'); ok(/Nice, logged · Dirty diaper/.test(t1) && /\+ Color or note/.test(t1) && /Undo/.test(t1), 'toast offers + Color or note and Undo: ' + t1.trim());
  ok(await p.$$eval('#toast .undo', (a) => a.every((x) => x.getBoundingClientRect().height >= 43.5 && x.getBoundingClientRect().width >= 43.5)), 'toast buttons are 44pt');
  await p.click('#toast [data-ta="0"]'); await p.waitForSelector('[data-pk=color]');
  ok(await p.$$eval('[data-pk=color]', (a) => a.length === 6 && a.map((x) => x.getBoundingClientRect().width).every((w, i, r) => Math.abs(w - r[0]) < 2)), 'More details: six even color chips');
  ok(await p.$eval('details.more', (d) => !d.open) && !(await p.isVisible('[data-pk=texture]')) && !(await p.isVisible('[data-pk=amount]')), 'texture and amount are hidden under More details');
  const colors = await p.$$eval('[data-pk=color]', (a) => a.map((x) => x.textContent.trim().replace(/\s+/g, ' ')).join()); ok(colors === 'Yellow,Brown,Green,Black,Red,Pale (white/gray)', 'colors, most common first: ' + colors);
  await p.click('[data-pk=color][data-pv=yellow]'); await p.click('#pDone'); await p.waitForTimeout(300);
  e = await last(); ok(e.details && e.details.color === 'yellow' && !e.details.texture && !e.details.amount, 'color saved, nothing else added');
  await hide();
  // More details opens and works
  await p.click('#bDiaper'); await p.click('.dbtn[data-k=both]'); await p.click('#toast [data-ta="0"]'); await p.click('details.more summary'); await p.click('[data-pk=texture][data-pv=soft]'); await p.click('[data-pk=amount][data-pv=medium]'); await p.click('#pDone'); await p.waitForTimeout(300);
  e = await last(); ok(e.subtype === 'both' && e.details.texture === 'soft' && e.details.amount === 'medium', 'More details: texture and amount still work');
  // Undo on the one-tap save
  await hide(); n0 = (await D()).entries.length; await p.click('#bDiaper'); await p.click('.dbtn[data-k=poop]'); await p.click('#undoBtn'); await p.waitForTimeout(300);
  ok((await D()).entries.length === n0, 'Undo removes the one-tap diaper');
  // Pee: unchanged, one tap
  await p.click('#bDiaper'); await p.click('.dbtn[data-k=pee]'); await p.waitForTimeout(200); ok((await last()).subtype === 'pee' && !/Color or note/.test(await p.textContent('#toast')), 'wet diaper: one tap, no color prompt');
  // Old entry with hidden fields still displays, and its edit sheet shows the saved texture and amount
  await p.evaluate(() => { const d = window.__littledays.data; d.entries.push({ id: 'old1', type: 'diaper', subtype: 'poop', start: Date.now() - 3600e3, end: Date.now() - 600e3, by: d.me, details: { color: 'green', texture: 'runny', amount: 'big' } }); });
  await hide(); await p.click('#nightBtn'); await p.click('#nightBtn'); await p.waitForTimeout(200);
  ok(/Green · Runny · big amount/.test(await p.textContent('#timeline li[data-id="old1"]')), 'old poop entry still shows color, texture and amount in the day');
  await goLog(); await p.click('#timeline li[data-id="old1"]'); await p.waitForSelector('#dSaveEdit');
  ok((await p.textContent('#sheet h2')) === 'Edit diaper' && !!(await p.$('[data-dw]')) && !!(await p.$('#ePoop')), 'editing a diaper opens the chip sheet (type, When?, + Color or note)');
  ok(await p.$eval('.dbtn[data-k=poop]', (x) => x.classList.contains('on')) && await p.$eval('details.more', (d) => d.open) && await p.$eval('[data-pk=texture][data-pv=runny]', (x) => x.classList.contains('on')) && await p.$eval('[data-pk=amount][data-pv=big]', (x) => x.classList.contains('on')), 'Dirty is selected and + Color or note opens with the saved texture and amount');
  await p.click('#dSaveEdit'); await p.waitForTimeout(250); const o1 = (await D()).entries.find((x) => x.id === 'old1'); ok(o1.details.color === 'green' && o1.details.texture === 'runny' && o1.details.amount === 'big', 'saving without changes keeps every field'); await hide(); await goHome();

  // ---- 2. Feed opens on the last type used, no chooser ----
  const setSide = (on) => p.evaluate((v) => { const c = document.querySelector('#trackSideOn'); if (c.checked !== v) c.click(); }, on);
  const evenRow = async (sel, labels, msg, rows) => { const c = await p.$$eval(sel, (a) => a.map((x) => { const r = x.getBoundingClientRect(); const range = document.createRange(); const tn = [...x.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()); if (tn) range.selectNodeContents(tn); else range.selectNodeContents(x); const lineTops = new Set([...range.getClientRects()].filter((z) => z.width > 1).map((z) => Math.round(z.top))); return { t: x.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top / 4) * 4, lines: Math.max(1, lineTops.size) }; })); ok(c.map((x) => x.t).join() === labels, msg + ': ' + c.map((x) => x.t).join(', ')); ok(new Set(c.map((x) => x.w)).size === 1 && c.every((x) => x.h >= 44), msg + ' even and 44pt'); ok(c.every((x) => x.lines <= 1), msg + ' labels on one line'); if (rows) { const by = {}; c.forEach((x) => { (by[x.top] = by[x.top] || []).push(x); }); ok(Object.keys(by).length === rows && Object.values(by).every((r) => r.length === Math.round(c.length / rows)), msg + ' is ' + rows + ' even rows'); } };
  ok(await p.evaluate(() => document.querySelector('#trackSideOn').checked), 'v51: Track nursing side is on by default (Settings toggle checked)');
  ok(!(await setSide(false)) && await p.evaluate(() => !document.querySelector('#trackSideOn').checked), 'turning the Settings toggle off hides sides');
  await hide(); await p.evaluate(() => { document.querySelector('#scrim').classList.remove('on'); });
  await p.click('#bFeed'); await p.waitForSelector('#sheet [data-t]');
  ok(!(await p.$('#cTimer')) && !(await p.$('#cPast')), 'no Feed chooser step'); ok(await p.$eval('[data-t=breast]', (x) => x.classList.contains('on')), 'first open is Breast (the default)');
  ok((await p.textContent('#sheet h2')) === 'Log a feed', 'title: Log a feed');
  await p.click('[data-t=bottle]'); await p.waitForSelector('[data-ba]');
  await evenRow('[data-ba]', '2 oz,3 oz,4 oz,5 oz,6 oz,Custom', 'Bottle amounts');
  ok(!(await p.$('#aMinus')) && !(await p.$('[data-bs]')) && !(await p.isVisible('[data-m=Formula]')), 'Bottle: no steppers, no side, milk under More details');
  n0 = (await D()).entries.length; await p.click('[data-ba="4"]'); await p.waitForTimeout(300); e = await last();
  ok((await D()).entries.length === n0 + 1 && e.subtype === 'bottle' && e.amount === 4 && Math.abs(NOW - e.start) < 120000, 'Bottle: one tap on 4 oz saved it just now'); await hide();
  await p.click('#bFeed'); await p.waitForSelector('#sheet [data-t]');
  ok(await p.$eval('[data-t=bottle]', (x) => x.classList.contains('on')) && !!(await p.$('[data-ba]')), 'Feed reopens on Bottle (last type used)'); ok((await p.$$eval('#sheet [data-t]', (a) => a.length)) === 3, 'the type can still be switched in the sheet (3 tabs)');
  await evenRow('[data-bw]', 'Just now,15m ago,30m ago,1h ago,2h ago,Pick time', 'Bottle When?', 2);
  await p.click('[data-bw="30"]'); await p.click('[data-ba="3"]'); await p.waitForTimeout(300); e = await last(); ok(e.amount === 3 && Math.abs((NOW - e.start) - 1800e3) < 120000, 'Bottle: 30m ago + 3 oz saved 30m ago'); await hide();
  await p.click('#bFeed'); await p.waitForSelector('[data-ba]'); await p.click('[data-ba=custom]'); ok(await p.isVisible('#baIn'), 'Custom opens a small box'); await p.fill('#baIn', '3.5'); await p.click('#baGo'); await p.waitForTimeout(300); ok((await last()).amount === 3.5, 'Custom amount 3.5 oz saved'); await hide();
  await p.click('#bFeed'); await p.waitForSelector('[data-ba]'); await p.click('details.more summary'); await p.click('[data-m="Breast milk"]'); await p.click('[data-ba="5"]'); await p.waitForTimeout(300); ok((await last()).details.milk === 'Breast milk', 'milk is under More details and still saves'); await hide();
  await p.click('#bFeed'); await p.click('[data-t=pump]'); await p.waitForSelector('[data-pa]');
  await evenRow('[data-pa]', '2 oz,3 oz,4 oz,5 oz,6 oz,Custom', 'Pump amounts');
  ok(await p.$eval('[data-pa="3"]', (a) => a.getBoundingClientRect().top) < await p.$eval('[data-pw="0"]', (a) => a.getBoundingClientRect().top), 'Pump: the amount comes before When?');
  ok(!(await p.$('[data-ps]')) && (await p.textContent('#pumpT')).includes('Start a timer instead'), 'Pump: no side by default; timer is the secondary button');
  await p.click('[data-pa="3"]'); await p.waitForTimeout(300); let pe = await last(); ok(pe.type === 'pump' && pe.amount === 3 && !pe.details.pside, 'Pump: one tap on the amount saves it, no side'); await hide();
  await p.click('#bFeed'); await p.click('[data-t=breast]'); await p.waitForSelector('[data-fd]');

  // ---- 3. Breastfeed ----
  await evenRow('[data-fd]', '5m,10m,15m,20m,30m,Custom', 'Breast How long?'); await evenRow('[data-fw]', 'Just now,15m ago,30m ago,1h ago,2h ago,Pick time', 'Breast When?', 2);
  ok(!(await p.$('[data-bs]')) && !(await p.$('#fL')), 'no side row and no per-side minutes while Track nursing side is off');
  ok(await p.$eval('#sheet', (s) => s.scrollHeight <= s.clientHeight + 1), 'breast sheet fits at 375x667'); ok((await p.textContent('#fTimer')).includes('Start a timer instead'), 'timer link: Start a timer instead');
  ok(!(await p.isVisible('#nFeed')) && !(await p.isVisible('.notelink')), 'Add a note is under More details');
  n0 = (await D()).entries.length; await p.click('[data-fd="15"]'); await p.waitForTimeout(300);
  e = await last(); ok((await D()).entries.length === n0 + 1 && e.subtype === 'breast' && Math.round((e.end - e.start) / 6e4) === 15 && Math.abs(NOW - e.end) < 120000, 'two taps (Feed, 15m) saved a 15m breastfeed ending just now');
  ok(e.details.total === 900 && e.details.left === undefined && e.details.right === undefined && !e.details.lastSide, 'no side: nothing guessed');
  ok((await p.textContent('#toast')).startsWith('Nice, logged · Nursing 15m'), 'toast: ' + (await p.textContent('#toast')).slice(0, 40));
  await p.click('#undoBtn'); await p.waitForTimeout(300); ok((await D()).entries.length === n0, 'Undo removes it'); await hide();
  await p.click('#bFeed'); await p.waitForSelector('[data-fd]'); await p.click('[data-fw="30"]'); await p.click('[data-fd="10"]'); await p.waitForTimeout(300); e = await last();
  ok(Math.abs((NOW - e.end) - 1800e3) < 120000 && Math.round((e.end - e.start) / 6e4) === 10, 'When? 30m ago + 10m saved a feed that ended 30m ago'); await hide();
  await p.click('#bFeed'); await p.waitForSelector('[data-fd]'); await p.click('[data-fw=pick]'); ok(await p.isVisible('#fwIn'), 'Pick time opens the time picker');
  const t = await p.$eval('#fwIn', () => { const d = new Date(Date.now() - 3600e3); d.setSeconds(0, 0); const z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); });
  await p.fill('#fwIn', t); await p.click('[data-fd="10"]'); await p.waitForTimeout(300); e = await last(); ok(Math.abs((NOW - e.end) - 3600e3) < 120000, 'a picked time (1h ago) is used'); await hide();
  // Custom: nothing prefilled, nothing silently logged
  await p.click('#bFeed'); await p.waitForSelector('[data-fd=custom]'); await p.click('[data-fd=custom]'); ok(await p.isVisible('#fdIn') && (await p.inputValue('#fdIn')) === '', 'Custom: one empty minutes box (no 10m + 10m prefill, no steppers)');
  n0 = (await D()).entries.length; await p.click('#fdGo'); await p.waitForTimeout(250); ok((await D()).entries.length === n0, 'Save with no minutes logs nothing');
  await p.fill('#fdIn', '25'); await p.click('#fdGo'); await p.waitForTimeout(300); e = await last(); ok(Math.round((e.end - e.start) / 6e4) === 25 && e.details.total === 1500 && e.details.left === undefined, 'Custom 25m saved with no side'); await hide();
  // timer (secondary), no side
  await p.click('#bFeed'); await p.waitForSelector('#fTimer'); await p.click('#fTimer'); await p.waitForSelector('#tmT'); await p.waitForTimeout(1300);
  let r = await p.evaluate(() => window.__littledays.data.entries.find((x) => x.subtype === 'breast' && !x.end));
  ok(!!r && r.details.side === 'N', 'timer starts with no side'); ok(/^\d+:\d\d$/.test(await p.textContent('#tmT')), 'one clock: ' + (await p.textContent('#tmT'))); ok(!(await p.$('.side')), 'no side buttons while Track nursing side is off');
  ok(await p.$eval('#sheet', (s) => s.scrollHeight <= s.clientHeight + 1), 'timer sheet fits at 375x667');
  await p.click('#fSave'); await p.waitForTimeout(300); e = await last(); ok(e.end && e.details.total >= 1 && e.details.left === undefined, 'timer saved a total with no side'); await hide();
  // Track nursing side ON: one small optional row, Last hint, per-side minutes under More details
  await setSide(true);
  await p.click('#bFeed'); await p.waitForSelector('[data-fd]');
  ok(await p.$$eval('[data-bs]', (a) => a.length === 3 && a.every((x) => !x.classList.contains('on'))), 'toggle on: Left, Right, Both, none selected');
  await p.click('[data-bs=L]'); await p.click('[data-fd="20"]'); await p.waitForTimeout(300); e = await last(); ok(e.details.left === 1200 && e.details.right === 0 && e.details.lastSide === 'L', 'Left chosen: 20m on the left'); await hide();
  await p.click('#bFeed'); await p.waitForSelector('[data-fd]'); ok(/Start on Right/.test(await p.textContent('.sideHead')) && !/Last:/.test(await p.textContent('.sideHead')), 'next-side hint says "Start on Right" after a feed on the left (v51)'); ok(await p.$$eval('[data-bs]', (a) => a.every((x) => !x.classList.contains('on'))), 'side still defaults to none');
  ok(!(await p.isVisible('#fL')), 'per-side minutes are under More details'); await p.click('details.more summary'); ok(await p.isVisible('#fL') && await p.isVisible('#fR'), 'More details shows Left and Right minutes');
  await p.fill('#fL', '8'); await p.fill('#fR', '7'); await p.click('#fSplit'); await p.waitForTimeout(300); e = await last(); ok(e.details.left === 480 && e.details.right === 420 && Math.round((e.end - e.start) / 6e4) === 15, 'per-side split 8m + 7m saved as 15m'); await hide();
  await p.click('#bFeed'); await p.click('[data-t=pump]'); await p.waitForSelector('[data-pa]'); ok(await p.isVisible('[data-ps=L]'), 'Pump side follows the same toggle (on)'); await p.click('[data-ps=R]'); await p.click('[data-pa="4"]'); await p.waitForTimeout(300); ok((await last()).details.pside === 'R', 'Pump side saves when the toggle is on'); await hide();
  await p.click('#bFeed'); await p.click('[data-t=breast]'); await p.waitForSelector('#fTimer'); await p.click('#fTimer'); await p.waitForSelector('#tmT'); ok(await p.isVisible('.side[data-s=L]'), 'timer shows side buttons when the toggle is on'); await p.click('.side[data-s=L]'); await p.waitForTimeout(1100); await p.click('#fSave'); await p.waitForTimeout(300); e = await last();
  ok(e.details.left >= 1, 'timer tracked Left because it was tapped'); await hide(); await setSide(false);
  // report: no side
  const doc = await p.evaluate(() => window.__littledays.docText());
  ok(/Nursing:/.test(doc) && !/\b(Left|Right)\b/.test(doc) && !/\bL \d|\bR \d/.test(doc), 'pediatrician report text shows nursing time and no side');
  // old entries still display and edit: two sides, one side, no side at all
  await p.evaluate(() => { const d = window.__littledays.data, n = Date.now(); d.entries.push({ id: 'old2', type: 'feed', subtype: 'breast', start: n - 3000e3, end: n - 2400e3, by: d.me, details: { left: 300, right: 300, acc: { L: 300, R: 300 }, lastSide: 'R' } },
    { id: 'old3', type: 'feed', subtype: 'breast', start: n - 2100e3, end: n - 1200e3, by: d.me, details: { left: 900, right: 0, acc: { L: 900, R: 0 }, lastSide: 'L' } }); });
  await hide(); await p.click('#nightBtn'); await p.click('#nightBtn'); await p.waitForTimeout(200);
  ok(/L 5m · R 5m/.test(await p.textContent('#timeline li[data-id="old2"]')) && /15m · Left/.test(await p.textContent('#timeline li[data-id="old3"]')), 'old two-side and one-side feeds still display');
  await goLog(); await p.click('#timeline li[data-id="old2"]'); await p.waitForSelector('#fSaveEdit');
  ok((await p.textContent('#sheet h2')) === 'Edit feed' && !!(await p.$('[data-fd]')) && !!(await p.$('[data-fw]')), 'editing a breastfeed opens the same How long? / When? chip sheet');
  ok(await p.$eval('details.more', (d) => d.open) && (await p.inputValue('#fL')) === '5' && (await p.inputValue('#fR')) === '5', 'a two-side feed opens + Side or note with 5m and 5m filled in');
  const before2 = (await D()).entries.find((x) => x.id === 'old2'); await p.click('#fSaveEdit'); await p.waitForTimeout(250); const same2 = (await D()).entries.find((x) => x.id === 'old2'); ok(same2.start === before2.start && same2.end === before2.end && same2.details.left === 300 && same2.details.right === 300, 'saving the split without changes keeps Left and Right'); await hide();
  await p.click('#timeline li[data-id="old3"]'); await p.waitForSelector('#fSaveEdit');
  ok(await p.$eval('[data-fd="15"]', (x) => x.classList.contains('on')) && await p.$eval('[data-bs=L]', (x) => x.classList.contains('on')), 'a one-side feed starts on 15m with Left selected');
  await p.click('[data-fd="20"]'); await p.click('#fSaveEdit'); await p.waitForTimeout(250); const o3 = (await D()).entries.find((x) => x.id === 'old3'); ok(o3.details.left === 1200 && o3.details.right === 0 && Math.round((o3.end - o3.start) / 6e4) === 20, 'changing the minutes keeps the side'); await goHome(); await hide();
  // ---- 4. Medicine ----
  await p.evaluate(() => document.querySelector('#scrim').classList.remove('on')); await hide();
  await p.click('#medRow'); await p.click('#sheet #addMed'); await p.waitForSelector('#mName');
  ok(await p.isVisible('[data-mn="Vitamin D"]'), 'Vitamin D chip stays'); ok(await p.isVisible('#mSupp'), 'Today checkbox stays');
  await p.fill('#mName', 'Probiotic'); await p.dispatchEvent('#mName', 'input');
  ok(await p.isVisible('#mSuppBox') && await p.$eval('#mMore', (d) => !d.open), 'Supplement on: hint shows, More details is closed');
  ok(!(await p.isVisible('[data-mh=dropper]')) && !(await p.isVisible('[data-mk=Formula]')), 'how given and which milk are hidden');
  await p.click('#mMore summary'); ok(await p.isVisible('[data-mh=dropper]'), 'More details shows how given'); await p.click('[data-mh=bottle]'); ok(await p.isVisible('[data-mk=Formula]'), 'Added to a bottle shows which milk');
  ok(await p.isVisible('#mDose') && await p.isVisible('[data-mw="0"]'), 'dose and time stay visible');
  await p.click('#mSave'); await p.waitForTimeout(300); e = await last(); ok(e.type === 'medicine' && e.details.how === 'bottle' && e.details.supp === true, 'supplement saved with how given');
  // ---- 5. Sleep wording (t450u) ----
  await p.evaluate(() => document.querySelector('#scrim').classList.remove('on')); await hide();
  await p.evaluate(() => { const d = window.__littledays.data; d.entries = d.entries.filter((x) => x.type !== 'sleep'); }); await p.click('#nightBtn'); await p.click('#nightBtn');
  ok((await p.textContent('#sSleep')).trim() === 'No sleep yet', 'Sleep card with nothing logged: ' + (await p.textContent('#sSleep')).trim());
  await p.evaluate(() => { const d = window.__littledays.data; d.entries.push({ id: 'sl1', type: 'sleep', start: Date.now() - 125 * 6e4, end: Date.now() - 65 * 6e4, by: d.me, details: {} }); }); await p.click('#nightBtn'); await p.click('#nightBtn');
  ok((await p.textContent('#sSleep')).trim() === 'Awake 1h 5m', 'Sleep card after a wake-up: ' + (await p.textContent('#sSleep')).trim());
  await p.evaluate(() => { window.__littledays.data.entries.find((x) => x.id === 'sl1').end = Date.now() - 20000; }); await p.click('#nightBtn'); await p.click('#nightBtn');
  ok((await p.textContent('#sSleep')).trim() === 'Just woke up', 'under a minute says "Just woke up": ' + (await p.textContent('#sSleep')).trim());
  await p.evaluate(() => { const d = window.__littledays.data; d.entries.push({ id: 'sl2', type: 'sleep', start: Date.now() - 20 * 6e4, end: null, by: d.me, details: {} }); }); await p.click('#nightBtn'); await p.click('#nightBtn');
  ok((await p.textContent('#sSleep')).trim() === 'Asleep 20m', 'timer running: ' + (await p.textContent('#sSleep')).trim());
  ok(!/\b0m\b/.test(await p.textContent('#sSleep')) && (await p.textContent('#sleepLbl')) === 'Wake up', 'no "0m"; button flips to Wake up while asleep');
  await p.evaluate(() => { window.__littledays.data.entries = window.__littledays.data.entries.filter((x) => x.id !== 'sl2'); }); await p.click('#nightBtn'); await p.click('#nightBtn');
  ok((await p.textContent('#sleepLbl')) === 'Sleep', 'home button is labeled Sleep');
  await p.click('#bSleep'); await p.waitForSelector('[data-sd]'); ok((await p.textContent('#sheet h2')).trim() === 'Log a sleep', 'sheet title is "Log a sleep"'); await p.evaluate(() => document.querySelector('#scrim').classList.remove('on'));
  // ---- 6. When did they wake up? (t451u) ----
  await p.evaluate(() => { const d = window.__littledays.data; d.entries = d.entries.filter((x) => x.type !== 'sleep'); });
  await p.click('#bSleep'); await p.waitForSelector('[data-wk]');
  ok((await p.textContent('#sheet label[id=wkQ]')).trim() === 'When did they wake up?', 'the question replaces the Woke up pill'); ok(!(await p.$('#sEndBtn')) && !(await p.$('.endRow')), 'old "Woke up · Just now" pill is gone');
  const wk = await p.$$eval('[data-wk]', (a) => a.map((x) => ({ t: x.textContent.trim(), w: Math.round(x.getBoundingClientRect().width), h: Math.round(x.getBoundingClientRect().height), top: Math.round(x.getBoundingClientRect().top) })));
  ok(wk.map((c) => c.t).join() === 'Just now,15m ago,30m ago,1h ago,2h ago,Pick time', 'wake chips: ' + wk.map((c) => c.t).join(', '));
  ok(new Set(wk.map((c) => c.w)).size === 1 && new Set(wk.map((c) => Math.round(c.top/4))).size === 2 && wk.every((c) => c.h >= 44), 'two even rows of three, equal width, 44pt tall (' + wk[0].w + 'x' + wk[0].h + ')');
  ok(await p.$eval('[data-wk="0"]', (x) => x.classList.contains('on')), 'Just now is the default');
  ok(await p.$eval('#sheet', (s) => s.scrollHeight <= s.clientHeight + 1), 'Log a sleep fits at 375x667');
  n0 = (await D()).entries.length; await p.click('[data-wk="30"]'); await p.click('[data-sd="45"]'); await p.waitForTimeout(300); e = await last();
  ok((await D()).entries.length === n0 + 1 && Math.round((e.end - e.start) / 6e4) === 45 && Math.abs((NOW - e.end) - 1800e3) < 120000, 'wake 30m ago + 45m saved a 45m sleep that ended 30m ago'); await hide();
  // overlap: a 45m sleep ended 30m ago (start 75m ago). Wake 15m ago + 1h would start 75m ago: overlaps it -> gentle fix, no error wording
  await p.click('#bSleep'); await p.waitForSelector('[data-wk]'); await p.click('[data-wk="15"]'); await p.click('[data-sd="60"]'); await p.waitForTimeout(250);
  let gt = (await p.textContent('#sGentle')).trim(); ok(!(await p.$eval('#sGentle', (x) => x.classList.contains('hidden'))) && /overlaps a sleep from/.test(gt), 'overlap shows a gentle note: ' + gt);
  ok(!/error|invalid|wrong|failed|can.?t|must/i.test(gt) && !(await p.$('#sErr')), 'no error wording');
  ok((await D()).entries.length === n0 + 1, 'nothing saved until the family chooses'); ok(await p.isVisible('#sFix'), 'a one-tap fix is offered: ' + (await p.textContent('#sFix')).trim());
  await p.click('#sFix'); await p.waitForTimeout(300); e = await last(); ok((await D()).entries.length === n0 + 2 && e.type === 'sleep' && e.start >= (await D()).entries.find((x) => x.type === 'sleep').end - 1000, 'the fix logs only the free part, after the existing sleep'); await hide();
  // future: pick a time that has not happened yet
  await p.evaluate(() => { const d = window.__littledays.data; d.entries = d.entries.filter((x) => x.type !== 'sleep'); });
  await p.click('#bSleep'); await p.waitForSelector('[data-wk]'); await p.click('[data-wk=pick]'); ok(await p.isVisible('#wkIn'), 'Pick time opens the time picker');
  const fut = await p.$eval('#wkIn', () => { const d = new Date(Date.now() + 3600e3); const z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); });
  await p.evaluate((v) => { const i = document.querySelector('#wkIn'); i.removeAttribute('max'); i.value = v; i.dispatchEvent(new Event('input')); }, fut); await p.click('[data-sd="30"]'); await p.waitForTimeout(250);
  gt = (await p.textContent('#sGentle')).trim(); ok(/still ahead/.test(gt) && /Use just now/.test(gt) && !/error|invalid|wrong|failed/i.test(gt), 'future wake time is a gentle note: ' + gt);
  n0 = (await D()).entries.length; await p.click('#sFix'); await p.waitForTimeout(300); e = await last(); ok((await D()).entries.length === n0 + 1 && e.end <= NOW + 60000 && Math.round((e.end - e.start) / 6e4) === 30, '"Use just now" logs the 30m sleep ending now'); await hide();
  // picked time works
  await p.click('#bSleep'); await p.waitForSelector('[data-wk]'); await p.click('[data-wk=pick]');
  const pk = await p.$eval('#wkIn', () => { const d = new Date(Date.now() - 6 * 3600e3); const z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes()); });
  await p.fill('#wkIn', pk); await p.click('[data-sd="60"]'); await p.waitForTimeout(300); e = await last(); ok(Math.abs((NOW - e.end) - 6 * 3600e3) < 120000 && Math.round((e.end - e.start) / 6e4) === 60, 'a picked wake-up time (6h ago) is used'); await hide();
  // Custom keeps the chosen wake-up time and shows the same gentle note
  await p.evaluate(() => { const d = window.__littledays.data; d.entries = d.entries.filter((x) => x.type !== 'sleep'); }); await p.click('#bSleep'); await p.waitForSelector('[data-wk]'); await p.click('[data-wk="15"]'); await p.click('[data-sd=custom]'); ok(await p.isVisible('#sdIn') && (await p.inputValue('#sdIn')) === '', 'Custom is one small empty minutes box, no date fields');
  n0 = (await D()).entries.length; await p.click('#sdGo'); await p.waitForTimeout(200); ok((await D()).entries.length === n0, 'Save with no minutes logs nothing');
  await p.fill('#sdIn', '20'); await p.click('#sdGo'); await p.waitForTimeout(300); e = await last(); ok(Math.round((e.end - e.start) / 6e4) === 20 && Math.abs((NOW - e.end) - 900e3) < 120000, 'Custom 20m with wake 15m ago saved'); await hide();
  // 7. Editing a saved sleep opens the same chip sheet
  const sid = e.id; await p.click('#nightBtn'); await p.click('#nightBtn'); await p.waitForTimeout(200); await goLog(); await p.click('#timeline li[data-id="' + sid + '"]'); await p.waitForSelector('[data-sd]');
  ok((await p.textContent('#sheet h2')) === 'Edit sleep' && !!(await p.$('[data-wk]')) && !(await p.$('#eStart')), 'edit opens the chip sheet (How long? / When did they wake up?), not date fields');
  ok(await p.$eval('[data-sd=custom]', (x) => x.classList.contains('on')) && (await p.inputValue('#sdIn')) === '20' && await p.$eval('[data-wk=pick]', (x) => x.classList.contains('on')), 'it starts from what was saved (Custom 20m, exact wake time)');
  const before = (await D()).entries.find((x) => x.id === sid); await p.click('#sSaveEdit'); await p.waitForTimeout(300); const same = (await D()).entries.find((x) => x.id === sid);
  ok(same.start === before.start && same.end === before.end, 'saving without changes leaves the times exactly as they were');
  await hide(); await p.click('#timeline li[data-id="' + sid + '"]'); await p.waitForSelector('[data-sd]'); await p.click('[data-sd="45"]'); await p.click('#sSaveEdit'); await p.waitForTimeout(300); const ch = (await D()).entries.find((x) => x.id === sid);
  ok(Math.round((ch.end - ch.start) / 6e4) === 45 && ch.end === before.end, 'changing the length keeps the wake-up time'); await hide(); await goHome();
  // 8. Woke up, then Asleep now: always a new entry, the gap is never counted
  await p.evaluate(() => { const d = window.__littledays.data; d.entries = d.entries.filter((x) => x.type !== 'sleep'); });
  await p.click('#bSleep'); await p.click('#sNow'); await p.waitForTimeout(300); await p.click('#bSleep'); await p.waitForTimeout(300); await hide();
  const first = (await D()).entries.filter((x) => x.type === 'sleep'); ok(first.length === 1 && first[0].end, 'first sleep ended');
  await p.waitForTimeout(1200); await p.click('#bSleep'); await p.click('#sNow'); await p.waitForTimeout(300); const two = (await D()).entries.filter((x) => x.type === 'sleep');
  ok(two.length === 2 && two.filter((x) => !x.end).length === 1 && two.find((x) => x.id === first[0].id).end === first[0].end, 'Asleep now after Woke up made a NEW sleep; the old one was not resumed'); await hide();
  await p.click('#bSleep'); await p.waitForTimeout(200);
  // ---- Reports wording, Last 24 hours fit, no wrapping chips ----
  await p.evaluate(() => document.querySelector('#scrim').classList.remove('on')); await hide();
  await p.click('nav [data-v=reports]'); await p.waitForTimeout(300);
  const l24 = await p.evaluate(() => { const g = document.querySelector('#r24'), tiles = [...g.children].map((t) => { const r = t.getBoundingClientRect(), v = t.querySelector('.v'); return { l: t.textContent.trim(), right: r.right, w: r.width, vr: v ? v.getBoundingClientRect().right : r.right, overflow: t.scrollWidth > t.clientWidth + 1 }; }); return { vw: innerWidth, gridRight: g.getBoundingClientRect().right, tiles, n: tiles.length }; });
  ok(l24.n === 4 && l24.gridRight <= l24.vw + 1 && l24.tiles.every((t) => t.right <= l24.vw + 1 && !t.overflow), 'Last 24 hours: 4 tiles fit the width with no overflow');
  await p.evaluate(() => { const d = window.__littledays.data, n = Date.now(); d.entries.push({ id: 'longsleep', type: 'sleep', start: n - 13 * 3600e3, end: n - 6e4, by: d.me, details: {} }); });
  await p.click('#nightBtn'); await p.click('#nightBtn'); await p.waitForTimeout(200);
  const long = await p.evaluate(() => { const t = [...document.querySelectorAll('#r24 .l24t')].find((x) => /Sleep/.test(x.textContent)); const v = t.querySelector('.v'); const r = v.getBoundingClientRect(), tr = t.getBoundingClientRect(); return { text: v.textContent.trim(), clip: v.scrollWidth > v.clientWidth + 1 || r.right > tr.right + 1 || tr.right > innerWidth + 1 }; });
  ok(/12h 5?4m|12h 5[0-9]m/.test(long.text) && !long.clip, 'a long Sleep value like 12h 54m fits in its tile: ' + long.text);
  await p.click('#moreRows [data-det=charts]'); await p.waitForTimeout(300);
  const rep = await p.evaluate(() => ({ legend: (document.querySelector('#chDiapers') && document.querySelector('#chDiapers').parentElement.querySelector('.legend') || {}).textContent, pump: (document.querySelector('#pumpTitle') || {}).textContent, poop: ((document.querySelector('#poopCard') || {}).innerText || ''), pee: /Pee/.test((document.querySelector('#chDiapers') && document.querySelector('#chDiapers').parentElement.querySelector('.legend') || { textContent: '' }).textContent) }));
  ok(/Wet/.test(rep.legend) && /Dirty/.test(rep.legend) && /Both/.test(rep.legend) && !rep.pee && !/Poop/.test(rep.legend), 'Reports diaper legend is Wet / Dirty / Both: ' + (rep.legend || '').trim());
  ok(/Colors logged/.test(rep.poop) && /Color on \d+ of \d+ dirty diaper/.test(rep.poop) && !/Poop details/.test(rep.poop) && !/Colors logged:/.test(rep.poop), 'Reports poop card is the summary plus Color on N of M, no dated list: ' + (rep.poop || ''));
  if (rep.pump) ok(/Pumped \((oz|ml)\) per day/.test(rep.pump), 'Pumped chart title includes the unit: ' + rep.pump);
  await p.click('#detailBack'); await p.waitForTimeout(200);
  const ov = await p.evaluate(() => { const vw = innerWidth, bad = []; document.querySelectorAll('#app .card, #r24, #r24 .l24t, #wkTable, #moreRows, #avgText').forEach((el) => { const r = el.getBoundingClientRect(); if (r.width < 2) return; if (r.right > vw + 2 || el.scrollWidth > el.clientWidth + 2) bad.push((el.id || el.className || el.tagName) + ' r=' + Math.round(r.right)); }); return bad; });
  ok(ov.length === 0, 'Reports and Today have no horizontal overflow: ' + ov.join(', '));
  await p.click('nav [data-v=today]').catch(() => {});
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs[0] : ''));
  console.log('\n' + (fails ? fails + ' FAILED' : 'all passed')); await b.close(); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('CRASH', e.message); process.exit(1); });
