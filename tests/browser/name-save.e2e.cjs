// web-v54 browser check: names save only on "Save name" / Return, never on blur. Demo data only; the cloud path is exercised
// against an in-memory stand-in for the Supabase client (no network, no real account, nothing touches Supabase).
// Serve the repo root, then:  APP_URL=http://127.0.0.1:18600/index.html PLAYWRIGHT=playwright-core node tests/browser/name-save.e2e.cjs
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const eng = process.env.ENGINE === 'chromium' ? pw.chromium : pw.webkit;
const URL = process.env.APP_URL || 'http://127.0.0.1:18600/index.html';
let fails = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

const STUB = () => {
  window.__calls = []; window.__toasts = []; window.__delay = 400; window.__fail = false;
  const profiles = {}; window.__t.D.people.forEach((c) => { c.role = c.role || 'owner'; profiles[c.id] = { id: c.id, display_name: c.name, color: c.color }; });
  const exec = async (st) => {
    if (st.op === 'update') window.__calls.push({ table: st.table, payload: st.payload });
    await new Promise((r) => setTimeout(r, st.op === 'update' ? window.__delay : 5));
    if (st.op === 'update' && window.__fail) return { error: { message: 'network down' } };
    if (st.table === 'baby_members') return { data: window.__t.D.people.map((c) => ({ user_id: c.id, role: c.role })), error: null };
    if (st.table === 'profiles' && st.op === 'update') { profiles[st.filters.id].display_name = st.payload.display_name; return { error: null }; }
    if (st.table === 'profiles') return { data: Object.values(profiles), error: null };
    return { data: [], error: null };
  };
  const mk = (table) => { const st = { table, op: 'select', filters: {} }; const q = {
    select() { return q; }, update(v) { st.op = 'update'; st.payload = v; return q; }, eq(k, v) { st.filters[k] = v; return q; }, in(k, v) { st.filters[k] = v; return q; },
    then(res, rej) { return exec(st).then(res, rej); } }; return q; };
  const sbStub = { from: mk, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel() {} };
  window.__t.setCloud(sbStub, { id: window.__t.D.me, email: 'demo@example.com' });
  const t = document.querySelector('#toast');
  new MutationObserver(() => { if (t.classList.contains('on') && t.textContent.trim()) window.__toasts.push(t.textContent.trim()); }).observe(t, { attributes: true, childList: true, characterData: true, subtree: true });
};

(async () => {
  const b = await eng.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: eng !== pw.chromium, serviceWorkers: 'block' });
  const p = await ctx.newPage();
  // test-only hook: the app's state is private (top-level let), so add a tiny accessor to the page as it is served. Nothing is written to the repo.
  await p.route(/index\.html$/, async (route) => { const r = await route.fetch(); let body = await r.text(); const at = 'window.__littledays={'; if (!body.includes(at)) throw new Error('hook point missing'); body = body.replace(at, "window.__t={get D(){return D},render:()=>render(),person:(id)=>person(id),setCloud(s,u){sb=s;user=u;MODE='cloud'}};" + at); await route.fulfill({ response: r, body }); }); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(URL); await p.evaluate(() => localStorage.clear()); await p.reload();
  await p.click('#tryDemo'); await p.waitForTimeout(900);
  await p.evaluate(STUB);
  await p.evaluate(() => { window.__t.render(); document.querySelector('nav button[data-v=family]').click(); });
  await p.waitForSelector('#meName');
  const S = () => p.evaluate(() => ({ input: document.querySelector('#meName').value, saved: window.__t.person(window.__t.D.me).name, dis: document.querySelector('#saveMe').getAttribute('aria-disabled'), msg: document.querySelector('#meNameMsg').textContent, calls: window.__calls.length, toasts: window.__toasts.slice(), focus: document.activeElement && document.activeElement.id, pName: document.querySelector('#pName').value, babyName: window.__t.D.baby.name }));
  const reset = () => p.evaluate(() => { window.__calls = []; window.__toasts = []; });
  const typeName = async (v) => { await p.evaluate(() => { const i = document.querySelector('#meName'); i.focus(); i.select(); }); await p.keyboard.type(v); };
  const centre = (sel) => p.evaluate((q) => { const e = document.querySelector(q); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  const tapOn = async (sel) => { const c = await centre(sel); await p.touchscreen.tap(c.x, c.y); };
  const clickBlank = async () => { const c = await centre('#myColorLbl'); await p.mouse.click(c.x, c.y); };
  const wait = (ms) => p.waitForTimeout(ms);

  const s0 = await S(); const orig = s0.saved;
  ok(s0.dis === 'true', 'start: Save name dimmed, nothing to save (' + orig + ')');

  // 1. tap away does not save (three ways), draft + enabled Save stay
  await reset(); await typeName('Draft Name');
  let s = await S(); ok(s.dis === 'false', 'typing a new name enables Save name');
  await clickBlank(); await wait(700); s = await S();
  ok(s.focus !== 'meName', 'tapped elsewhere: the field really lost focus');
  ok(s.calls === 0 && s.toasts.length === 0 && s.saved === orig, 'tap on blank area: nothing saved, no toast (calls=' + s.calls + ')');
  ok(s.input === 'Draft Name' && s.dis === 'false', 'draft still shown and Save name still enabled');
  await tapOn('#pName'); await wait(700); s = await S();
  ok(s.calls === 0 && s.toasts.length === 0 && s.saved === orig && s.input === 'Draft Name', 'tap into another field (baby name): nothing saved, draft kept');
  await p.evaluate(() => document.activeElement.blur());
  await tapOn('#emojiChips .chip:nth-child(2)'); await wait(900); s = await S(); // a Family control that re-renders the screen
  ok(s.saved === orig && s.input === 'Draft Name' && s.dis === 'false', 'tap an unrelated control that re-renders Family: draft survives, still unsaved');
  await p.evaluate(() => { window.__t.render(); }); await wait(100); s = await S();
  ok(s.input === 'Draft Name' && s.saved === orig, 'a background refresh (render) keeps the draft');

  // 2. Save name saves, once
  await reset(); await tapOn('#saveMe'); await wait(900); s = await S();
  const calls1 = await p.evaluate(() => window.__calls.filter((c) => c.table === 'profiles'));
  ok(calls1.length === 1 && calls1[0].payload.display_name === 'Draft Name', 'Save name: exactly one profile update with the typed name');
  ok(s.saved === 'Draft Name' && s.input === 'Draft Name' && s.dis === 'true', 'saved name updated, Save name dims again');
  ok(s.toasts.filter((t) => /Saved/.test(t)).length === 1, 'one "Saved" toast');

  // 3. Return saves
  await reset(); await typeName('Return Name'); await p.keyboard.press('Enter'); await wait(900); s = await S();
  ok(s.saved === 'Return Name' && s.calls === 1 && s.toasts.filter((t) => /Saved/.test(t)).length === 1, 'Return saves, once');
  ok(s.focus !== 'meName', 'Return also closes the keyboard');
  const eh = await p.evaluate(() => document.querySelector('#meName').getAttribute('enterkeyhint'));
  ok(eh === 'done', 'keyboard return key is labelled Done');

  // 4. leaving the screen reverts
  await reset(); await typeName('Never Saved'); await clickBlank();
  await p.evaluate(() => document.querySelector('nav button[data-v=today]').click()); await wait(300);
  await p.evaluate(() => document.querySelector('nav button[data-v=family]').click()); await wait(300); s = await S();
  ok(s.input === 'Return Name' && s.saved === 'Return Name' && s.calls === 0 && s.dis === 'true', 'leave Family and come back: draft reverted to the saved name, nothing saved');
  await typeName('Typing then leave'); // keyboard still open, then leave without tapping elsewhere first
  await p.evaluate(() => document.querySelector('nav button[data-v=reports]').click()); await wait(300);
  await p.evaluate(() => document.querySelector('nav button[data-v=family]').click()); await wait(300); s = await S();
  ok(s.input === 'Return Name' && s.calls === 0, 'leave while the field is still focused: reverted, nothing saved');

  // 5. guards
  await reset(); await typeName('Double Tap'); await clickBlank();
  const c = await centre('#saveMe'); await p.touchscreen.tap(c.x, c.y); await p.touchscreen.tap(c.x, c.y); await wait(1000); s = await S();
  ok(s.calls === 1 && s.toasts.filter((t) => /Saved/.test(t)).length === 1 && s.saved === 'Double Tap', 'double tap on Save name: one save, one toast');
  await reset(); await typeName('Return+Tap'); await p.keyboard.press('Enter'); await p.evaluate(() => document.querySelector('#saveMe').click()); await wait(1000); s = await S();
  ok(s.calls === 1 && s.saved === 'Return+Tap', 'Return then Save tapped while the first save is in flight: still one save');
  await reset(); await typeName('Same Name Spaced  '); await p.evaluate(() => { document.querySelector('#meName').value = ' ' + document.querySelector('#meName').value; document.querySelector('#meName').dispatchEvent(new Event('input')); });
  await p.evaluate(() => { document.querySelector('#meName').value = '  Return+Tap  '; document.querySelector('#meName').dispatchEvent(new Event('input')); });
  s = await S(); ok(s.dis === 'true', 'only extra spaces added: Save name stays dimmed');
  await tapOn('#saveMe'); await wait(500); s = await S(); ok(s.calls === 0 && s.input === 'Return+Tap', 'tapping it with nothing new saves nothing and tidies the spaces');
  await reset(); await typeName('x'); await p.keyboard.press('Backspace'); await clickBlank(); s = await S();
  ok(s.msg === '' && s.calls === 0, 'empty name + tap away: no message, no save');
  await tapOn('#saveMe'); await wait(300); s = await S();
  ok(/Type a name first/.test(s.msg) && s.calls === 0, 'empty name + Save name: "Type a name first." and nothing saved');
  // failed save keeps the draft
  await p.evaluate(() => { window.__fail = true; }); await reset(); await typeName('Will Fail'); await tapOn('#saveMe'); await wait(900); s = await S();
  ok(s.input === 'Will Fail' && s.saved === 'Return+Tap' && s.dis === 'false' && s.toasts.length === 1 && /offline|try again|save/i.test(s.toasts[0]), 'failed save: draft stays, Save name stays enabled, error toast');
  await p.evaluate(() => { window.__fail = false; });
  // a refresh while typing does not kick the keyboard away
  await typeName('Still typing'); await p.evaluate(() => window.__t.render()); s = await S();
  ok(s.focus === 'meName' && s.input === 'Still typing', 'background refresh while typing keeps focus and text');
  await p.evaluate(() => document.activeElement.blur());
  await p.evaluate(() => document.querySelector('nav button[data-v=today]').click()); await wait(200);
  await p.evaluate(() => document.querySelector('nav button[data-v=family]').click()); await wait(200);

  // 6. baby name (Save profile) and birth fields: no blur save, draft kept, reverts on leaving
  const B0 = (await S()).babyName;
  await reset(); await p.evaluate(() => { const i = document.querySelector('#pName'); i.focus(); i.select(); }); await p.keyboard.type('Draft Baby');
  await clickBlank(); await wait(500);
  await p.evaluate(() => { document.querySelector('#pBirth').value = '2026-10-01'; document.querySelector('#pBirth').dispatchEvent(new Event('input', { bubbles: true })); });
  await p.evaluate(() => window.__t.render()); await wait(100); s = await S();
  ok(s.calls === 0 && s.babyName === B0 && s.pName === 'Draft Baby', 'baby name: tap away does not save; draft survives a refresh');
  ok(await p.evaluate(() => document.querySelector('#pBirth').value) === '2026-10-01', 'birthdate draft survives a refresh');
  await p.evaluate(() => document.querySelector('nav button[data-v=today]').click()); await wait(200);
  await p.evaluate(() => document.querySelector('nav button[data-v=family]').click()); await wait(200); s = await S();
  ok(s.pName === B0 && s.calls === 0 && await p.evaluate(() => document.querySelector('#pBirth').value) !== '2026-10-01', 'leave Family: baby name + birthdate revert to saved');
  await p.evaluate(() => { const i = document.querySelector('#pName'); i.focus(); i.select(); }); await p.keyboard.type('Saved Baby'); await tapOn('#saveProfile'); await wait(900); s = await S();
  ok(s.babyName === 'Saved Baby' && s.pName === 'Saved Baby' && s.calls === 1, 'Save profile saves the baby name (one update)');

  ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
