// Duration formatter tests. Run: node --test tests/
// The formatter lives inline in index.html between FMT_START and FMT_END; this loads that block in a sandbox.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = html.match(/\/\* FMT_START[\s\S]*?\*\/([\s\S]*?)\/\* FMT_END \*\//);
assert.ok(m, 'formatter block found in index.html');
const ctx = { Date }; vm.createContext(ctx);
vm.runInContext("const pad=n=>String(n).padStart(2,'0');\n" + m[1] + '\nthis.durMin=durMin;this.dur=dur;this.clock=clock;this.ago=ago;', ctx);
const { durMin, dur, clock, ago } = ctx; const MIN = 6e4;

test('under 60 minutes: "45m"', () => { assert.equal(durMin(0), '0m'); assert.equal(durMin(1), '1m'); assert.equal(durMin(5), '5m'); assert.equal(durMin(45), '45m'); assert.equal(durMin(59), '59m'); });
test('60 minutes or more: "1h 15m"', () => { assert.equal(durMin(60 + 15), '1h 15m'); assert.equal(durMin(75), '1h 15m'); assert.equal(durMin(125), '2h 5m'); assert.equal(durMin(14 * 60 + 18), '14h 18m'); });
test('exact hours: "2h"', () => { assert.equal(durMin(60), '1h'); assert.equal(durMin(120), '2h'); assert.equal(durMin(180), '3h'); });
test('never a leading zero', () => { for (let i = 0; i < 1500; i++) assert.ok(!/(^|\s)0\d/.test(durMin(i)), durMin(i)); assert.equal(durMin(65), '1h 5m'); assert.equal(durMin(124), '2h 4m'); });
test('rounds to the nearest minute, and bad input is 0m', () => { assert.equal(durMin(59.6), '1h'); assert.equal(durMin(74.4), '1h 14m'); assert.equal(durMin(-5), '0m'); assert.equal(durMin(NaN), '0m'); assert.equal(durMin(undefined), '0m'); });
test('dur(ms) takes milliseconds and uses the same rule', () => { assert.equal(dur(45 * MIN), '45m'); assert.equal(dur(75 * MIN), '1h 15m'); assert.equal(dur(2 * 60 * MIN), '2h'); assert.equal(dur(64 * MIN), '1h 4m'); assert.equal(dur(-1000), '0m'); });
test('ago(): same rule plus "ago", and "just now" under a minute', () => { const n = Date.now(); assert.equal(ago(n - 10 * 1000), 'just now'); assert.equal(ago(n - 45 * MIN), '45m ago'); assert.equal(ago(n - 64 * MIN), '1h 4m ago'); assert.equal(ago(n - 2 * 60 * MIN), '2h ago'); });
test('timer clock: m:ss under an hour (seconds keep their zero), then hours and minutes', () => { assert.equal(clock(5 * 1000), '0:05'); assert.equal(clock((5 * 60 + 3) * 1000), '5:03'); assert.equal(clock((29 * 60 + 46) * 1000), '29:46'); assert.equal(clock((75 * 60 + 10) * 1000), '1h 15m'); assert.equal(clock(3600 * 1000), '1h'); });
test('no raw "NN min" duration strings are left in the app code', () => { const code = html.replace(/\/\*[\s\S]*?\*\//g, ''); assert.ok(!/\+\s*' min'/.test(code), "found + ' min'"); assert.ok(!/padStart\(2,'0'\)\+'m/.test(code)); });
