// Pre-beta copy and behavior checks: neutral poop-color list, "Today so far" (no targets), consent only on Create account, chick empty states, warm toasts.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.replace(/\/\*[\s\S]*?\*\//g, '');

test('no interpretive poop wording anywhere', () => {
  for (const bad of [/worth mentioning/i, /red or pale/i, /Noted for the doctor/i, /POOP_FLAG/, /POOP_NOTE/, /flagged/]) assert.ok(!bad.test(code), String(bad));
});

// load the poop helpers (between the POOP table and recentMeds) in a sandbox
const start = html.indexOf('const POOP={'), end = html.indexOf('function recentMeds');
assert.ok(start > 0 && end > start, 'poop block found');
const T = (d, h = 12) => new Date(2026, 10, d, h).getTime();
const ctx = { Date, D: { entries: [] }, $$: () => [], fmtT: () => '', fmtD2: () => '', esc: (x) => x }; vm.createContext(ctx);
vm.runInContext(html.slice(start, end) + '\nthis.poopStats=poopStats;this.poopColorsLine=poopColorsLine;this.POOP_NAME=POOP_NAME;', ctx);
const poop = (d, color) => ({ type: 'diaper', subtype: 'poop', start: T(d), details: color ? { color } : {} });

test('colors logged: plain facts, newest first, last date of each', () => {
  ctx.D.entries = [poop(27, 'yellow'), poop(29, 'red'), poop(30, 'yellow'), poop(28, 'pale'), poop(26, null)];
  const r = ctx.poopStats(0, Date.now() + 1e9);
  assert.equal(ctx.poopColorsLine(r), 'Colors logged: yellow (Nov 30), red (Nov 29), pale (Nov 28)');
});
test('no colors logged: no line at all', () => { ctx.D.entries = [poop(29, null)]; assert.equal(ctx.poopColorsLine(ctx.poopStats(0, Date.now() + 1e9)), ''); });
test('a normal color list reads the same as a red one (nothing is singled out)', () => { ctx.D.entries = [poop(30, 'yellow'), poop(29, 'green')]; assert.equal(ctx.poopColorsLine(ctx.poopStats(0, Date.now() + 1e9)), 'Colors logged: yellow (Nov 30), green (Nov 29)'); });

test('"Today so far" has no targets, dots, checkmarks or disclaimer', () => {
  const g = code.slice(code.indexOf('function renderGoals'), code.indexOf('function renderGoals') + 1200);
  assert.ok(/Today so far/.test(g)); for (const bad of [/goalRange/, /goalDot/, /goalMark/, /\/ \$\{/, /disclaim/]) assert.ok(!bad.test(g), String(bad));
  assert.ok(!/Today's goals|today's goals/.test(code));
});

test('consent box is hidden by default, shown on Create account, and revealed if Apple or a sign-in link needs it', () => {
  assert.ok(/<div class="consent hidden" id="consentBox">/.test(html));
  assert.ok(/\$\('#consentBox'\)\.classList\.toggle\('hidden',authMode!=='up'\)/.test(code));
  assert.ok(/function needConsent\(m\)\{[^]*?\$\('#consentBox'\)\.classList\.remove\('hidden'\)/.test(code));
  assert.equal((code.match(/needConsent\(m\)/g) || []).length >= 4, true, 'all three create-an-account paths still check consent');
});

test('chick on the empty states', () => { assert.equal((html.match(/class="chick" src="icons\/icon-192\.png"/g) || []).length >= 3, true); });

test('save toasts are warm, short, and keep Undo', () => {
  assert.equal((code.match(/savedUndo\('Nice, logged/g) || []).length >= 9, true);
  assert.ok(!/savedUndo\('(Feed|Bottle|Diaper|Pumping|Sleep) saved/.test(code));
  assert.ok(/class="undo" data-ta="\$\{i\}"\$\{a\.label==='Undo'\?' id="undoBtn"':''\}>/.test(code) && /toastActs\(m,\[\{label:'Undo',fn\}\]\)/.test(code));
});

test('poop sheet: colors in a 2-column grid ordered by how common, texture and amount 3 across, no labels on red or pale', () => {
  const order = [...html.matchAll(/color:\[(\[.*?\])\],/g)][0][1].match(/\['(\w+)','/g).map((x) => x.slice(2, -3));
  assert.deepEqual(order, ['yellow', 'brown', 'green', 'black', 'red', 'pale']);
  assert.ok(/pchips \$\{k==='color'\?'two':'three'\}/.test(code));
  assert.ok(/\.pchips\.two\{grid-template-columns:repeat\(2,1fr\)\}\.pchips\.three\{grid-template-columns:repeat\(3,1fr\)\}/.test(html));
  assert.ok(/\.pchips \.chip\{[^}]*min-height:44px/.test(html));
});

test('sleep sheet: duration chips first (30m, 45m, 1h, 1h 30m, 2h, Custom), timer second, long-timer offer thresholds', () => {
  const picks = html.match(/const SLEEP_PICKS=\[([^\]]*)\]/)[1].split(',').map(Number);
  assert.deepEqual(picks, [30, 45, 60, 90, 120]);
  const sheet = code.slice(code.indexOf('function sleepStart'), code.indexOf('function sleepStart') + 3400);
  assert.ok(sheet.indexOf('sleepChips(') < sheet.indexOf('id="sNow"'), 'chips come before the timer button');
  assert.ok(/data-sd/.test(sheet) && /Custom|custom/.test(sheet));
  const fn = html.match(/const longSleepMs=[^\n]*/)[0]; const c = {}; vm.createContext(c); vm.runInContext(fn + '\nthis.f=longSleepMs;', c);
  const at = (h) => ({ start: new Date(2026, 11, 2, h, 30).getTime() });
  assert.equal(c.f(at(10)), 4 * 36e5, 'daytime nap: 4h'); assert.equal(c.f(at(7)), 4 * 36e5); assert.equal(c.f(at(18)), 4 * 36e5);
  assert.equal(c.f(at(19)), 14 * 36e5, 'night sleep: 14h'); assert.equal(c.f(at(2)), 14 * 36e5); assert.equal(c.f(at(6)), 14 * 36e5);
  const offer = code.slice(code.indexOf('function renderFixEnd'), code.indexOf('function renderFixEnd') + 900);
  assert.ok(/Fix end time\?/.test(offer) && !/(forgot|forget|too long|missed|should have|oops)/i.test(code.slice(code.indexOf('function fixSleepEnd'), code.indexOf('function fixSleepEnd') + 1800)), 'no guilt wording');
});
