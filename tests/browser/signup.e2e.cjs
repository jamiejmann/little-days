// Browser check for the easier sign-up sheet (web-v46), no account created, no network auth calls beyond the page itself.
// APP_URL=http://127.0.0.1:18599/index.html node tests/browser/signup.e2e.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const MEASURE = () => {
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] == null ? 1 : v[3] }; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break; } } let b = { r: 255, g: 255, b: 255, a: 1 }; if (!stack.length || stack[stack.length - 1].a < 0.99) { const bd = parse(getComputedStyle(document.body).backgroundColor); if (bd && bd.a > 0.99) b = bd; } for (let i = stack.length - 1; i >= 0; i--) b = over(stack[i], b); return b; };
  const roots = [document.querySelector('#authScreen')].filter(Boolean);
  const low = [], small = [], wrap = [];
  roots.forEach((r) => {
    const walker = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n; const seen = new Set();
    while ((n = walker.nextNode())) { const t = n.textContent.trim(); if (!t) continue; const el = n.parentElement; if (!el || seen.has(el) || !vis(el) || el.closest('svg')) continue; seen.add(el);
      const cs = getComputedStyle(el); let fg = parse(cs.color); if (!fg || fg.a === 0) continue; const bg = bgOf(el); fg = over({ ...fg, a: fg.a * (+cs.opacity || 1) }, bg);
      const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); const px = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700; const need = (px >= 24 || (px >= 18.66 && bold)) ? 3 : 4.5;
      if (ratio < need) low.push({ t: t.slice(0, 40), ratio: Math.round(ratio * 100) / 100, need }); }
    r.querySelectorAll('button,input:not([type=hidden]),select,textarea,summary,a,[role=button]').forEach((el) => { if (!vis(el)) return; const b = el.getBoundingClientRect(); if (el.type === 'checkbox' && el.closest('label')) return; if (b.height < 43.5 || b.width < 43.5) small.push({ t: (el.getAttribute('aria-label') || el.textContent || el.id || el.tagName).trim().slice(0, 28), w: Math.round(b.width), h: Math.round(b.height) }); });
    r.querySelectorAll('button,.pwhint,label,input,h1,.muted,.btn').forEach((el) => { if (!vis(el)) return; if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) wrap.push({ t: el.textContent.trim().slice(0, 28), sw: el.scrollWidth, cw: el.clientWidth }); });
  });
  return { low, small, wrap, pageFits: document.documentElement.scrollWidth <= innerWidth + 1 };
};

(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('dialog', (d) => d.accept()); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await installClock(p);
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.waitForSelector('#authScreen:not(.hidden)');
  const txt = (s) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.innerText.replace(/\s+/g, ' ').trim() : null; }, s);
  const vis = (s) => p.evaluate((q) => { const e = document.querySelector(q); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none'; }, s);

  // default is sign-in
  ok(await vis('#aPass') && !(await vis('#aPassHint')), 'sign-in is the default; the new-password rule is hidden');
  ok(await p.$eval('#aPass', (el) => el.autocomplete === 'current-password' && el.type === 'password'), 'sign-in uses autocomplete=current-password');
  ok(await vis('#aMagic') && await vis('#aGo') && await vis('#aPassToggle'), 'password toggle, Sign in, and Email me a sign-in link are visible');
  const sizes = await p.evaluate(() => {
    const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
    const y = (q) => document.querySelector(q).getBoundingClientRect().top;
    return { tog: box('#aPassToggle'), magic: box('#aMagic'), go: box('#aGo'), appleAbove: !document.querySelector('#appleWrap') || document.querySelector('#appleWrap').classList.contains('hidden') || y('#appleBtn') < y('#authSeg') };
  });
  ok(sizes.tog.w >= 44 && sizes.tog.h >= 44, 'show/hide toggle is 44pt: ' + JSON.stringify(sizes.tog));
  ok(sizes.magic.w >= 44 && sizes.magic.h >= 44 && sizes.go.h >= 44, 'Sign in and the sign-in link are 44pt');
  ok(sizes.appleAbove, 'Continue with Apple stays above the email form when it appears');

  await p.click('#aPassToggle');
  ok(await p.$eval('#aPass', (el) => el.type === 'text') && /Hide/i.test(await txt('#aPassToggle')), 'Show reveals the password');
  await p.click('#aPassToggle');
  ok(await p.$eval('#aPass', (el) => el.type === 'password'), 'Hide covers the password again');

  // create-account mode
  await p.click('#authSeg [data-a=up]'); await p.waitForTimeout(200);
  ok(await vis('#aPassHint') && /At least 8 characters\. Avoid common passwords\./.test(await txt('#aPassHint')), 'sign-up shows the rule under the field: ' + await txt('#aPassHint'));
  ok(await p.$eval('#aPass', (el) => el.autocomplete === 'new-password'), 'sign-up uses autocomplete=new-password');
  ok(await vis('#nameRow') && await vis('#consentBox') && !(await vis('#forgotRow')), 'name and consent show on sign-up; forgot password hides');
  ok(await vis('#aMagic') && /Email me a sign-in link/.test(await txt('#aMagic')), 'sign-up offers Email me a sign-in link as a full button');
  const weights = await p.evaluate(() => {
    const go = document.querySelector('#aGo').getBoundingClientRect();
    const mag = document.querySelector('#aMagic').getBoundingClientRect();
    const email = document.querySelector('#aEmail').getBoundingClientRect();
    const pass = document.querySelector('#aPass').getBoundingClientRect();
    return { goW: Math.round(go.width), magW: Math.round(mag.width), magH: Math.round(mag.height), magTop: Math.round(mag.top), emailBottom: Math.round(email.bottom), passTop: Math.round(pass.top), inView: mag.bottom <= innerHeight && mag.top >= 0 };
  });
  ok(Math.abs(weights.goW - weights.magW) <= 2 && weights.magH >= 44, 'the sign-in link is equal width to Create account: ' + JSON.stringify(weights));
  ok(weights.emailBottom < weights.magTop && weights.magTop < weights.passTop && weights.inView, 'on sign-up the sign-in link sits on screen between email and password: ' + JSON.stringify(weights));

  // client-side short password (does not hit the network if we don't get past validation)
  await p.fill('#aEmail', 'test@example.com'); await p.fill('#aPass', 'short'); await p.click('#aConsent'); await p.click('#aGo'); await p.waitForTimeout(200);
  ok(/at least 8 characters/i.test(await txt('#aMsg')), 'short password is caught in the app: ' + await txt('#aMsg'));

  // audit: 390 and 375, light and dark, both modes
  for (const vp of [[390, 844], [375, 667]]) for (const theme of ['light', 'night']) {
    await p.setViewportSize({ width: vp[0], height: vp[1] });
    const isNight = await p.evaluate(() => document.body.classList.contains('night'));
    if ((theme === 'night') !== isNight) await p.evaluate(() => document.body.classList.toggle('night'));
    for (const mode of ['in', 'up']) {
      await p.click(`#authSeg [data-a=${mode}]`); await p.waitForTimeout(250);
      const m = await p.evaluate(MEASURE); const tag = `${vp[0]} ${theme} ${mode}`;
      ok(m.low.length === 0, `${tag}: AA contrast` + (m.low.length ? ' ' + JSON.stringify(m.low.slice(0, 5)) : ''));
      ok(m.small.length === 0, `${tag}: 44pt targets` + (m.small.length ? ' ' + JSON.stringify(m.small.slice(0, 5)) : ''));
      ok(m.wrap.length === 0 && m.pageFits, `${tag}: no overflow` + (m.wrap.length ? ' ' + JSON.stringify(m.wrap.slice(0, 4)) : ''));
    }
  }
  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs[0] : ''));
  await b.close(); console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})();
