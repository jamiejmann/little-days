// Browser check for web-v49 Today (Jess's pick, D2) + web-v46 Reports, in demo mode (no account, no network). Serve the repo root (python3 -m http.server 18599) and run:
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
  const roots = [document.querySelector('#scrim.on #sheet') || document.querySelector('.view.on'), document.querySelector('#scrim.on') ? null : document.querySelector('nav'), document.querySelector('#whoBar:not(.hidden)')].filter(Boolean);
  const low = [], small = [], wrap = [];
  roots.forEach((r) => {
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; const seen = new Set();
    while ((n = walker.nextNode())) { const t = n.textContent.trim(); if (!t) continue; const el = n.parentElement; if (!el || seen.has(el) || !vis(el) || el.closest('svg')) continue; seen.add(el);
      const cs = getComputedStyle(el); let fg = parse(cs.color); if (!fg || fg.a === 0 || (el.closest('button') && el.closest('button').disabled)) continue; const bg = bgOf(el); fg = over({ ...fg, a: fg.a * (+cs.opacity || 1) }, bg);
      const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const need = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
      if (ratio < need) low.push({ t: t.slice(0, 30), ratio: Math.round(ratio * 100) / 100, need }); }
    r.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,a,[role=button]').forEach((el) => { if (!vis(el)) return; const b = (el.closest('label.switch') || el).getBoundingClientRect(); /* a switch is tapped through its whole row */ if (b.height < 43.5 || b.width < 43.5) small.push({ t: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 24), w: Math.round(b.width), h: Math.round(b.height) }); });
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

  // ---- web-v49 Today (Jess's pick, D2): 3 side-by-side buttons with last times ----
  ok((await p.$$('#v-today .big .bigbtn')).length === 3, 'Today has exactly 3 big buttons, side by side');
  const bw = await p.$$eval('#v-today .big .bigbtn', (a) => a.map((x) => x.getBoundingClientRect()));
  ok(new Set(bw.map((r) => Math.round(r.top))).size === 1 && Math.max(...bw.map((r) => r.width)) - Math.min(...bw.map((r) => r.width)) <= 1, 'the 3 buttons are one even row');
  ok(/ago/.test(await txt('#sFeed')) && /ago/.test(await txt('#sDiaper')), 'Feed and Diaper buttons show how long ago: ' + await txt('#sFeed') + ' / ' + await txt('#sDiaper'));
  ok(/^(Asleep|Awake) \d+h? ?\d*m?|Tap to log|ago/.test(await txt('#sSleep')) && /(\d+h \d+m|\d+m)/.test(await txt('#sSleep')), 'Sleep button shows a 45m / 1h 15m style duration: ' + await txt('#sSleep'));
  ok(!/\d+ ?(min|mins|hr|hrs)\b/.test(await txt('#v-today')), 'no "min"/"hr" durations on Today');
  ok(!/\d+:\d\d · /.test(await txt('#v-today .big')), 'no mm:ss timers on the buttons');
  ok(await p.isVisible('#medRow') && /Meds & supplements/.test(await txt('#medRow')) && /\d+ of \d+ given today/.test(await txt('#medRow')), 'Meds & supplements row: ' + await txt('#medRow'));
  ok(await p.isVisible('#todayAgain') && /Same bottle again/.test(await txt('#todayAgain')), 'Same bottle again is on Today: ' + await txt('#todayAgain'));
  const todayText = await txt('#v-today');
  ok(!/Today so far|Last 24 hours|Glance|Day \d+|Typical at day/i.test(todayText), 'not on Today: separate Today so far / Last 24 hours cards, glance row, Day N, typical');
  ok(!(await p.$('#gSleep')) && !(await p.$('.glance')) && !(await p.$('#l24card')) && !(await p.$('#goalsCard')) && !(await p.$('#suppChips')) && !(await p.$('#logRow')), 'old glance / count cards / supplement chips / log row are gone');
  ok(await p.isVisible('#micBtn, #mic, [aria-label*="oice" i]') && await p.isVisible('#nightBtn'), 'mic and night mode stay in the header');
  const due0 = await p.evaluate(() => !document.querySelector('#feedDue').classList.contains('hidden'));
  ok(due0 && /Next feed in \d/.test(await txt('#feedDue')) && await p.evaluate(() => document.querySelector('#feedDue').getBoundingClientRect().bottom <= document.querySelector('#bFeed').getBoundingClientRect().top), 'next-feed bar sits above the buttons: ' + (due0 ? await txt('#feedDue') : 'hidden'));

  // ---- Today / Last 24h toggle card ----
  const seg = await p.$$eval('#countCard [role=tab]', (a) => a.map((x) => ({ t: x.textContent.trim(), w: Math.round(x.getBoundingClientRect().width), h: x.getBoundingClientRect().height, sel: x.getAttribute('aria-selected') })));
  ok(seg.length === 2 && seg[0].t === 'Today' && seg[1].t === 'Last 24h' && seg[0].sel === 'true' && seg[1].sel === 'false', 'toggle: Today | Last 24h, Today selected by default');
  ok(Math.abs(seg[0].w - seg[1].w) <= 1 && seg.every((x) => x.h >= 44), 'toggle segments are equal width and 44pt: ' + seg.map((x) => x.w + 'x' + Math.round(x.h)).join(' / '));
  const grid = async () => p.$$eval('#cntGrid .l24t', (a) => a.map((x) => ({ t: x.innerText.replace(/\s+/g, ' ').trim(), r: x.getBoundingClientRect() })).map((x) => ({ t: x.t, top: Math.round(x.r.top), w: Math.round(x.r.width) })));
  const gT = await grid();
  ok(gT.length === 4 && /Feeds/.test(gT[0].t) && /Wet/.test(gT[1].t) && /Dirty/.test(gT[2].t) && /Sleep/.test(gT[3].t), 'Today tiles: ' + gT.map((x) => x.t).join(' | '));
  ok(new Set(gT.map((x) => x.top)).size === 2 && Math.max(...gT.map((x) => x.w)) - Math.min(...gT.map((x) => x.w)) <= 1, 'tiles are an even 2x2 grid');
  ok(!(await p.isVisible('#cntSub')), 'no "since…" subtitle while Today is selected');
  const dl = await D(); const sum = await txt('#daySum');
  await p.click('#cnt24'); await p.waitForTimeout(200);
  const g24 = await grid();
  ok(g24.map((x) => x.t.replace(/[\d]+h ?\d*m?|\d+m|\d+|—/g, '#')).join() === gT.map((x) => x.t.replace(/[\d]+h ?\d*m?|\d+m|\d+|—/g, '#')).join(), 'Last 24h shows the same tile set: ' + g24.map((x) => x.t).join(' | '));
  ok(await p.isVisible('#cntSub') && /^since \d+:\d\d [AP]M yesterday$/.test(await txt('#cntSub')), 'Last 24h subtitle: ' + await txt('#cntSub'));
  ok(await p.$eval('#cnt24', (x) => x.getAttribute('aria-selected') === 'true') && await p.$eval('#cntToday', (x) => x.getAttribute('aria-selected') === 'false'), 'aria-selected follows the toggle');
  ok(/\d+h \d+m|\d+m/.test(g24[3].t), 'Sleep uses 1h 15m format: ' + g24[3].t);
  const r24 = await p.evaluate(() => { const n = Date.now(), d = window.__littledays.data; return d.entries.filter((e) => e.type === 'feed' && e.start >= n - 864e5 && e.start < n).length; });
  ok(new RegExp('^\\D*' + r24 + '\\b').test(g24[0].t.replace(/Feeds ?/, '')) || g24[0].t.includes(String(r24)), 'Last 24h feeds match the data: ' + r24);
  await p.click('#cntToday'); await p.waitForTimeout(150);
  ok(!(await p.isVisible('#cntSub')), 'back to Today hides the subtitle');

  // ---- the day's log is right on Today ----
  ok(/Today/.test(await txt('#dayTitle')) && (await p.$$('#timeline li')).length > 3, 'Today shows the day log inline: ' + (await p.$$('#timeline li')).length + ' entries');
  ok(!(await p.isVisible('#daySum')), 'no duplicate summary line under Today (the counts card has it)');
  ok(/weeks old|days old|months old/.test(await txt('#hage')) && !/Day \d+/.test(await txt('header')), 'age stays in the header, no Day N: ' + await txt('#hage'));
  ok(await p.$eval('#nextDay', (n) => n.disabled || n.getAttribute('aria-disabled') === 'true'), 'next-day arrow is disabled on today');
  await p.click('#prevDay'); await p.waitForTimeout(300);
  ok(!/^Today$/.test(await txt('#dayTitle')) && /\d+ feeds? · \d+ wet · \d+ dirty/.test(await txt('#daySum')), 'previous-day arrow moves to yesterday with its summary: ' + await txt('#dayTitle') + ' · ' + await txt('#daySum'));
  await p.click('#nextDay'); await p.waitForTimeout(200);

  // ---- Meds & supplements sheet ----
  await p.click('#medRow'); await p.waitForTimeout(300);
  const mrows = await p.$$eval('#sheet .mrow', (a) => a.map((x) => ({ t: x.innerText.replace(/\s+/g, ' ').trim(), h: x.getBoundingClientRect().height, w: x.getBoundingClientRect().width, done: x.classList.contains('done') })));
  ok(mrows.length >= 2 && mrows.every((x) => x.h >= 64 && x.w >= 300), 'Meds sheet has big full-width rows: ' + mrows.map((x) => x.t).join(' | '));
  ok(mrows.some((x) => x.done && /Given \d+:\d\d [AP]M · \w+/.test(x.t)), 'given rows say when and who');
  ok(await p.isVisible('#sheet #addMed'), '+ Other medicine is in the sheet');
  const nyt = mrows.findIndex((x) => /Not yet today/.test(x.t));
  if (nyt >= 0) {
    const n0 = (await D()).entries.length; await p.click('#sheet .mrow .go[data-ms]'); await p.waitForTimeout(400);
    ok((await D()).entries.length === n0 + 1 && /Nice, logged/.test(await txt('#toast')), 'one tap on a not-yet row logs it: ' + await txt('#toast'));
    ok(/(\d+) of \1 given today/.test(await txt('#medRow')), 'Meds row updates: ' + await txt('#medRow'));
    await p.click('#toast .undo'); await p.waitForTimeout(300);
  }
  await p.click('#medRow'); await p.waitForTimeout(200); await p.click('#sheet #addMed'); await p.waitForSelector('#mName');
  ok(true, 'Other medicine opens the medicine sheet');
  await p.evaluate(() => { document.querySelector('#scrim').classList.remove('on'); });

  // ---- Same bottle again on Today logs one tap ----
  { const n0 = (await D()).entries.length; await p.click('#todayAgain'); await p.waitForTimeout(300);
    ok((await D()).entries.length === n0 + 1 && /Nice, logged/.test(await txt('#toast')), 'Same bottle again logs a bottle in one tap'); await p.click('#toast .undo'); await p.waitForTimeout(300); }

  // ---- Logging as: one line under the header only with more than one caregiver ----
  const who = await p.evaluate(() => { const w = document.querySelector('#whoBar'), h = document.querySelector('header').getBoundingClientRect(), r = w.getBoundingClientRect(), s = document.querySelector('#whoSel'); return { vis: !w.classList.contains('hidden') && r.height > 0, below: r.top >= h.bottom - 1, oneLine: r.height < 60, selH: s ? s.getBoundingClientRect().height : 0, opts: s ? s.options.length : 0, card: getComputedStyle(w).backgroundColor }; });
  ok(who.vis && who.below && who.oneLine && who.selH >= 44 && who.opts > 1, 'Logging as is one compact line under the header with a 44pt select: ' + JSON.stringify(who));
  ok(/rgba\(0, 0, 0, 0\)|transparent/.test(who.card), 'no extra card behind Logging as');
  await p.selectOption('#whoSel', { index: 1 }); await p.waitForTimeout(200);
  const who2 = (await D()).people[1];
  { const n0 = (await D()).entries.length; await p.click('#bDiaper'); await p.click('.dbtn[data-k=pee]'); await p.waitForTimeout(300);
    const e = (await D()).entries.slice(-1)[0]; ok((await D()).entries.length === n0 + 1 && e.by === who2.id, 'a new entry records the chosen caregiver: ' + who2.name); }
  ok(await p.evaluate(() => (window.__littledays.data.entries || []).every((e) => !!e.by)), 'every entry records who logged it');
  // long names truncate
  await p.evaluate(() => { const d = window.__littledays.data; d.people[1].name = 'Grandma Josephine-Alexandra Montgomery-Smythe'; }); await p.click('#nightBtn'); await p.click('#nightBtn'); await p.waitForTimeout(200);
  const tr = await p.evaluate(() => { const s = document.querySelector('#whoSel'), w = document.querySelector('#whoBar'); return { sw: document.documentElement.scrollWidth, iw: innerWidth, wr: w.getBoundingClientRect().right, h: w.getBoundingClientRect().height, to: getComputedStyle(s).textOverflow }; });
  ok(tr.sw <= tr.iw + 1 && tr.wr <= tr.iw && tr.h < 60 && tr.to === 'ellipsis', 'a long caregiver name truncates on one line: ' + JSON.stringify(tr));
  // one caregiver: hidden, and entries are still tagged with that caregiver
  await p.evaluate(() => { const d = window.__littledays.data; d.people = d.people.slice(0, 1); d.me = 'not-a-person'; }); await p.click('#nightBtn'); await p.click('#nightBtn'); await p.waitForTimeout(200);
  ok(!(await p.isVisible('#whoBar')), 'with one caregiver, Logging as is hidden');
  { await p.click('#bDiaper'); await p.click('.dbtn[data-k=pee]'); await p.waitForTimeout(300);
    const d = await D(), e = d.entries.slice(-1)[0]; ok(e.by === d.people[0].id, 'with one caregiver, the entry is tagged with that caregiver automatically: ' + d.people[0].name); }
  await tab('family'); await p.waitForTimeout(300);
  ok(!(await p.isVisible('#whoBar')), 'Logging as is not repeated on Family');
  ok(!(await p.isVisible('#syncNote')), 'no offline note while online/demo');
  await tab('today');
  // restore the demo
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)'); await p.waitForTimeout(400);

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
  const y = await p.$$('#wkTable .wk'); await y[2].click(); await p.waitForSelector('#v-today.on'); await p.waitForTimeout(200);
  ok(!/^Today$/.test(await txt('#dayTitle')) && await p.isVisible('#logBack'), 'tapping a day opens that day’s log on Today: ' + await txt('#dayTitle') + ' · ' + await txt('#daySum'));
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
    for (const v of ['today', 'today24', 'meds', 'reports', 'detail', 'family']) {
      await tab('today'); await p.waitForTimeout(100);
      if (v === 'reports') await tab('reports'); if (v === 'today24') await p.click('#cnt24'); if (v === 'family') await tab('family'); if (v === 'meds') await p.click('#medRow');
      if (v === 'detail') { await tab('reports'); await p.click('#moreRows [data-det=charts]'); }
      await p.waitForTimeout(300);
      const m = await p.evaluate(MEASURE); if (v === 'meds') await p.evaluate(() => document.querySelector('#scrim').classList.remove('on')); if (v === 'today24') await p.click('#cntToday'); const tag = `${vp[0]} ${theme} ${v}`;
      ok(m.low.length === 0, `${tag}: AA contrast` + (m.low.length ? ' ' + JSON.stringify(m.low.slice(0, 4)) : ''));
      ok(m.small.length === 0, `${tag}: 44pt targets` + (m.small.length ? ' ' + JSON.stringify(m.small.slice(0, 4)) : ''));
      ok(m.wrap.length === 0 && m.pageFits, `${tag}: no overflow` + (m.wrap.length ? ' ' + JSON.stringify(m.wrap.slice(0, 4)) : ''));
      if (v === 'reports') ok(m.tiles === 4 && m.tilesOneRow && m.tilesEven, `${tag}: Last 24 hours tiles are one even row of 4`);
    }
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs[0] : ''));
  await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();
