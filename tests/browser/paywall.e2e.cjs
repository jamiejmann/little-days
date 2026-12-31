// Browser check for option A trial / Family Unlock screens, invite placeholder contrast, and read-only Today.
// APP_URL=http://127.0.0.1:18599/index.html PLAYWRIGHT=/tmp/pw/node_modules/playwright node tests/browser/paywall.e2e.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const { installClock } = require('./clock.cjs');
const URL = process.env.APP_URL || 'http://127.0.0.1:18599/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const contrast = async (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s); if (!el) return null;
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2], a: v[3] == null ? 1 : v[3] }; };
  const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const cs = getComputedStyle(el, '::placeholder');
  const fg = parse(cs.color); const bg = parse(getComputedStyle(el).backgroundColor) || parse(getComputedStyle(document.body).backgroundColor);
  const L1 = lum(fg), L2 = lum(bg); return Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100;
}, sel);

(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox'], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.on('dialog', (d) => d.accept());
  await installClock(p);

  await p.goto(URL + '?paywallPreview=trialStart'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#paywallScreen:not(.hidden)', { timeout: 5000 });
  const trial = await p.innerText('#paywallScreen');
  ok(/14-day Trial/.test(trial) && /first entry/.test(trial) && /Start 14-day free trial/.test(trial), 'trial screen after demo preview');
  ok(!/\$14\.99|regular price|launch price/i.test(trial), 'trial screen has no future-price wording');
  ok(await p.$eval('#pwStart', (el) => el.getBoundingClientRect().height >= 44), 'Start trial is 44pt');

  await p.goto(URL + '?paywallPreview=today'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#trialNote:not(.hidden)', { timeout: 5000 });
  const noteBox = await p.$eval('#trialNote', (el) => { const n = el.getBoundingClientRect(); const feed = document.querySelector('#bFeed').getBoundingClientRect(); return { below: n.top >= feed.bottom - 1, text: el.innerText }; });
  ok(noteBox.below, 'quiet trial note sits below the logging buttons');
  ok(/See Family Unlock/.test(noteBox.text), 'quiet note links to Family Unlock');

  await p.goto(URL + '?paywallPreview=day10'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#day10Card:not(.hidden)', { timeout: 5000 });
  ok(/ends in/.test(await p.innerText('#day10Card')), 'day 10 reminder is on Today');
  await p.click('#d10no');
  ok(await p.$eval('#day10Card', (el) => el.classList.contains('hidden')), 'day 10 reminder dismisses');

  await p.goto(URL + '?paywallPreview=ended'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#paywallScreen:not(.hidden)', { timeout: 5000 });
  const ended = await p.innerText('#paywallScreen');
  ok(/free trial has ended/.test(ended) && /Export my log/.test(ended) && /Restore Purchases/.test(ended), 'end of trial screen');
  await p.click('#pwSkip');
  await p.waitForSelector('#app:not(.hidden)');
  ok(/read-only/i.test(await p.innerText('#readOnlyNote')), 'Not now leaves a read-only Today');

  await p.goto(URL + '?paywallPreview=unlock'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#paywallScreen:not(.hidden)', { timeout: 5000 });
  ok(/Unlock Babyway for your family/.test(await p.innerText('#paywallScreen')), 'shared purchase screen');

  await p.goto(URL + '?paywallPreview=priceUnavailable'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#paywallScreen:not(.hidden)', { timeout: 5000 });
  ok(/Couldn't load the price/.test(await p.innerText('#paywallScreen')), 'price-unavailable state');

  await p.goto(URL + '?paywallPreview=family'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#famUnlock', { timeout: 5000 });
  ok(/Unlock Babyway/.test(await p.innerText('#famUnlock')), 'quiet Unlock row on Family');

  const cardCheck = async (preview, needle) => {
    await p.goto(URL + '?paywallPreview=' + preview); await p.evaluate(() => localStorage.clear()); await p.reload();
    await p.click('#tryDemo'); await p.waitForSelector('#unlockPrompt:not(.hidden)', { timeout: 5000 });
    const info = await p.evaluate(() => {
      const card = document.querySelector('#unlockPrompt');
      const feed = document.querySelector('#bFeed');
      const see = document.querySelector('#upSee'), no = document.querySelector('#upNo');
      const box = (el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: r.top }; };
      const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2] }; };
      const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
      const ratio = (a, b) => { const L1 = lum(a), L2 = lum(b); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
      const fg = parse(getComputedStyle(card.querySelector('p')).color), bg = parse(getComputedStyle(card).backgroundColor);
      return { text: card.innerText, below: box(card).top >= feed.getBoundingClientRect().bottom - 1, see: box(see), no: box(no), contrast: Math.round(ratio(fg, bg) * 100) / 100 };
    });
    ok(info.below && needle.test(info.text), preview + ' prompt sits below the logging buttons');
    ok(info.see.h >= 44 && info.no.h >= 44, preview + ' buttons are 44pt');
    ok(info.contrast >= 4.5, preview + ' card contrast ' + info.contrast);
    await p.click('#upNo');
    ok(await p.$eval('#unlockPrompt', (el) => el.classList.contains('hidden')), preview + ' prompt dismisses');
  };
  await cardCheck('caregiver', /second caregiver joined/);
  await cardCheck('checkup', /checkup summary/);
  await p.goto(URL + '?paywallPreview=caregiver'); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#unlockPrompt:not(.hidden)', { timeout: 5000 });
  await p.evaluate(() => document.body.classList.add('night'));
  const nightContrast = await p.evaluate(() => {
    const card = document.querySelector('#unlockPrompt');
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return { r: v[0], g: v[1], b: v[2] }; };
    const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const fg = parse(getComputedStyle(card.querySelector('p')).color), bg = parse(getComputedStyle(card).backgroundColor);
    const L1 = lum(fg), L2 = lum(bg); return Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100;
  });
  ok(nightContrast >= 4.5, 'caregiver card night contrast ' + nightContrast);

  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForSelector('#app:not(.hidden)');
  await p.evaluate(() => { document.querySelector('#setupScreen') && document.querySelector('#setupScreen').classList.add('hidden'); });
  // invite field lives on setup; open it through Make it real is a sign-in. Measure the setup field by unhiding it.
  await p.evaluate(() => { document.querySelector('#authScreen').classList.add('hidden'); document.querySelector('#setupScreen').classList.remove('hidden'); document.querySelector('#app').classList.add('hidden'); });
  const light = await contrast(p, '#sCode');
  ok(light >= 4.5, 'invite placeholder light contrast ' + light);
  await p.evaluate(() => document.body.classList.add('night'));
  const night = await contrast(p, '#sCode');
  ok(night >= 4.5, 'invite placeholder night contrast ' + night);

  await b.close();
  if (fails) { console.log(fails + ' failed'); process.exit(1); }
  console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
