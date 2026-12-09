// web-v51: nursing side (option C). Sides shown by default on the Breast tab, "Hide sides" link, "Start on X" hint,
// and the setting shared for each baby (babies.track_side: null = not set = on).
// Run: node --test tests/*.test.js
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
const mig = fs.readFileSync(path.join(__dirname, '..', 'supabase', '013_track_side.sql'), 'utf8');
const block = html.match(/\/\* SIDESET-START \*\/([\s\S]*?)\/\* SIDESET-END \*\//)[1];
const lastSideFn = html.slice(html.indexOf('function lastSide()'), html.indexOf('function nextSide()'));
const nextSideFn = html.slice(html.indexOf('function nextSide()'), html.indexOf('\n', html.indexOf('function nextSide()')));

// a tiny world: MODE, D (baby), P (device prefs), and stubbed storage/network
function world({ mode = 'demo', baby = {}, P = {}, cloudError = null } = {}) {
  const calls = [];
  const ctx = {
    MODE: mode, D: { baby: Object.assign({ id: 'b1' }, baby) }, P: Object.assign({}, P), calls,
    savePrefs() { calls.push('savePrefs'); }, saveDemo() { calls.push('saveDemo'); }, render() { calls.push('render'); }, toast() {},
    sb: { from: () => ({ update: (v) => ({ eq: () => { calls.push(['cloud', v]); return Promise.resolve({ error: cloudError }); } }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(block + '\n' + lastSideFn + '\n' + nextSideFn + '\nthis.sidesOn=sidesOn;this.setSides=setSides;this.migrateSideSetting=migrateSideSetting;this.startOnHint=startOnHint;', ctx);
  return ctx;
}
const J = (x) => JSON.parse(JSON.stringify(x));

test('default: a baby with no setting (null) shows sides', () => {
  assert.equal(world({ baby: { track_side: null } }).sidesOn(), true);
  assert.equal(world({ baby: {} }).sidesOn(), true);
});
test('explicit on / off on the baby row', () => {
  assert.equal(world({ baby: { track_side: true } }).sidesOn(), true);
  assert.equal(world({ baby: { track_side: false } }).sidesOn(), false);
});
test('existing users: old device setting turned ON stays on; old default (false) does not count as a choice', () => {
  assert.equal(world({ baby: { track_side: null }, P: { trackSide: true } }).sidesOn(), true);
  assert.equal(world({ baby: { track_side: null }, P: { trackSide: false } }).sidesOn(), true);
});
test('baby row wins over the old device setting', () => {
  assert.equal(world({ baby: { track_side: false }, P: { trackSide: true } }).sidesOn(), false);
});
test('cloud: Hide sides writes track_side=false to the shared baby row', async () => {
  const w = world({ mode: 'cloud', baby: { track_side: null } });
  await w.setSides(false, true);
  assert.deepEqual(J(w.calls.filter(Array.isArray)), [['cloud', { track_side: false }]]);
  assert.equal(w.D.baby.track_side, false);
});
test('cloud offline: the change is kept on this phone per baby until it syncs', async () => {
  const w = world({ mode: 'cloud', baby: { track_side: null }, cloudError: { message: 'offline' } });
  await w.setSides(false, true);
  assert.equal(w.P.sideLocal.b1, false);
  assert.equal(w.sidesOn(), false);
});
test('demo: the setting is kept on the demo baby on this device', async () => {
  const w = world({ mode: 'demo' });
  await w.setSides(false, true);
  assert.equal(w.D.baby.track_side, false);
  assert.ok(w.calls.includes('saveDemo'));
  assert.equal(w.calls.filter(Array.isArray).length, 0, 'no network in demo');
});
test('old device setting ON is carried into the shared baby row once', async () => {
  const w = world({ mode: 'cloud', baby: { track_side: null }, P: { trackSide: true } });
  await w.migrateSideSetting();
  assert.deepEqual(J(w.calls.filter(Array.isArray)), [['cloud', { track_side: true }]]);
  assert.equal(w.P.trackSide, undefined);
});
test('"Start on" is the opposite of the side the last feed ended on', () => {
  const w = world();
  w.D.entries = [{ type: 'feed', subtype: 'breast', end: 100, details: { left: 420, right: 780, lastSide: 'R' } }];
  assert.match(w.startOnHint(), /Start on Left/);
  w.D.entries = [{ type: 'feed', subtype: 'breast', end: 100, details: { left: 600, right: 0, lastSide: 'L' } }];
  assert.match(w.startOnHint(), /Start on Right/);
});
test('Hide sides link and Start on hint are in the Breast sheet and the timer; pump follows the same setting without the nursing hint', () => {
  const b = html.slice(html.indexOf('function breastSheet'), html.indexOf('function breastTimerSheet'));
  const t = html.slice(html.indexOf('function breastTimerSheet'), html.indexOf('function pumpSheet'));
  const p = html.slice(html.indexOf('function pumpSheet'), html.indexOf('function pumpSheet') + 6000);
  assert.ok(b.includes("hide:edit?'':'hideSidesB'")); assert.match(b, /bindHideSides\('hideSidesB'/);
  assert.match(t, /startOnHint\('tmHint'\)/); assert.match(t, /hideSidesLink\('hideSidesT'\)/);
  assert.match(p, /sideRow\('data-ps',side,edit&&side,\{hint:false\}\)/);
  assert.ok(!/Last: \$\{ls/.test(html));
});
test('Hide sides offers Undo (v48 .hasact toast)', () => {
  assert.match(block, /toastActs\('Sides hidden for this baby',\[\{label:'Undo'/);
});
test('migration 013: nullable boolean on babies, additive and backward compatible', () => {
  assert.match(mig, /alter table public\.babies add column if not exists track_side boolean;/);
  assert.ok(!/not null|drop |default/i.test(mig.replace(/--.*$/gm, '')), 'no NOT NULL, no default, no drops');
});
test('no service-role key in the app', () => {
  assert.ok(!/service_role/.test(html));
});
test('web-v51 version is in step with the service worker cache', () => {
  assert.ok(/const WEB_VERSION='web-v53'/.test(html) && /little-days-v53/.test(sw));
});
