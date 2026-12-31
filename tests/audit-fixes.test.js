// Security-audit follow-ups: invite codes, CSV formula guard, local Supabase bundle,
// Dependabot, and the iOS privacy manifest. Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');
const sw = read('sw.js');
const mig = read('supabase/018_invite_code_hardening.sql');
const pkg = JSON.parse(read('ios-app/package.json'));

test('invite migration is 018, single-use, 12 characters, 48 hours, with rollback notes', () => {
  assert.match(mig, /migration 018/);
  assert.match(mig, /add column if not exists used_at timestamptz/);
  assert.match(mig, /add column if not exists used_by uuid/);
  assert.match(mig, /code ~ '\^\[A-Z0-9\]\{6\}\$' or code ~ '\^\[A-Z0-9\]\{12\}\$'/);
  assert.match(mig, /generate_series\(0, 11\)/);
  assert.match(mig, /interval '48 hours'/);
  assert.match(mig, /create trigger invites_server_defaults/);
  assert.match(mig, /for update/);
  assert.match(mig, /used_at is not null/);
  assert.match(mig, /baby_members is not modified|Nobody is removed/);
  assert.match(mig, /join_baby_with_code\(p_code text\) returns uuid/);
  assert.match(mig, /ROLLBACK/);
  assert.match(mig, /interval '7 days'/);
  assert.match(mig, /drop column if exists used_by/);
  assert.doesNotMatch(mig, /random\(\)/);
  assert.match(mig, /gen_random_uuid\(\)/);
  assert.match(mig, /set search_path = ''/);
  assert.match(mig, /security definer/);
  assert.match(mig, /revoke execute on function private\.join_baby_with_code\(text\) from public, anon/);
});

test('the app still joins with join_baby_with_code and accepts old and new codes', () => {
  assert.match(html, /rpc\('join_baby_with_code',\{code\}\)/);
  assert.match(html, /function prettyCode/);
  assert.match(html, /maxlength="18"/);
  assert.doesNotMatch(html, /maxlength="7"/);
  const join = html.slice(html.indexOf('id="sCode"'), html.indexOf('id="sJoin"'));
  assert.doesNotMatch(join, /6-letter|6 letters|ABC123/);
  assert.doesNotMatch(html, /const JOIN_FAIL="[^"]*(6 letter|7 days)/);
  assert.match(html, /Type the invite code\./);
  assert.match(html, /A code works once\./);
  assert.match(html, /Works once/);
  const ctx = {};
  vm.createContext(ctx);
  const at = html.indexOf('function prettyCode');
  const fn = html.slice(at, html.indexOf('\n', at));
  vm.runInContext(fn + '\nthis.prettyCode=prettyCode;', ctx);
  assert.equal(ctx.prettyCode('abcd2345efgh'), 'ABCD-2345-EFGH');
  assert.equal(ctx.prettyCode('ABCD-2345-EFGH'), 'ABCD-2345-EFGH');
  assert.equal(ctx.prettyCode('ab c1'), 'ABC1');
  assert.equal(ctx.prettyCode('DEMO42'), 'DEMO42');
});

test('CSV cells that start with a formula character stay readable and are not formulas', () => {
  const start = html.indexOf('function csvCell');
  const end = html.indexOf('\n$(\'#csvBtn\')', start);
  assert.ok(start > 0 && end > start);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + '\nthis.csvCell=csvCell;', ctx);
  const { csvCell } = ctx;
  const open = (s) => { const q = csvCell(s); assert.equal(q[0], '"'); assert.equal(q.at(-1), '"'); return q.slice(1, -1).replace(/""/g, '"'); };
  for (const ch of ['=', '+', '-', '@', '\t', '\r']) {
    const raw = ch + '1+1';
    const inner = open(raw);
    assert.equal(inner, "'" + raw, 'prefix keeps the original text for ' + JSON.stringify(ch));
    assert.ok(!/^[=\+\-@\t\r]/.test(inner));
  }
  assert.equal(open(' =1+1'), "' =1+1");
  assert.equal(open('\t=cmd'), "'\t=cmd");
  assert.equal(open('Olive'), 'Olive');
  assert.equal(open('note = fine'), 'note = fine');
  assert.equal(open('say "hi"'), 'say "hi"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.match(html, /rows\.map\(r=>r\.map\(csvCell\)/);
});

test('the website loads a pinned local Supabase bundle, not esm.sh', () => {
  assert.match(html, /const SUPABASE_CDN='\.\/vendor\/supabase\.js';/);
  assert.doesNotMatch(html, /esm\.sh/);
  assert.doesNotMatch(sw, /esm\.sh/);
  assert.match(sw, /\.\/vendor\/supabase\.js/);
  assert.doesNotMatch(read('privacy.html'), /esm\.sh/);
  const bundle = read('vendor/supabase.js');
  assert.match(bundle, new RegExp('@supabase/supabase-js ' + pkg.devDependencies['@supabase/supabase-js'].replace(/[.]/g, '\\.')));
  assert.match(bundle, /createClient/);
  const cfg = read('_config.yml');
  assert.ok(!/^[\s]*-\s+vendor\s*$/m.test(cfg), 'Jekyll must not exclude the whole vendor folder');
  assert.match(cfg, /vendor\/supabase\.js/);
});

test('Dependabot checks npm and GitHub Actions weekly, and groups the noisy updates', () => {
  const yml = read('.github/dependabot.yml');
  assert.match(yml, /package-ecosystem:\s*npm/);
  assert.match(yml, /directory:\s*\/ios-app/);
  assert.match(yml, /package-ecosystem:\s*github-actions/);
  assert.match(yml, /directory:\s*\//);
  assert.equal((yml.match(/interval:\s*weekly/g) || []).length, 2);
  assert.match(yml, /npm-minor-and-patch/);
  assert.match(yml, /update-types:/);
  assert.match(yml, /- minor/);
  assert.match(yml, /- patch/);
  assert.match(yml, /github-actions:/);
});

test('the iOS privacy manifest is in the app target, tracking is off, and the declared data matches the policy', () => {
  const plist = read('ios-app/ios/App/App/PrivacyInfo.xcprivacy');
  const proj = read('ios-app/ios/App/App.xcodeproj/project.pbxproj');
  assert.match(plist, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(plist, /<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/);
  assert.doesNotMatch(plist, /NSPrivacyCollectedDataTypePurposeThirdPartyAdvertising|NSPrivacyCollectedDataTypePurposeDeveloperAdvertising|NSPrivacyCollectedDataTypeAdvertisingData/);
  for (const type of [
    'NSPrivacyCollectedDataTypeEmailAddress',
    'NSPrivacyCollectedDataTypeName',
    'NSPrivacyCollectedDataTypeHealth',
    'NSPrivacyCollectedDataTypeOtherUserContent',
    'NSPrivacyCollectedDataTypeUserID',
    'NSPrivacyCollectedDataTypeDeviceID',
    'NSPrivacyCollectedDataTypeOtherDiagnosticData',
    'NSPrivacyCollectedDataTypePurchaseHistory',
  ]) assert.match(plist, new RegExp(type));
  assert.match(plist, /NSPrivacyAccessedAPICategoryFileTimestamp/);
  assert.match(plist, /<string>C617\.1<\/string>/);
  assert.doesNotMatch(plist, /NSPrivacyAccessedAPICategoryUserDefaults|NSPrivacyAccessedAPICategorySystemBootTime|NSPrivacyAccessedAPICategoryDiskSpace|NSPrivacyAccessedAPICategoryActiveKeyboards/);
  assert.match(proj, /PrivacyInfo\.xcprivacy in Resources/);
  assert.match(proj, /path = PrivacyInfo\.xcprivacy/);
});
