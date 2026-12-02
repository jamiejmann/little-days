// Sign-up / sign-in copy: the password rule is visible up front, errors are specific, and a sign-in link is an equal option.
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.replace(/\/\*[\s\S]*?\*\//g, '');

test('password field shows the rule up front, a 44pt show/hide toggle, and the right autocomplete', () => {
  assert.match(html, /id="aPassHint"/);
  assert.match(html, /At least 8 characters\. Avoid common passwords\./);
  assert.match(html, /id="aPassToggle"/);
  assert.match(html, /\.pwToggle\{[^}]*min-width:44px;min-height:44px/);
  assert.match(code, /\$\('#aPass'\)\.autocomplete=authMode==='up'\?'new-password':'current-password'/);
  assert.match(html, /id="aPass"[^>]*autocomplete="current-password"/);
  assert.match(code, /bindPassToggle\(\$\('#aPass'\),\$\('#aPassToggle'\)\)/);
  assert.match(code, /bindPassToggle\(\$\('#npPass'\),\$\('#npToggle'\)\)/);
  assert.match(code, /\$\('#aPassHint'\)\.classList\.toggle\('hidden',authMode!=='up'\)/);
});

test('Email me a sign-in link is an equal-weight secondary button, under Continue with Apple', () => {
  const auth = html.slice(html.indexOf('id="authScreen"'), html.indexOf('id="setupScreen"'));
  assert.match(auth, /id="appleWrap"[\s\S]*id="authSeg"[\s\S]*id="aMagic"/);
  assert.match(auth, /<button class="btn ghost full" id="aMagic">Email me a sign-in link<\/button>/);
  assert.doesNotMatch(auth, /sign-in link instead/);
  const appleAt = auth.indexOf('id="appleBtn"'), magicAt = auth.indexOf('id="aMagic"'), goAt = auth.indexOf('id="aGo"');
  assert.ok(appleAt < magicAt, 'Continue with Apple stays above the sign-in link');
  assert.match(code, /function placeMagic\(/);
});

test('the orphaned Show today so far setting and Day N of life log header are gone', () => {
  assert.doesNotMatch(html, /id="goalsOn"/);
  assert.doesNotMatch(code, /hideGoals/);
  assert.doesNotMatch(code, /Show today so far/);
  const sub = code.slice(code.indexOf('function windowSub'), code.indexOf('function windowSub') + 400);
  assert.doesNotMatch(sub, /Day '\+n\+' of life/);
  assert.match(sub, /Current baby-day/);
});

function loadAuthFriendly() {
  const start = html.indexOf('function authFriendly');
  const end = html.indexOf('const JOIN_FAIL');
  assert.ok(start > 0 && end > start);
  const ctx = { navigator: { onLine: true }, console, logErr() {}, errText(err) { return String((err && (err.message || err.msg || err.error)) || err || ''); } };
  vm.createContext(ctx);
  vm.runInContext(html.slice(start, end) + '\nthis.authFriendly=authFriendly;', ctx);
  return ctx.authFriendly;
}

test('weak or leaked password errors are specific and friendly', () => {
  const f = loadAuthFriendly();
  const msg = 'That password is too common or showed up in a data leak. Try a longer phrase, like three random words.';
  assert.equal(f({ code: 'weak_password', message: 'Password is known to be weak and easy to guess' }, true), msg);
  assert.equal(f({ message: 'Password has been found in a data leak (pwned).' }, true), msg);
  assert.equal(f({ message: 'Password should be at least 8 characters' }, true), 'Please use at least 8 characters for your password.');
  assert.match(f({ message: 'Invalid login credentials' }, false), /don't match/);
});

test('Continue with Apple uses Apple’s official logo SVG, not a star or  glyph', () => {
  const auth = html.slice(html.indexOf('id="authScreen"'), html.indexOf('id="setupScreen"'));
  const btn = auth.slice(auth.indexOf('id="appleBtn"'), auth.indexOf('</button>', auth.indexOf('id="appleBtn"')) + 9);
  assert.equal((btn.match(/Continue with Apple/g) || []).length, 1);
  assert.doesNotMatch(btn, /|★|⭐|&#xF8FF;|&#63743;/i);
  assert.match(btn, /<svg class="ap" viewBox="6 0 12 44"/);
  // Official small logo path from Apple’s Sign in with Apple JS (appleid.auth.js)
  assert.match(btn, /M12\.2337427,16\.9879688/);
  assert.match(btn, /9\.92417241,28\.1662891/);
  assert.match(html, /\.btn\.apple\{[^}]*min-height:44px;height:44px/);
  assert.match(html, /\.btn\.apple \.ap\{height:44px;width:12px/);
  assert.match(html, /body\.night \.btn\.apple\{background:#fff;color:#000\}/);
});
