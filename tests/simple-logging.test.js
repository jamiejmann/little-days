// web-v43 "simpler logging" checks: one-tap dirty diaper, Feed opens on the last type, breastfeed with no side and no prefill,
// pump leads with the amount, medicine extras under More details. Run: node --test tests/
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.replace(/\/\*[\s\S]*?\*\//g, '');
const fm = html.match(/\/\* FMT_START[\s\S]*?\*\/([\s\S]*?)\/\* FMT_END \*\//);
const bm = html.match(/\/\* BREAST-LIB-START[\s\S]*?\*\/([\s\S]*?)\/\* BREAST-LIB-END \*\//);
const ctx = { Date, Object, Math }; vm.createContext(ctx);
vm.runInContext("const pad=n=>String(n).padStart(2,'0');\n" + fm[1] + '\n' + bm[1] + '\nthis.nurseSecs=nurseSecs;this.breastDetails=breastDetails;this.breastLine=breastLine;', ctx);
const { nurseSecs, breastDetails, breastLine } = ctx;

test('breastfeed with no side stores only a total (no Left or Right guessed)', () => {
  const d = breastDetails(15 * 60, null, { past: true });
  assert.equal(d.total, 900); assert.ok(!('left' in d) && !('right' in d) && !('sides' in d) && !('lastSide' in d));
  assert.equal(nurseSecs(d), 900); assert.equal(breastLine(d), '15m');
});
test('breastfeed with a side keeps the old left/right fields; both sides is a flag, not a split', () => {
  const l = breastDetails(1200, 'L'); assert.equal(l.left, 1200); assert.equal(l.right, 0); assert.equal(l.lastSide, 'L'); assert.equal(breastLine(l), '20m · Left');
  const r = breastDetails(600, 'R'); assert.equal(r.right, 600); assert.equal(breastLine(r), '10m · Right');
  const b = breastDetails(1800, 'both'); assert.equal(b.sides, 'both'); assert.equal(b.total, 1800); assert.ok(!('left' in b)); assert.equal(breastLine(b), '30m · Both sides');
});
test('old entries still display and count: left+right, left only, total only', () => {
  assert.equal(breastLine({ left: 600, right: 300 }), 'L 10m · R 5m'); assert.equal(nurseSecs({ left: 600, right: 300 }), 900);
  assert.equal(breastLine({ left: 900, right: 0 }), '15m · Left');
  assert.equal(nurseSecs({}), 0); assert.equal(nurseSecs(null), 0);
  assert.equal(nurseSecs({ left: 100, right: 100, total: 900 }), 900); // a timer with untracked time counts all of it
  assert.equal(breastLine({ left: 4200, right: 0 }), '1h 10m · Left'); // durations in 1h 15m style
});

test('Diaper: Wet, Dirty or Both saves in one tap; "More details" is in the toast, never a second form', () => {
  const d = code.slice(code.indexOf('function diaperSheet'), code.indexOf('function poopDetailsSheet'));
  assert.ok(/addEntry\(e\);closeSheet\(\)/.test(d) && /Wet<\/button>[^]*Dirty<\/button>[^]*Both<\/button>/.test(d));
  assert.ok(/label:'More details'/.test(d) && /label:'Undo'/.test(d) && !/Pee<|Poop</.test(d));
});
test('Poop sheet: color up front, texture and amount under More details (open when already set)', () => {
  const f = code.slice(code.indexOf('function poopChips'), code.indexOf('function bindPoopChips'));
  assert.ok(f.indexOf("grp('color')") < f.indexOf('<details class="more"') && /summary>More details</.test(f) && /d\.texture\|\|d\.amount\?' open'/.test(f));
});
test('Feed has no chooser step: opens on the last type, tabs switch it', () => {
  assert.ok(/function feedStart\(\)\{feedSheet\(\)\}/.test(code) && !/id="cTimer"|id="cPast"|id="cBottle"|id="cPump"/.test(code));
  assert.ok(/tab=tab\|\|\(running\('feed','breast'\)\?'breast':running\('pump'\)\?'pump':\(P\.lastFeedTab\|\|'breast'\)\)/.test(code));
});
test('Breast sheet: How long? 5m 10m 15m 20m 30m Custom, When?, no side unless Track nursing side is on, timer link last', () => {
  assert.deepEqual(html.match(/const FEED_PICKS=\[([^\]]*)\]/)[1].split(',').map(Number), [5, 10, 15, 20, 30]);
  const b = code.slice(code.indexOf('function breastSheet'), code.indexOf('function breastTimerSheet'));
  assert.ok(/Log a feed<\/h2>/.test(b) && b.indexOf('How long?') < b.indexOf("whenRow('fw')") && b.indexOf("whenRow('fw')") < b.indexOf('<details class="more">') && b.indexOf('<details class="more">') < b.indexOf('id="fTimer"'));
  assert.ok(/Start a timer instead/.test(b) && /let side=null/.test(b) && /\$\{sideRow\('data-bs',side\)\}/.test(b));
  assert.ok(/const sideRow=\(attr,cur\)=>\{if\(!P\.trackSide\)return ''/.test(html) && /Last: \$\{ls==='L'\?'Left':'Right'\}/.test(html), 'side row and Last hint only when the setting is on');
  assert.ok(/\$\{P\.trackSide\?`<label class="f">Minutes on each side/.test(b), 'per-side minutes only under More details when on');
  assert.ok(!/value="10"|placeholder="10"|minsField/.test(b), 'no prefilled minutes, no steppers');
  assert.ok(/trackSide:false/.test(html) && /id="trackSideOn"/.test(html) && />Track nursing side</.test(html), 'Settings toggle, off by default');
});
test('Report never mentions a breastfeeding side', () => {
  const doc = code.slice(code.indexOf('function docText'), code.indexOf('function closeDoc'));
  assert.ok(!/\.left\b|\.right\b|\.sides\b|lastSide|pside|Left side|Right side|breastLine/.test(doc), 'no side fields in the report code');
  assert.ok(/nurseSecs\(d\)/.test(code.slice(code.indexOf('function dayStats'), code.indexOf('function dayStats') + 900)));
});
test('Pump leads with the amount; When?, side only with the setting, timer link, no steppers', () => {
  const p = code.slice(code.indexOf('function pumpSheet'), code.indexOf('const SUPP_RX') > 0 ? code.indexOf('const SUPP_RX') : undefined);
  assert.ok(p.indexOf("amtChips('pa')") < p.indexOf("whenRow('pw')") && p.indexOf("whenRow('pw')") < p.indexOf('<details class="more">'));
  assert.ok(/\$\{sideRow\('data-ps',side\)\}/.test(p) && !/lastPumpSide|class="amount"|aMinus/.test(p) && /Start a timer instead/.test(p));
});
test('Bottle: How much? chips then When?; milk and note under More details', () => {
  const b = code.slice(code.indexOf('function bottleSheet'), code.indexOf('const FEED_PICKS'));
  assert.ok(b.indexOf("amtChips('ba')") < b.indexOf("whenRow('bw')") && b.indexOf("whenRow('bw')") < b.indexOf('<details class="more">') && b.indexOf('<details class="more">') < b.indexOf('What was in the bottle?') && !/aMinus|class="amount"/.test(b));
});
test('Medicine: name, dose, time and the Today checkbox stay; how given, which milk, link to bottle are under More details', () => {
  const m = code.slice(code.indexOf('function medSheet'), code.indexOf('/* ---- quick "15 / 30 / 60'));
  assert.ok(m.indexOf('id="mSupp"') < m.indexOf('id="mMore"') && m.indexOf('id="mMore"') < m.indexOf('data-mh="dropper"') && m.indexOf('id="mMore"') < m.indexOf('data-mk="Formula"') && m.indexOf('id="mMore"') < m.indexOf('id="mFeedBox"'));
  assert.ok(m.indexOf('id="mDose"') > m.indexOf('</details>') && /Supplement · show on Today/.test(m) && /\['Vitamin D','Tylenol'\]/.test(code));
});
test('web-v43: version in step with the service worker', () => {
  assert.equal(html.match(/WEB_VERSION='(web-v\d+)'/)[1], 'web-v43');
  assert.ok(/little-days-v43/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
});

// ---- Today Sleep card wording (Jamie, t450u) ----
const sm = html.match(/\/\* SLEEPCARD-START[\s\S]*?\*\/([\s\S]*?)\/\* SLEEPCARD-END \*\//);
const sctx = { Date, Math }; vm.createContext(sctx);
vm.runInContext("const pad=n=>String(n).padStart(2,'0');\n" + fm[1] + '\n' + sm[1] + '\nthis.sleepGlance=sleepGlance;', sctx);
const { sleepGlance } = sctx; const NOW = 1e12, MIN = 6e4;
test('Sleep card: Awake with the time since the last wake-up, in 1h 5m style', () => {
  assert.equal(sleepGlance(null, { end: NOW - 65 * MIN }, NOW), 'Awake 1h 5m');
  assert.equal(sleepGlance(null, { end: NOW - 45 * MIN }, NOW), 'Awake 45m');
  assert.equal(sleepGlance(null, { end: NOW - 120 * MIN }, NOW), 'Awake 2h');
});
test('Sleep card: Asleep while the timer runs; just now under a minute; No sleep yet; never 0m', () => {
  assert.equal(sleepGlance({ start: NOW - 20 * MIN }, null, NOW), 'Asleep 20m');
  assert.equal(sleepGlance(null, { end: NOW - 20000 }, NOW), 'Awake · just now');
  assert.equal(sleepGlance({ start: NOW - 5000 }, null, NOW), 'Asleep · just now');
  assert.equal(sleepGlance(null, null, NOW), 'No sleep yet');
  for (const x of [0, 1000, 59000, 60000, 3600000]) assert.ok(!/\b0m\b/.test(sleepGlance(null, { end: NOW - x }, NOW)));
});
test('Sleep: home button stays "Sleep", one sheet for logging and editing, titled "Log a sleep" / "Edit sleep"', () => {
  assert.ok(/<span id="sleepLbl">Sleep<\/span>/.test(html));
  const sh = code.slice(code.indexOf('function sleepSheet'), code.indexOf('function sleepSheet') + 1200);
  assert.ok(/\$\{edit\?'Edit sleep':'Log a sleep'\}/.test(sh) && /How long\?/.test(sh) && /When did they wake up\?/.test(sh));
  assert.ok(/if\(e\.type==='sleep'&&e\.end\)return sleepSheet\(e\)/.test(code), 'editing a saved sleep opens the same chip sheet');
});
test('Sleep: Woke up then Asleep now always starts a NEW sleep; the wake gap is never added to the old one', () => {
  const t = code.slice(code.indexOf('function toggleSleep'), code.indexOf('function editEntry'));
  assert.ok(/else\{const ne=\{type:'sleep',start:Date\.now\(\),end:null\};addEntry\(ne\)/.test(t) && !/s\.end=null/.test(t.split("savedUndo('Sweet")[0].replace(/savedUndo\('Good morning[^]*?\}\)\}/, '')), 'no code path reopens an ended sleep when starting a new one');
});
test('Durations in the sleep chart are plain (1h 5m), never decimals', () => {
  assert.ok(/'h',h=>durMin\(/.test(html) && !/Math\.round\(x\.s\.sleepMs\/36e5\*10\)\/10/.test(html));
});

// ---- Log a sleep: when did they wake up? (Jamie, t451u) ----
vm.runInContext('this.sleepFix=sleepFix;', sctx); const { sleepFix } = sctx; const ft = (t) => 'T' + Math.round((NOW - t) / MIN);
test('wake-up row: question, then Just now, 15m ago, 30m ago, 1h ago, Pick time in one even row', () => {
  assert.ok(/const WHEN_AGO=\[15,30,60\]/.test(html) && /\['Just now'\]\.concat\(WHEN_AGO\.map\(m=>durMin\(m\)\+' ago'\)\)/.test(html) && /--cols:5/.test(html) && />Pick time</.test(html));
  const sh = code.slice(code.indexOf('function sleepSheet'), code.indexOf('/* a timer that has run unusually long'));
  assert.ok(sh.indexOf('How long?') < sh.indexOf("whenRow('wk','When did they wake up?')"));
  assert.ok(!/class="endRow"|Woke up<\/span>/.test(sh), 'the old "Woke up · Just now" pill is gone');
});
test('gentle fix: fine times return nothing', () => {
  assert.equal(sleepFix(NOW - 90 * MIN, NOW - 30 * MIN, [{ type: 'sleep', start: NOW - 600 * MIN, end: NOW - 500 * MIN }], NOW, ft), null);
  assert.equal(sleepFix(NOW - 60 * MIN, NOW - 30 * MIN, [{ type: 'sleep', start: NOW - 90 * MIN, end: NOW - 60 * MIN }], NOW, ft), null, 'touching is fine');
});
test('gentle fix: a wake time in the future offers "Use just now" with the same length', () => {
  const g = sleepFix(NOW - 30 * MIN, NOW + 30 * MIN, [], NOW, ft);
  assert.equal(g.kind, 'future'); assert.equal(g.fix.label, 'Use just now'); assert.equal(g.fix.e - g.fix.st, 60 * MIN); assert.ok(g.fix.e <= NOW);
  assert.ok(!/error|invalid|wrong|can.?t|cannot|must/i.test(g.msg), g.msg);
});
test('gentle fix: overlapping a logged sleep trims to the free part, in plain words', () => {
  const ex = [{ type: 'sleep', start: NOW - 120 * MIN, end: NOW - 60 * MIN }];
  const a = sleepFix(NOW - 90 * MIN, NOW - 30 * MIN, ex, NOW, ft); // starts inside it
  assert.equal(a.kind, 'overlap'); assert.equal(a.fix.st, NOW - 60 * MIN); assert.equal(a.fix.e, NOW - 30 * MIN); assert.equal(a.fix.label, 'Log 30m from T60 instead');
  const b = sleepFix(NOW - 150 * MIN, NOW - 90 * MIN, ex, NOW, ft); // ends inside it
  assert.equal(b.fix.st, NOW - 150 * MIN); assert.equal(b.fix.e, NOW - 120 * MIN); assert.equal(b.fix.label, 'Log 30m ending T120 instead');
  const c = sleepFix(NOW - 100 * MIN, NOW - 80 * MIN, ex, NOW, ft); // inside it: no room, a gentle nudge only
  assert.equal(c.fix, null); assert.ok(/Try a different wake-up time/.test(c.msg));
  for (const g of [a, b, c]) assert.ok(!/error|invalid|wrong|can.?t|cannot|must|failed/i.test(g.msg), g.msg);
});
test('gentle fix: a running sleep counts as taken', () => {
  const g = sleepFix(NOW - 30 * MIN, NOW - 5 * MIN, [{ type: 'sleep', start: NOW - 20 * MIN, end: null }], NOW, ft);
  assert.equal(g.kind, 'overlap'); assert.ok(/that started at/.test(g.msg));
});
