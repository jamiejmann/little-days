// web-v46 (simplified Today and Reports on top of the v45 "simpler logging") checks: one-tap dirty diaper, Feed opens on the last type, breastfeed with no side and no prefill,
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

test('Diaper: Wet, Dirty or Both saves in one tap; "+ Color or note" is in the toast, never a second form', () => {
  const d = code.slice(code.indexOf('function diaperSheet'), code.indexOf('function poopDetailsSheet'));
  assert.ok(/addEntry\(e\);closeSheet\(\)/.test(d) && /\['pee','💧','Wet'\],\['poop','💩','Dirty'\],\['both','💧💩','Both'\]/.test(d));
  assert.ok(/label:'\+ Color or note'/.test(d) && /label:'Undo'/.test(d) && !/'Pee'|"Pee"/.test(d));
  assert.ok(/\$\('#bDiaper'\)\.onclick=\(\)=>diaperSheet\(\)/.test(html), 'the Diaper button must not pass the click event as an entry to edit');
  assert.ok(/if\(edit&&edit\.type!=='diaper'\)edit=undefined/.test(d), 'diaperSheet ignores a click event passed as edit');
});
test('Poop sheet: color up front, texture and amount under + Texture or amount (open when already set)', () => {
  const f = code.slice(code.indexOf('function poopChips'), code.indexOf('function bindPoopChips'));
  assert.ok(f.indexOf("grp('color')") < f.indexOf('<details class="more"') && /summary>\+ Texture or amount</.test(f) && /d\.texture\|\|d\.amount\?' open'/.test(f));
});
test('Feed has no chooser step: opens on the last type, tabs switch it', () => {
  assert.ok(/function feedStart\(\)\{feedSheet\(\)\}/.test(code) && !/id="cTimer"|id="cPast"|id="cBottle"|id="cPump"/.test(code));
  assert.ok(/tab=tab\|\|\(running\('feed','breast'\)\?'breast':running\('pump'\)\?'pump':\(P\.lastFeedTab\|\|'breast'\)\)/.test(code));
});
test('Breast sheet: How long? 5m 10m 15m 20m 30m Custom, When?, optional side shown by default (v51) with Hide sides, timer link last', () => {
  assert.deepEqual(html.match(/const FEED_PICKS=\[([^\]]*)\]/)[1].split(',').map(Number), [5, 10, 15, 20, 30]);
  const b = code.slice(code.indexOf('function breastSheet'), code.indexOf('function breastTimerSheet'));
  assert.ok(/Log a feed/.test(b) && b.indexOf('How long?') < b.indexOf("whenRow('fw')") && b.indexOf("whenRow('fw')") < b.indexOf('<details class="more"') && b.indexOf('<details class="more"') < b.indexOf('id="fTimer"'));
  assert.ok(/Start a timer instead/.test(b) && /sideRow\('data-bs',side/.test(b));
  assert.ok(/const sideRow=\(attr,cur,force,opt\)=>\{opt=opt\|\|\{\};if\(!sidesOn\(\)&&!force\)return ''/.test(html) && /Start on \$\{nextSide\(\)==='R'\?'Right':'Left'\}/.test(html), 'side row shown unless sides are hidden; hint says which side to start on');
  assert.ok(!/Last: \$\{/.test(html), 'the old "Last: X" hint is gone');
  assert.ok(/showSplit\?`<label class="f">Minutes on each side/.test(b), 'per-side minutes only when side tracking is on (or a split was already saved)');
  assert.ok(!/value="10"|placeholder="10"|minsField/.test(b), 'no prefilled minutes, no steppers');
  assert.ok(!/trackSide:false/.test(html) && /id="trackSideOn"/.test(html) && />Track nursing side</.test(html), 'Settings toggle stays (to turn sides back on)');
});
test('Report never mentions a breastfeeding side', () => {
  const doc = code.slice(code.indexOf('function docText'), code.indexOf('function closeDoc'));
  assert.ok(!/\.left\b|\.right\b|\.sides\b|lastSide|pside|Left side|Right side|breastLine/.test(doc), 'no side fields in the report code');
  assert.ok(/nurseSecs\(d\)/.test(code.slice(code.indexOf('function dayStats'), code.indexOf('function dayStats') + 900)));
});
test('Pump leads with the amount; When?, side only with the setting, timer link, no steppers', () => {
  const p = code.slice(code.indexOf('function pumpSheet'), code.indexOf('const SUPP_RX') > 0 ? code.indexOf('const SUPP_RX') : undefined);
  assert.ok(p.indexOf("amtChips('pa')") < p.indexOf("whenRow('pw')") && p.indexOf("whenRow('pw')") < p.indexOf('<details class="more"'));
  assert.ok(/sideRow\('data-ps',side/.test(p) && !/lastPumpSide|class="amount"|aMinus/.test(p) && /Start a timer instead/.test(p));
});
test('Bottle: How much? chips then When?; milk and note under + Milk type or note', () => {
  const b = code.slice(code.indexOf('function bottleSheet'), code.indexOf('/* ---- breastfeeding: how long')>-1 ? code.indexOf('/* ---- breastfeeding: how long') : code.indexOf('const FEED_PICKS'));
  assert.ok(b.indexOf("amtChips('ba')") < b.indexOf("whenRow('bw')") && b.indexOf("whenRow('bw')") < b.indexOf('<details class="more"') && b.indexOf('<details class="more"') < b.indexOf('What was in the bottle?') && !/aMinus|class="amount"/.test(b));
});
test('Medicine: name, dose, time and the Today checkbox stay; how given, which milk, link to bottle are under More details', () => {
  const m = code.slice(code.indexOf('function medSheet'), code.indexOf('/* ---- quick "15 / 30 / 60'));
  assert.ok(m.indexOf('id="mSupp"') < m.indexOf('id="mMore"') && m.indexOf('id="mMore"') < m.indexOf('data-mh="dropper"') && m.indexOf('id="mMore"') < m.indexOf('data-mk="Formula"') && m.indexOf('id="mMore"') < m.indexOf('id="mFeedBox"'));
  assert.ok(m.indexOf('id="mDose"') > m.indexOf('</details>') && /Supplement · show on Today/.test(m) && /\['Vitamin D','Tylenol'\]/.test(code));
});
test('web-v49: version in step with the service worker', () => {
  assert.equal(html.match(/WEB_VERSION='(web-v\d+)'/)[1], 'web-v54');
  assert.ok(/little-days-v54/.test(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8')));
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
  assert.equal(sleepGlance(null, { end: NOW - 20000 }, NOW), 'Just woke up');
  assert.equal(sleepGlance({ start: NOW - 5000 }, null, NOW), 'Just fell asleep');
  assert.equal(sleepGlance(null, null, NOW), 'No sleep yet');
  for (const x of [0, 1000, 59000, 60000, 3600000]) assert.ok(!/\b0m\b/.test(sleepGlance(null, { end: NOW - x }, NOW)));
});
test('Sleep: home button stays "Sleep", one sheet for logging and editing, titled "Log a sleep" / "Edit sleep"', () => {
  assert.ok(/<b id="sleepLbl">Sleep<\/b>/.test(html));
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
  assert.ok(/const WHEN_AGO=\[15,30,60,120\]/.test(html) && /\['Just now'\]\.concat\(WHEN_AGO\.map\(m=>durMin\(m\)\+' ago'\)\)/.test(html) && /--cols:3/.test(html) && />Pick time</.test(html) && !/--cols:5/.test(html));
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

test('editing a saved breast, bottle, pump or diaper opens the same chip sheet', () => {
  assert.ok(/if\(e\.type==='feed'&&e\.subtype==='breast'&&e\.end\)return breastSheet\(e\)/.test(code));
  assert.ok(/if\(e\.type==='feed'&&e\.subtype==='bottle'&&e\.end\)return bottleSheet\(e\)/.test(code));
  assert.ok(/if\(e\.type==='pump'&&e\.end\)return pumpSheet\(e\)/.test(code));
  assert.ok(/if\(e\.type==='diaper'\)return diaperSheet\(e\)/.test(code));
  const b = code.slice(code.indexOf('function bottleSheet'), code.indexOf('function breastSheet')>0?code.indexOf('/* ---- breastfeeding: how long'):undefined);
  assert.ok(/Edit bottle/.test(b) && b.indexOf("amtChips('ba')") < b.indexOf("whenRow('bw')") && /moreLbl\.bottle/.test(b));
});
test('per-sheet labels: short, no "More details", no pediatrician wording', () => {
  assert.ok(/diaper:'\+ Color or note'/.test(html) && /bottle:'\+ Milk type or note'/.test(html) && /pump:'\+ Minutes or note'/.test(html) && /med:'\+ How given or note'/.test(html));
  assert.ok(/breastMore=force=>sidesOn\(\)\|\|force\?'\+ Side or note':'\+ Note'/.test(html));
  const sheets = ['function bottleSheet','function breastSheet','function pumpSheet','function diaperSheet','function medSheet'];
  // "More details" must not appear as a visible label in those sheets (comments are ok)
  for (const n of ['bottleSheet','breastSheet','pumpSheet','diaperSheet','medSheet','poopDetailsSheet']) {
    const i = code.indexOf('function '+n);
    const j = code.indexOf('\nfunction ', i+10);
    const body = code.slice(i, j>0?j:i+4000);
    assert.ok(!/>More details</.test(body), n+' still has a More details label');
    const summaries = body.match(/<summary>[^<]+/g) || [];
    for (const sm of summaries) assert.ok(!/pediatrician|doctor/i.test(sm), n+' summary mentions the pediatrician: '+sm);
  }
});
test('When? is two even rows of three, including 2h ago, labels on one line', () => {
  assert.deepEqual(html.match(/const WHEN_AGO=\[([^\]]*)\]/)[1].split(',').map(Number), [15, 30, 60, 120]);
  assert.ok(/white-space:nowrap/.test(html.slice(html.indexOf('.chips.wake'), html.indexOf('.chips.wake')+180)));
});
test('Reports: Last 24 hours is one even row of four (Feeds, Wet, Dirty, Sleep) that can hold 12h 54m', () => {
  assert.ok(/l24grid\.four\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/.test(html));
  assert.ok(/\['🍼','Feeds'/.test(html) && /\['💧','Wet'/.test(html) && /\['💩','Dirty'/.test(html) && /\['🌙','Sleep'/.test(html));
  assert.ok(/\.l24t \.v\{[^}]*white-space:nowrap/.test(html));
});
test('toast action labels stay on one line', () => {
  assert.ok(/\.toast \.undo\{[^}]*white-space:nowrap/.test(html));
});

test('Reports: pumped chart title and bar labels include oz or ml', () => {
  assert.ok(/id="pumpTitle"/.test(html) && /Pumped \(oz\) per day/.test(html));
  assert.ok(/Pumped \(ml\) per day/.test(html) && /\+' oz'/.test(html) && /\+' ml'/.test(html));
});
test('Reports: diaper legend is Wet / Dirty / Both, never Pee / Poop', () => {
  const r = html.slice(html.indexOf('id="chDiapers"'), html.indexOf('id="pumpCard"'));
  assert.ok(/>Wet</.test(r) && />Dirty</.test(r) && />Both</.test(r) && !/>Pee</.test(r) && !/>Poop</.test(r));
});
test('Reports poop card and PDF show only Colors logged; texture and amount stay in CSV path only', () => {
  assert.ok(/Colors logged · last 7 days/.test(html) && !/Poop details · last 7 days/.test(html));
  const card = html.slice(html.indexOf('function renderPoop'), html.indexOf('function bars'));
  assert.ok(/poopCounts\(r,'color'\)/.test(card) && !/poopCounts\(r,'texture'\)/.test(card) && !/pediatrician/i.test(card));
  assert.ok(!/poopColorsLine/.test(card), 'the dated Colors logged line is not on the Reports card');
  const doc = html.slice(html.indexOf('function docText'), html.indexOf('function closeDoc'));
  assert.ok(/COLORS LOGGED/.test(doc) && !/\['color','texture','amount'\]/.test(doc));
  assert.ok(!/poopColorsLine/.test(doc), 'the dated Colors logged line is not in the text export');
  const pdf = html.slice(html.indexOf('function renderDoc'), html.indexOf('function closeDoc'));
  assert.ok(/Color on \$\{colored\} of \$\{pr.dirty\}/.test(pdf) && !/poopColorsLine/.test(pdf), 'the PDF keeps the summary and drops the dated duplicate');
  assert.ok(/function csvText/.test(html)); // CSV export remains; describe() still includes texture/amount of saved entries
});
test('Reports view can scroll the last card fully above the tab bar', () => {
  assert.ok(/padding-bottom:calc\(128px \+ env\(safe-area-inset-bottom\)\)/.test(html));
});
test('Reports: units stay obvious (oz/ml, durations) in the compact rows, detail tiles and averages', () => {
  assert.ok(/Nursing time/.test(html) && /in the last 24 hours/.test(html) && /bottleTotal\(t24\)/.test(html));
  assert.ok(/feeds a day/.test(html) && /of sleep a day/.test(html));
});

// ---- web-v49: Today D2 (Jess's pick) ----
const today = html.slice(html.indexOf('<section class="view on" id="v-today">'), html.indexOf('<section class="view" id="v-reports">'));
test('web-v49 Today: next-feed bar, 3 side-by-side buttons with last times, Meds row, Same bottle again, count card, day log, in that order', () => {
  const order = ['id="feedDue"', 'id="bFeed"', 'id="bDiaper"', 'id="bSleep"', 'id="medRow"', 'id="todayAgain"', 'id="countCard"', 'id="dayLog"', 'id="timeline"'].map((x) => today.indexOf(x));
  assert.ok(order.every((x) => x > 0) && order.every((x, i, a) => !i || x > a[i - 1]), String(order));
  for (const id of ['sFeed', 'sDiaper', 'sSleep', 'prevDay', 'nextDay', 'dayTitle', 'daySub', 'daySum', 'cntToday', 'cnt24', 'cntSub', 'cntGrid']) assert.ok(new RegExp('id="' + id + '"').test(today), id);
  for (const gone of [/class="glance"/, /id="gFeed"/, /id="l24card"/, /id="goalsCard"/, /id="suppChips"/, /id="lastMed"/, /id="logRow"/, /id="addMed"/, /class="act /, /id="v-log"/]) assert.doesNotMatch(html.slice(html.indexOf('<div class="wrap hidden" id="app">'), html.indexOf('<section class="view" id="v-reports">')), gone, String(gone));
  assert.equal((today.match(/class="bigbtn /g) || []).length, 3);
  assert.ok(/\.big\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/.test(html), 'the 3 buttons are an even 3-column grid');
});
test('web-v49: header has no "Day N"; the demo banner is one slim line; Logging as is one line under the header, not on Family', () => {
  assert.ok(!/' · Day '/.test(code.slice(code.indexOf("$('#hage')"), code.indexOf("$('#hage')") + 200)));
  assert.ok(/<b>Demo mode<\/b>/.test(html));
  const app = html.slice(html.indexOf('<div class="wrap hidden" id="app">'));
  assert.ok(app.indexOf('id="whoBar"') > app.indexOf('</header>') && app.indexOf('id="whoBar"') < app.indexOf('id="v-today"'));
  assert.ok(!/id="whoBar"/.test(html.slice(html.indexOf('<section class="view" id="v-family">'))), 'no second Logging as on Family');
  assert.ok(/id="syncNote"/.test(html) && /classList\.toggle\('hidden',!\(o\|\|q\)\)/.test(code), 'offline note shows only when offline or waiting to sync');
});
test('web-v49: day summary line (shown for other days) keeps the duration format', () => {
  const f = vm.runInContext('(' + code.match(/function sumLine\(r\)\{[\s\S]*?\n/)[0].replace(/\n$/, '') + ')', Object.assign(ctx, { dur: (ms) => { const m = Math.round(ms / 6e4); return m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''); } }));
  assert.equal(f({ feeds: 5, pee: 4, poop: 0, both: 1, sleepMs: (7 * 60 + 21) * 6e4 }), '5 feeds · 5 wet · 1 dirty · 7h 21m sleep');
  assert.equal(f({ feeds: 1, pee: 0, poop: 0, both: 0, sleepMs: 0 }), '1 feed · 0 wet · 0 dirty');
});
test('web-v49: Same bottle again is on Today (and still in the Bottle sheet for new entries)', () => {
  const b = code.slice(code.indexOf('function bottleSheet'), code.indexOf('function bottleSheet') + 700);
  assert.ok(/const lb=edit\?null:lastBottle\(\)/.test(b) && /\$\{lb\?againHtml\(lb\):''\}/.test(b));
  assert.ok(/\$\('#bAgain'\)\.onclick=\(\)=>\{closeSheet\(\);repeatBottle\(\)\}/.test(code));
  assert.ok(/\$\('#todayAgain'\)\.onclick=\(\)=>repeatBottle\(\)/.test(code) && /\$\('#todayAgain'\)\.classList\.toggle\('hidden',!lb\)/.test(code));
});
test('web-v49: the next-feed bar is its own row above the buttons, only when the alarm is on, and taps to log a feed', () => {
  const d = code.slice(code.indexOf('function renderDue'), code.indexOf('function renderDue') + 900);
  assert.ok(/Next feed in \$\{dur\(i\.left\)\}/.test(d) && /i\.state==='feeding'/.test(d) && /classList\.toggle\('hidden',!i\)/.test(d));
  assert.ok(/\$\('#feedDue'\)\.onclick=\(\)=>feedStart\(\)/.test(code));
});

// ---- web-v46: Reports C ----
const rep = html.slice(html.indexOf('<section class="view" id="v-reports">'), html.indexOf('<section class="view" id="v-detail">'));
test('web-v46 Reports: 24h row, week table, pediatrician card right under it, then compact rows', () => {
  const order = ['id="r24"', 'id="wkTable"', 'id="avgText"', 'id="docBtn"', 'id="copySum"', 'id="csvBtn"', 'id="moreRows"'].map((x) => rep.indexOf(x));
  assert.ok(order.every((x) => x > 0) && order.every((x, i, a) => !i || x > a[i - 1]), String(order));
  for (const gone of [/id="totals24"/, /id="totals"/, /Today so far/, /id="chFeeds"/, /id="growthCard"/]) assert.doesNotMatch(rep, gone, String(gone));
  assert.ok(/Print or share summary/.test(rep) && /Copy summary/.test(rep) && /Export all \(CSV\)/.test(rep));
});
test('web-v46 Reports: week table has Feeds / Wet / Dirty / Sleep, today highlighted, a tap opens that day\'s log', () => {
  assert.ok(/<span>Feeds<\/span><span>Wet<\/span><span>Dirty<\/span><span>Sleep<\/span>/.test(rep));
  const r = code.slice(code.indexOf('function renderReports'), code.indexOf('function renderReports') + 3000);
  assert.ok(/class="wk\$\{x\.i\?'':' today'\}"/.test(r) && /openLog\(\+b\.dataset\.off,'reports'\)/.test(r));
  assert.ok(/\.wk\.today\{background:var\(--lav\)/.test(html) && /\.wk\{[^}]*min-height:44px/.test(html));
});
test('web-v46 Reports: nothing lost. Every chart, the totals, colors and growth sit one tap deeper', () => {
  const det = html.slice(html.indexOf('<section class="view" id="v-detail">'), html.indexOf('<section class="view" id="v-family">'));
  for (const id of ['chFeeds', 'chDiapers', 'chPump', 'poopDet', 'chSleep', 'growthCard', 'gAdd', 'detTotals']) assert.ok(new RegExp('id="' + id + '"').test(det), id);
  for (const t of ['charts', 'bottle', 'nursing', 'pumped', 'colors', 'growth']) assert.ok(new RegExp(t + ":\\{t:").test(code), t);
  assert.ok(/Today' \)?\+' so far'|' so far'/.test(code), 'Today so far totals stay in the detail screens');
});


test('web-v48: the toast with buttons never reuses the Today big-button class (.act painted its text ink-on-ink); no + circles on the three Today buttons', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.ok(!/\.toast\.act\b|classList\.(add|remove)\([^)]*'act'/.test(html));
  assert.ok(/\.toast\.hasact/.test(html));
  const today = html.slice(html.indexOf('<div class="big">'), html.indexOf('<button class="fixend'));
  assert.equal((today.match(/class="plus/g) || []).length, 0);
  assert.ok(/id="bFeed" aria-label="Log a feed"/.test(today) && /id="bDiaper" aria-label="Log a diaper"/.test(today));
});
