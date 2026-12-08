// Browser check for large text (web-v48), in demo mode: a 393pt-wide iPhone with the root text scaled 100/115/135/141%, plus the real iOS
// Larger Text path (the -apple-system-body script, simulated), light + dark. On Today, Today's log, Reports, Family, the Feed/Diaper/Sleep/Medicine
// sheets and every kind of toast it checks: nothing runs off the screen, one-line things stay on one line, AA contrast (so a toast whose text is the
// same colour as its background fails), 44pt targets, and a toast is one compact row above the tab bar.
// Serve the repo root (python3 -m http.server 18599) and run: APP_URL=http://127.0.0.1:18599/index.html node tests/browser/largetext.e2e.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const MEASURE = (rootSels) => {
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] == null ? 1 : v[3] }; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break; } } let b = { r: 255, g: 255, b: 255, a: 1 }; if (!stack.length || stack[stack.length - 1].a < 0.99) b = parse(getComputedStyle(document.body).backgroundColor) || b; for (let i = stack.length - 1; i >= 0; i--) b = over(stack[i], b); return b; };
  const lines = (el) => { const tops = new Set(); const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.textContent.trim() || n.parentElement.closest('.sm')) continue; const r = document.createRange(); r.selectNodeContents(n); [...r.getClientRects()].filter((q) => q.width > 0).forEach((q) => tops.add(Math.round(q.top / 4))); } return tops.size; };
  const roots = rootSels.map((s) => document.querySelector(s)).filter(Boolean);
  const low = [], small = [], off = [], clipped = [], multi = [];
  roots.forEach((r) => {
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; const seen = new Set();
    while ((n = walker.nextNode())) { const t = n.textContent.trim(); if (!t) continue; const el = n.parentElement; if (!el || seen.has(el) || !vis(el) || el.closest('svg')) continue; seen.add(el);
      const cs = getComputedStyle(el); let fg = parse(cs.color); if (!fg || fg.a === 0 || (el.closest('button') && el.closest('button').disabled)) continue; const bg = bgOf(el); fg = over({ ...fg, a: fg.a * (+cs.opacity || 1) }, bg);
      const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const need = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
      if (ratio < need) low.push({ t: t.slice(0, 30), ratio: Math.round(ratio * 100) / 100, need }); }
    r.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,a,[role=button]').forEach((el) => { if (!vis(el)) return; const b = (el.closest('label.switch') || el).getBoundingClientRect(); /* a switch is tapped through its whole row */ if (b.height < 43.5 || b.width < 43.5) small.push({ t: (el.getAttribute('aria-label') || el.textContent || el.id).trim().slice(0, 24), w: Math.round(b.width), h: Math.round(b.height) }); });
    // nothing runs off the left or right edge of the phone (scrolling strips excluded)
    r.querySelectorAll('*').forEach((el) => { if (!vis(el) || el.closest('svg')) return; for (let e = el.parentElement; e && e !== r; e = e.parentElement) { const ox = getComputedStyle(e).overflowX; if (ox === 'auto' || ox === 'scroll') return; } const b = el.getBoundingClientRect(); if (b.right > innerWidth + 1 || b.left < -1) off.push({ el: (el.id || el.className || el.tagName).toString().slice(0, 30), l: Math.round(b.left), r: Math.round(b.right) }); });
    // text that is cut off (ellipsis or hidden) where it should show in full
    r.querySelectorAll('button,.tt,.tx,b,small,span,h2,h3,.muted,.daysum,.tmsg').forEach((el) => { if (!vis(el) || el.closest('svg') || el.classList.contains('sr')) return; const cs = getComputedStyle(el); if (cs.overflowX === 'auto' || el.closest('.suppChips')) return; if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && !el.matches('#hname,#hage')) clipped.push((el.id || el.className || el.textContent).toString().trim().slice(0, 30)); });
    // things that must stay on one line
    r.querySelectorAll('.hname,.hage,.banner .bt,.banner button,.act .tx b,.act .tx .ago,.act .tx small,.suppChip,.wk b,.wk .d,.wk.head span,.l24head h3,.l24head .muted,.l24t .v,.l24t .l,.logrow .tt b,.logrow .tt small,.toast.hasact .undo,.medBtn,.bigbtn b,.bigbtn small.ago,.due>span,.due small,.medrow .mtx b,.mcount .seg button,.mcount .msub,.who>label,.who>span,.mrow .go,.again>span,.again>b').forEach((el) => { if (vis(el) && lines(el) > 1) multi.push((el.id || el.className || el.textContent).toString().trim().slice(0, 30)); });
  });
  return { low, small, off, clipped, multi, pageFits: document.documentElement.scrollWidth <= innerWidth + 1 };
};

// the real iOS path: pretend to be an iPhone whose -apple-system-body is `bodyPx`, so the page's own Larger Text script runs
const iosInit = (bodyPx) => `(() => {
  const sup = CSS.supports.bind(CSS); CSS.supports = (a, b) => (a === 'font' && b === '-apple-system-body') ? true : sup(a, b);
  const gcs = window.getComputedStyle.bind(window); window.getComputedStyle = (el, ps) => { const cs = gcs(el, ps); if (el && el.style && el.parentElement === document.documentElement && el.textContent === 'x' && el.style.position === 'absolute') return new Proxy(cs, { get: (t, k) => k === 'fontSize' ? '${bodyPx}px' : (typeof t[k] === 'function' ? t[k].bind(t) : t[k]) }); return cs; };
})();`;

(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const cases = [['100%', 100], ['115%', 115], ['135%', 135], ['141%', 141], ['iOS Larger Text 135%', null, 23], ['iOS accessibility size (capped 24px)', null, 34]];
  for (const [name, pct, iosPx] of cases) for (const theme of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width: 393, height: 852 }, serviceWorkers: 'block', isMobile: true, hasTouch: true, ...(iosPx ? { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' } : {}) });
    const p = await ctx.newPage(); p.on('dialog', (d) => d.accept()); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await installClock(p); if (iosPx) await p.addInitScript(iosInit(iosPx));
    await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload();
    if (pct) await p.addStyleTag({ content: `html{font-size:${(17 * pct / 100).toFixed(2)}px !important}` });
    await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)'); await p.waitForTimeout(300);
    const rootPx = await p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    if (iosPx) ok(Math.abs(rootPx - Math.min(24, iosPx)) < 0.5, `${name}: the page's Larger Text script set the root to ${rootPx}px`);
    if (theme === 'dark') { await p.click('#nightBtn'); await p.waitForTimeout(200); }
    const tag = `${name} ${theme}`;
    const hideToast = () => p.evaluate(() => document.querySelector('#toast').classList.remove('on', 'hasact'));
    const check = async (label, roots) => {
      const m = await p.evaluate(MEASURE, roots);
      ok(!m.low.length, `${tag} ${label}: AA contrast${m.low.length ? ' ' + JSON.stringify(m.low.slice(0, 3)) : ''}`);
      ok(!m.small.length, `${tag} ${label}: 44pt targets${m.small.length ? ' ' + JSON.stringify(m.small.slice(0, 3)) : ''}`);
      ok(!m.off.length && m.pageFits, `${tag} ${label}: nothing runs off the screen${m.off.length ? ' ' + JSON.stringify(m.off.slice(0, 3)) : ''}`);
      ok(!m.clipped.length, `${tag} ${label}: no cut-off text${m.clipped.length ? ' ' + JSON.stringify(m.clipped.slice(0, 3)) : ''}`);
      ok(!m.multi.length, `${tag} ${label}: one-line items stay on one line${m.multi.length ? ' ' + JSON.stringify(m.multi.slice(0, 3)) : ''}`);
    };
    const toastCheck = async (label, wantText, maxLines, extraRow) => {
      await p.waitForTimeout(350);
      const t = await p.evaluate(() => { const e = document.querySelector('#toast'), r = e.getBoundingClientRect(), n = document.querySelector('nav').getBoundingClientRect(), m = e.querySelector('.tmsg') || e; const rg = document.createRange(); rg.selectNodeContents(m); const ls = new Set([...rg.getClientRects()].map((q) => Math.round(q.top / 4))).size; return { text: e.innerText.replace(/\s+/g, ' ').trim(), msgLines: ls, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, navTop: n.top, on: e.classList.contains('on'), vh: innerHeight, vw: innerWidth }; });
      ok(t.on && wantText.test(t.text), `${tag} toast "${label}" shows its message: ${t.text}`);
      ok(t.msgLines <= maxLines && t.h <= (extraRow ? 112 : 64) + 28 * (maxLines - 1), `${tag} toast "${label}" is compact: ${Math.round(t.h)}px, ${t.msgLines} line(s)`);
      ok(t.left >= 0 && t.right <= t.vw && t.bottom <= t.navTop + 1 && t.top >= 0, `${tag} toast "${label}" sits on screen above the tab bar`);
      await check(`toast "${label}"`, ['#toast']);
    };
    // ---- Today ----
    await check('Today', ['.view.on', 'nav', '#whoBar']);
    await p.click('#cnt24'); await p.waitForTimeout(150); await check('Today, Last 24h', ['.view.on', 'nav', '#whoBar']); await p.click('#cntToday'); await p.waitForTimeout(150);
    // sleep: start then wake-up (the screenshot Jamie sent)
    await p.click('#bSleep'); await p.waitForTimeout(200);
    if (await p.isVisible('#sheet .grab')) { await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelector('#scrim').classList.remove('on')); }
    await p.evaluate(() => { const d = window.__littledays.data; if (!d.entries.some((e) => e.type === 'sleep' && !e.end)) d.entries.push({ id: 'zz1', type: 'sleep', start: Date.now() - 30 * 6e4, end: null, by: d.me, details: {} }); });
    await p.click('nav [data-v=reports]'); await p.click('nav [data-v=today]'); await p.waitForTimeout(200);
    await check('Today while asleep', ['.view.on', 'nav']);
    await p.click('#bSleep'); await toastCheck('Good morning', /Good morning! Slept 30m/, 2);
    ok(await p.$eval('#undoBtn', (u) => { const r = u.getBoundingClientRect(), t = document.querySelector('#toast .tmsg').getBoundingClientRect(); return r.left >= t.right - 1; }), `${tag} Undo sits to the right of the message`);
    await p.click('#undoBtn'); await hideToast();
    await p.waitForTimeout(150); ok(/Just woke up|Awake|Asleep|Just fell asleep/.test(await p.textContent('#sSleep')), `${tag} Sleep button subtitle: ${(await p.textContent('#sSleep')).trim()}`);
    // diaper toast, with the second button
    await p.click('#bDiaper'); await p.waitForTimeout(250); await check('Diaper sheet', ['#sheet']);
    await p.click('.dbtn[data-k=poop]'); await toastCheck('Dirty diaper', /Dirty diaper.*Color or note.*Undo/, 2, true); await hideToast();
    await p.click('#bDiaper'); await p.click('.dbtn[data-k=pee]'); await toastCheck('Wet diaper', /Wet diaper/, 2); await hideToast();
    // feed sheet + feed toast (Bottle, one tap)
    await p.click('#bFeed'); await p.waitForTimeout(250); await check('Feed sheet', ['#sheet']);
    // web-v51: sides shown by default on the Breast tab (even 3-column chips, Start on hint, Hide sides link), the timer, and the Hide sides toast
    ok(await p.$$eval('[data-bs]', (a) => a.length === 3 && a.every((x) => Math.abs(x.getBoundingClientRect().width - a[0].getBoundingClientRect().width) < 2 && x.getBoundingClientRect().height >= 43.5)) && /Start on (Left|Right)/.test(await p.textContent('#sheet .sideHead')) && await p.isVisible('#hideSidesB'), `${tag} Breast sheet: even 44pt Left/Right/Both, "Start on" hint, Hide sides link`);
    await p.click('#fTimer'); await p.waitForSelector('#tmT'); await p.waitForTimeout(250); await check('Nursing timer with sides', ['#sheet']);
    ok(await p.isVisible('.side[data-s=L]') && await p.isVisible('#hideSidesT') && /Start on/.test(await p.textContent('#sheet')), `${tag} timer: L/R, Start on hint, Hide sides link`);
    await p.click('#fCancel'); await p.waitForTimeout(250); await p.evaluate(() => document.querySelector('#scrim').classList.remove('on'));
    await p.click('#bFeed'); await p.waitForSelector('#hideSidesB'); await p.click('#hideSidesB'); await toastCheck('Sides hidden', /Sides hidden for this baby.*Undo/, 2); await check('Breast sheet, sides hidden', ['#sheet']);
    ok(!(await p.$('[data-bs]')), `${tag} Hide sides removes the chips`); await p.click('#undoBtn'); await p.waitForTimeout(300); ok(!!(await p.$('[data-bs]')), `${tag} Undo brings the sides back`); await hideToast();
    await p.evaluate(() => document.querySelector('#scrim').classList.remove('on'));
    await p.click('nav [data-v=family]'); await p.waitForTimeout(300); await p.evaluate(() => document.querySelector('#trackSideOn').scrollIntoView({ block: 'center' })); await p.waitForTimeout(150);
    await check('Family settings, Track nursing side', ['.view.on', '#trackSideHint']);
    ok(await p.$eval('#trackSideOn', (c) => c.checked && c.closest('label').getBoundingClientRect().height >= 43.5), `${tag} Settings: Track nursing side is on by default and its row is 44pt`);
    await p.click('nav [data-v=today]'); await p.waitForTimeout(200);
    const bottleTab = await p.$('#sheet [data-ft=bottle], #sheet [data-tab=bottle]'); if (bottleTab) { await bottleTab.click(); await p.waitForTimeout(200); await check('Bottle sheet', ['#sheet']); }
    await p.evaluate(() => { document.querySelector('#scrim').classList.remove('on'); });
    // medicine sheet + toast
    await p.click('#medRow'); await p.waitForTimeout(250); await check('Meds & supplements sheet', ['#sheet']); await p.click('#sheet #addMed'); await p.waitForTimeout(250); await check('Medicine sheet', ['#sheet']);
    await p.evaluate(() => { document.querySelector('#scrim').classList.remove('on'); });
    // the longest real messages (feed, nursing, pump, medicine with dose, supplement)
    for (const [label, msg, re, ml] of [['Bottle', 'Nice, logged · 4.5 oz at 3:00 PM 🍼', /4\.5 oz/], ['Medicine', 'Nice, logged · Acetaminophen · 2.5 ml at 3:00 PM 💊', /Acetaminophen/, 3], ['Pump', 'Nice, logged · Pumped 4.5 oz 🧴', /Pumped/], ['Sleep', 'Nice, logged · 1h 15m of sleep 🌙', /1h 15m/]]) {
      await p.evaluate((m) => window.__littledays.savedUndo(m, () => {}), msg); await toastCheck(label, re, ml || 2); await hideToast();
    }
    await p.evaluate(() => window.__littledays.toast('Undone')); await toastCheck('Undone', /Undone/, 1); await hideToast();
    // ---- other screens ----
    await p.click('#prevDay'); await p.waitForTimeout(250); await check("Today's log, yesterday", ['#dayLog', 'nav']); await p.click('#nextDay'); await p.waitForTimeout(150);
    await p.click('nav [data-v=reports]'); await p.waitForTimeout(300); await check('Reports', ['.view.on', 'nav']);
    await p.click('nav [data-v=family]'); await p.waitForTimeout(300); await check('Family', ['.view.on', 'nav']);
    ok(!errs.length, `${tag}: no page errors${errs.length ? ' ' + errs[0] : ''}`);
    await ctx.close();
  }
  await b.close();
  console.log(fails ? `\n${fails} FAILED` : '\nall passed'); process.exit(fails ? 1 : 0);
})();
