// Browser check for web-v46 simplified Today + Reports, in demo mode (no account, no network). Serve the repo root (python3 -m http.server 18599) and run:
// APP_URL=http://127.0.0.1:18599/index.html node tests/browser/simplify.e2e.cjs   (PLAYWRIGHT=/path/to/playwright, CHROME=/usr/bin/google-chrome if needed)
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

// AA contrast (4.5, or 3 for large text), 44pt targets, and no wrap/overflow, measured on whatever is on screen in the active view + tab bar
const MEASURE = () => {
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] == null ? 1 : v[3] }; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break; } } let b = { r: 255, g: 255, b: 255, a: 1 }; if (!stack.length || stack[stack.length - 1].a < 0.99) { const bd = parse(getComputedStyle(document.body).backgroundColor); if (bd && bd.a > 0.99) b = bd; } for (let i = stack.length - 1; i >= 0; i--) b = over(stack[i], b); return b; };
  const roots = [document.querySelector('.view.on'), document.querySelector('nav')].filter(Boolean);
  const low = [], small = [], wrap = [];
  roots.forEach((r) => {
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; const seen = new Set();
    while ((n = walker.nextNode())) { const t = n.textContent.trim(); if (!t) continue; const el = n.parentElement; if (!el || seen.has(el) || !vis(el) || el.closest('svg')) continue; seen.add(el);
      const cs = getComputedStyle(el); let fg = parse(cs.color); if (!fg || fg.a === 0 || (el.closest('button') && el.closest('button').disabled)) continue; const bg = bgOf(el); fg = over({ ...fg, a: fg.a * (+cs.opacity || 1) }, bg);
      const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const need = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
      if (ratio < need) low.push({ t: t.slice(0, 30), ratio: Math.round(ratio * 100) / 100, need }); }
    r.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,a,[role=button]').forEach((el) => { if (!vis(el)) return; const b = el.getBoundingClientRect(); if (b.height < 43.5 || b.width < 43.5) small.push({ t: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 24), w: Math.round(b.width), h: Math.round(b.height) }); });
    r.querySelectorAll('button,.tt,.tx,b,small,span,h2,h3,.muted,.daysum').forEach((el) => { if (!vis(el)) return; if (getComputedStyle(el).overflowX === 'auto' || el.closest('.suppChips')) return; if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) wrap.push({ t: el.textContent.trim().slice(0, 24), sw: el.scrollWidth, cw: el.clientWidth }); });
  });
  const page = document.documentElement.scrollWidth <= innerWidth + 1;
  const tiles = [...document.querySelectorAll('#r24 > *')].filter(vis).map((k) => k.getBoundingClientRect());
  const tops = new Set(tiles.map((b) => Math.round(b.top / 6)));
  return { low, small, wrap, pageFits: page, tiles: tiles.length, tilesOneRow: tops.size <= 1, tilesEven: tiles.length < 2 || Math.max(...tiles.map((b) => b.width)) - Math.min(...tiles.map((b) => b.width)) <= 2 };
};

(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('dialog', (d) => d.accept()); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await installClock(p);
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)'); await p.waitForTimeout(400);
  const txt = (s) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, s);
  const tab = (v) => p.click(`nav [data-v=${v}]`);
  const D = () => p.evaluate(() => window.__littledays.data);

  // ---- Today: 3 big buttons with last-time inside ----
  ok((await p.$$('#v-today .acts .act')).length === 3, 'Today has exactly 3 big buttons');
  ok(/ago/.test(await txt('#sFeed')) && /ago/.test(await txt('#sDiaper')), 'Feed and Diaper buttons show how long ago: ' + await txt('#sFeed') + ' / ' + await txt('#sDiaper'));
  ok(/^(Asleep|Awake) \d+h? ?\d*m?|Tap to log|ago/.test(await txt('#sSleep')) && /(\d+h \d+m|\d+m)/.test(await txt('#sSleep')), 'Sleep button shows a 45m / 1h 15m style duration: ' + await txt('#sSleep'));
  ok(!/\d+ ?(min|mins|hr|hrs)\b/.test(await txt('#v-today')), 'no "min"/"hr" durations on Today');
  ok(await p.isVisible('#addMed') && await p.isVisible('#logRow'), 'Medicine row and Today’s log row are visible');
  ok(/Latest: .+\d:\d\d [AP]M/.test(await txt('#logLatest')), 'Today’s log shows a Latest line: ' + await txt('#logLatest'));
  const todayText = await txt('#v-today');
  ok(!/Today so far|Last 24 hours|Glance|Day \d+|Typical at day|Same bottle again|Logging as/i.test(todayText), 'removed from Today: Today so far, Last 24h, Glance, Day N, Typical, Same bottle again, Logging as');
  ok(!(await p.$('#gSleep')) && !(await p.$('#goals')) && !(await p.$('#typical')) && !(await p.$('#todaySoFar')), 'old Glance / Today-so-far / typical elements are gone');
  ok(await p.isVisible('#micBtn, #mic, [aria-label*="oice" i]') && await p.isVisible('#nightBtn'), 'mic and night mode stay in the header');
  // feed reminder is small text only when the alarm is on
  const due0 = await p.evaluate(() => !document.querySelector('#feedDue').classList.contains('hidden'));
  ok(due0 ? /Next feed/.test(await txt('#feedDue')) : true, 'feed reminder line: ' + (due0 ? await txt('#feedDue') : 'hidden (alarm off)'));

  // ---- Today's log screen ----
  await p.click('#logRow'); await p.waitForSelector('#v-log.on');
  ok(/Today/.test(await txt('#dayTitle')) && /\d+ feeds? · \d+ wet · \d+ dirty/.test(await txt('#daySum')), 'log shows a day summary line: ' + await txt('#daySum'));
  ok(!/Day \d+ of life/.test(await txt('#v-log')), 'Today’s log header does not repeat Day N of life');
  ok(/weeks old|days old|months old/.test(await txt('#hage')), 'age stays in the header: ' + await txt('#hage'));
  ok((await p.$$('#timeline li')).length > 3, 'log lists the day’s entries');
  ok(await p.$eval('#nextDay', (n) => n.disabled || n.getAttribute('aria-disabled') === 'true'), 'next-day arrow is disabled on today');
  await p.click('#prevDay'); await p.waitForTimeout(300);
  ok(!/^Today$/.test(await txt('#dayTitle')) && !!(await txt('#daySum')), 'previous-day arrow moves to yesterday: ' + await txt('#dayTitle') + ' · ' + await txt('#daySum'));
  await p.click('#nextDay'); await p.waitForTimeout(200);
  await p.click('#logBack'); await p.waitForSelector('#v-today.on');

  // ---- Bottle tab has Same bottle again; Family has Logging as ----
  await p.evaluate(() => { const d = window.__littledays.data; d.entries.forEach((e) => { if (!e.end) e.end = Date.now(); }); });
  await p.click('#bFeed'); await p.click('[data-t=bottle]'); await p.waitForSelector('[data-ba]');
  ok(/Same bottle again/i.test(await txt('#sheet')), 'Same bottle again lives in the Bottle tab');
  await p.evaluate(() => { document.querySelector('#scrim').classList.remove('on'); });
  await tab('family'); await p.waitForTimeout(300);
  ok(await p.isVisible('#whoBar') && /Logging as/i.test(await txt('#whoBar')), 'Logging as bar lives on Family: ' + await txt('#whoBar'));
  ok(!(await p.isVisible('#syncNote')), 'no offline note while online/demo');
  await tab('today');

  // ---- Reports C ----
  await tab('reports'); await p.waitForTimeout(400);
  const tiles = await p.$$eval('#r24 > *', (a) => a.map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
  ok(tiles.length === 4 && /Feeds/.test(tiles[0]) && /Wet/.test(tiles[1]) && /Dirty/.test(tiles[2]) && /Sleep/.test(tiles[3]), 'Last 24 hours is a row of 4: ' + tiles.join(' | '));
  ok(/\d+h \d+m|\d+m/.test(tiles[3]), 'Sleep tile uses 1h 15m format: ' + tiles[3]);
  const rows = await p.$$eval('#wkTable .wk', (a) => a.map((x) => ({ t: x.innerText.replace(/\s+/g, ' ').trim(), today: x.classList.contains('today') || x.classList.contains('on') || x.getAttribute('aria-current') === 'date' })));
  ok(rows.length === 7, '7-day table has 7 rows');
  ok(/^Today/.test(rows[0].t) && rows[0].today && rows.slice(1).every((r) => !r.today), 'today is first and highlighted');
  ok(rows.every((r) => /\d/.test(r.t)), 'every day shows counts: ' + rows[1].t);
  ok((await p.$$eval('.wk.head span', (a) => a.map((x) => x.textContent.trim()).join())) === ',Feeds,Wet,Dirty,Sleep', 'table columns are Feeds / Wet / Dirty / Sleep');
  const y = await p.$$('#wkTable .wk'); await y[2].click(); await p.waitForSelector('#v-log.on');
  ok(!/^Today$/.test(await txt('#dayTitle')), 'tapping a day opens that day’s log: ' + await txt('#dayTitle') + ' · ' + await txt('#daySum'));
  await p.click('#logBack'); await p.waitForSelector('#v-reports.on');
  // pediatrician card sits right under the table
  const order = await p.evaluate(() => { const y = (s) => document.querySelector(s).getBoundingClientRect().top; return y('#wkTable') < y('#docBtn') && y('#docBtn') < y('#moreRows'); });
  ok(order && await p.isVisible('#docBtn') && await p.isVisible('#copySum') && await p.isVisible('#csvBtn'), 'pediatrician card (Print/share, Copy, CSV) is right under the table');
  const rowsTxt = await p.$$eval('#moreRows .sumrow', (a) => a.map((x) => x.dataset.det + ': ' + x.innerText.replace(/\s+/g, ' ').trim()));
  ok(['charts', 'colors', 'growth'].every((k) => rowsTxt.some((r) => r.startsWith(k))), 'compact rows for charts / colors / growth: ' + rowsTxt.join(' || '));
  ok(rowsTxt.some((r) => /Bottle/.test(r)) && rowsTxt.some((r) => /Nursing/.test(r)) && rowsTxt.some((r) => /Pumped/.test(r)), 'Bottle, Nursing and Pumped total rows are present (demo has all three)');
  // nothing lost: each detail screen holds its charts
  const detail = async (k, sel) => { await p.click(`#moreRows [data-det=${k}]`); await p.waitForSelector('#v-detail.on'); const v = await p.isVisible(sel); await p.click('#detailBack'); await p.waitForSelector('#v-reports.on'); return v; };
  ok(await detail('charts', '#feedsCard') && await detail('charts', '#diapersCard') && await detail('charts', '#sleepCard'), 'charts detail keeps feeds, diapers and sleep per-day charts');
  ok(await detail('colors', '#poopCard'), 'colors detail keeps the colors card');
  ok(await detail('growth', '#growthCard'), 'growth detail keeps the growth card');
  const totalsRow = rowsTxt.find((r) => /Bottle/.test(r)); await p.click('#moreRows .sumrow >> nth=1'); await p.waitForSelector('#v-detail.on');
  ok(/\d/.test(await txt('#detTotals')), 'a totals row opens its details: ' + (await txt('#detTotals')).slice(0, 80)); await p.click('#detailBack');
  // copy summary / CSV still work
  await p.evaluate(() => { window.__copied = null; try { navigator.clipboard.writeText = (t) => { window.__copied = t; return Promise.resolve(); }; } catch (e) {} });
  await p.click('#copySum'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !!window.__copied || document.querySelector('#toast').classList.contains('on')), 'Copy summary responds');

  // ---- Audit: contrast, 44pt, no wrap/overflow; 390 and 375, light and dark ----
  for (const vp of [[390, 844], [375, 667]]) for (const theme of ['light', 'night']) {
    await p.setViewportSize({ width: vp[0], height: vp[1] });
    if ((theme === 'night') !== await p.evaluate(() => document.body.classList.contains('night'))) await p.click('#nightBtn');
    for (const v of ['today', 'reports', 'log', 'detail']) {
      await tab('today'); await p.waitForTimeout(100);
      if (v === 'reports') await tab('reports'); if (v === 'log') await p.click('#logRow');
      if (v === 'detail') { await tab('reports'); await p.click('#moreRows [data-det=charts]'); }
      await p.waitForTimeout(300);
      const m = await p.evaluate(MEASURE); const tag = `${vp[0]} ${theme} ${v}`;
      ok(m.low.length === 0, `${tag}: AA contrast` + (m.low.length ? ' ' + JSON.stringify(m.low.slice(0, 4)) : ''));
      ok(m.small.length === 0, `${tag}: 44pt targets` + (m.small.length ? ' ' + JSON.stringify(m.small.slice(0, 4)) : ''));
      ok(m.wrap.length === 0 && m.pageFits, `${tag}: no overflow` + (m.wrap.length ? ' ' + JSON.stringify(m.wrap.slice(0, 4)) : ''));
      if (v === 'reports') ok(m.tiles === 4 && m.tilesOneRow && m.tilesEven, `${tag}: Last 24 hours tiles are one even row of 4`);
    }
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs[0] : ''));
  await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();
