// web-v49 Today (Jess's pick, "D2"): Today / Last 24h count card, the Meds & supplements row, and the conditional "Logging as" line.
// Run: node --test tests/*.test.js
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.replace(/\/\*[\s\S]*?\*\//g, '');
const block = (a, b) => html.match(new RegExp('\\/\\* ' + a + '[\\s\\S]*?\\*\\/([\\s\\S]*?)\\/\\* ' + b + ' \\*\\/'))[1];
const fm = html.match(/\/\* FMT_START[\s\S]*?\*\/([\s\S]*?)\/\* FMT_END \*\//);
const ctx = { Date, Object, Math, String }; vm.createContext(ctx);
vm.runInContext("const pad=n=>String(n).padStart(2,'0');\n" + fm[1] + '\n' + block('COUNTS-START', 'COUNTS-END') + '\n' + block('MEDROW-START', 'MEDROW-END') + '\nthis.countTiles=countTiles;this.countSub=countSub;this.medRowText=medRowText;this.dur=dur;', ctx);
const { countTiles, countSub, medRowText, dur } = ctx;
const sleepCell = (ms) => (ms < 6e4 ? '—' : dur(ms));
const J = (x) => JSON.parse(JSON.stringify(x));

test('count card: Today and Last 24h show the same four tiles (Feeds, Wet, Dirty, Sleep), wet and dirty include "both"', () => {
  const t = countTiles({ feeds: 5, pee: 4, poop: 0, both: 1, sleepMs: (7 * 60 + 21) * 6e4 }, sleepCell);
  assert.deepEqual(J(t.map((x) => x[1])), ['Feeds', 'Wet', 'Dirty', 'Sleep']);
  assert.deepEqual(J(t.map((x) => x[2])), [5, 5, 1, '7h 21m']);
  const l = countTiles({ feeds: 8, pee: 6, poop: 0, both: 2, sleepMs: (10 * 60 + 51) * 6e4 }, sleepCell);
  assert.deepEqual(J(l.map((x) => x[1])), J(t.map((x) => x[1])));
  assert.deepEqual(J(l.map((x) => x[2])), [8, 8, 2, '10h 51m']);
  assert.equal(t.length % 2, 0, 'even 2x2 grid');
});
test('count card: durations read 45m / 1h 15m, never 0m', () => {
  assert.equal(countTiles({ feeds: 0, pee: 0, poop: 0, both: 0, sleepMs: 45 * 6e4 }, sleepCell)[3][2], '45m');
  assert.equal(countTiles({ feeds: 0, pee: 0, poop: 0, both: 0, sleepMs: 75 * 6e4 }, sleepCell)[3][2], '1h 15m');
  assert.equal(countTiles({ feeds: 0, pee: 0, poop: 0, both: 0, sleepMs: 0 }, sleepCell)[3][2], '—');
});
test('count card: the "since … yesterday" subtitle only for Last 24h', () => {
  const ft = (d) => d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  const now = new Date(2026, 11, 2, 15, 0).getTime();
  assert.equal(countSub('24h', now, ft), 'since 15:00 yesterday');
  assert.equal(countSub('today', now, ft), '');
});
test('count card markup: equal-width two-segment toggle, Today selected by default, tabs with aria-selected', () => {
  assert.ok(/<button role="tab" class="on" id="cntToday" data-cnt="today" aria-selected="true"[^>]*>Today<\/button><button role="tab" id="cnt24" data-cnt="24h" aria-selected="false"[^>]*>Last 24h<\/button>/.test(html));
  assert.ok(/\.mcount \.seg\{margin:0;display:grid;grid-template-columns:1fr 1fr/.test(html), 'equal widths');
  assert.ok(/\.mcount \.mgrid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/.test(html), '2x2 grid');
  assert.ok(/let cntMode='today'/.test(code));
  assert.ok(/r=is24\?dayStats\(now-864e5,now\):dayStats\(curWindow\(\)\.getTime\(\),now\)/.test(code), 'Today counts the current day window, Last 24h the rolling 24 hours');
});
test('Meds row: "X of Y given today" when there are supplements, else the last medicine, else a plain prompt', () => {
  const ago = () => '3h ago';
  assert.equal(medRowText(['Vitamin D', 'Iron', 'Probiotic'], 2, null, ago), '2 of 3 given today');
  assert.equal(medRowText(['Vitamin D'], 0, null, ago), '0 of 1 given today');
  assert.equal(medRowText([], 0, { start: 0, details: { name: 'Tylenol' } }, ago), 'Last: Tylenol · 3h ago');
  assert.equal(medRowText([], 0, null, ago), 'Log a medicine or supplement');
});
test('Meds sheet: big full-width rows, one tap logs a supplement not yet given, given ones open details, plus Other medicine', () => {
  const m = code.slice(code.indexOf('function medsSheet'), code.indexOf('function medsSheet') + 3000);
  assert.ok(/class="mrow done"/.test(m) && /Not yet today/.test(m) && /class="go" data-ms=/.test(m) && /data-msd=/.test(m) && /Log now/.test(m) && /id="addMed"/.test(m) && /id="msAgain"/.test(m));
  assert.ok(/if\(suppToday\(n\)\)suppDetail\(n\);else\{closeSheet\(\);suppTapAt=0;quickLogSupp\(n\)\}/.test(m));
  assert.ok(/\.mrow\{[^}]*min-height:76px/.test(html) && /\.mrow \.go\{[^}]*min-height:44px/.test(html));
  assert.ok(/\$\('#medRow'\)\.onclick=medsSheet/.test(code));
  assert.ok(/SUPP_NOTE/.test(m), 'no dosing advice note stays');
});
test('Logging as: one compact line, shown only with more than one caregiver, select 44pt and truncates long names', () => {
  const w = code.slice(code.indexOf('function renderWho'), code.indexOf('function renderWho') + 1600);
  assert.ok(/many=D\.people\.length>1/.test(w) && /classList\.toggle\('hidden',!\(many&&onToday\)\)/.test(w));
  assert.ok(/<select id="whoSel">/.test(w) && /<label for="whoSel">Logging as<\/label>/.test(w));
  assert.ok(/\.who select\{[^}]*min-height:44px[^}]*text-overflow:ellipsis/.test(html) && /\.who select\{[^}]*min-width:0/.test(html));
  assert.ok(/\.who\{[^}]*background:none;box-shadow:none/.test(html), 'no extra card');
  assert.ok(/function setView\([^)]*\)\{[^\n]*renderWho\(\)/.test(code), 'it only shows on Today');
});
test('every entry records who logged it; with one caregiver it is that caregiver automatically', () => {
  const a = code.slice(code.indexOf('function addEntry'), code.indexOf('function addEntry') + 400);
  assert.ok(/if\(MODE==='demo'&&D\.people\.length&&!D\.people\.some\(c=>c\.id===D\.me\)\)D\.me=D\.people\[0\]\.id;/.test(a));
  assert.ok(/e\.by=D\.me/.test(a));
  // run it: one caregiver, stale "me" -> tagged with the only caregiver
  const c2 = { MODE: 'demo', D: { me: 'gone', people: [{ id: 'c1', name: 'Mom' }], entries: [] }, uuid: () => 'id1', saveDemo() {}, render() {}, Q: [], saveQ() {}, flushQueue() {}, window: {}, guardLog() { return true; } };
  vm.createContext(c2); vm.runInContext(a.replace(/\n$/, '').match(/function addEntry[\s\S]*?\n\}|function addEntry[^\n]*\n[^\n]*\n[^\n]*/)[0] + '\naddEntry({type:"diaper",start:1,end:1});', c2);
  assert.equal(c2.D.entries[0].by, 'c1');
});
test('web-v49 version is in step with the service worker cache', () => {
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  assert.ok(/const WEB_VERSION='web-v57'/.test(html) && /little-days-v57/.test(sw));
});
