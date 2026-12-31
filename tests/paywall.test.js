// Trial + Family Unlock copy, product IDs, and access helpers. Run: node --test tests/
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const vm = require('node:vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const html = read('index.html'), sw = read('sw.js'), pw = read('paywall.js'), mig = read('supabase/019_trial_family_unlock.sql');
const privacyPlist = read('ios-app/ios/App/App/PrivacyInfo.xcprivacy');
const storekit = read('ios-app/ios/App/App/Products.storekit');

const ctx = { window: {}, Date, Math, URLSearchParams, localStorage: { getItem: () => null } };
ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(pw, ctx);
const P = ctx.window.BabywayPaywall;

test('product IDs match the approved plan, StoreKit config, and migration', () => {
  assert.equal(P.TRIAL_ID, 'com.jamiejmann.littledays.trial14');
  assert.equal(P.UNLOCK_ID, 'com.jamiejmann.littledays.family_unlock');
  assert.ok(storekit.includes(P.TRIAL_ID) && storekit.includes(P.UNLOCK_ID));
  assert.ok(mig.includes(P.TRIAL_ID) && mig.includes(P.UNLOCK_ID));
  assert.ok(!/com\.jamiejmann\.littledays\.familyunlock/.test(html + pw + mig + storekit + read('ios-app/ios/App/App/BabywayPurchasesPlugin.swift') + read('supabase/functions/_shared/apple-jws.ts') + read('APP_STORE_STEPS.md')));
  assert.ok(/"familyShareable" : true/.test(storekit));
});
test('pricing wording stays on the approved promise and never mentions a future price', () => {
  const blob = html + pw + read('terms.html') + read('privacy.html');
  assert.ok(!/\$14\.99|regular price|launch price/i.test(blob));
  assert.ok(/14-day trial starts when you log your first entry/.test(pw));
  assert.ok(/No subscription, no ads/.test(pw));
  assert.ok(/Free download, 14 days free/.test(pw));
});
test('purchase UI never hard-codes a dollar price', () => {
  assert.ok(!/\$9\.99/.test(pw));
  const ui = html.slice(html.indexOf('TRIAL + FAMILY UNLOCK'), html.indexOf('DEMO MODE'));
  assert.ok(!/\$9\.99/.test(ui.replace(/paywallPreview[\s\S]*?IAP_PRODUCTS=\[\{id:PW\.UNLOCK_ID,displayPrice:'\$9\.99'\}\]/, '')));
});
test('trial start stays disabled until the StoreKit price loads', () => {
  assert.equal(P.canStartTrial([]), false);
  assert.equal(P.canStartTrial([{ id: P.UNLOCK_ID, displayPrice: '£8.99' }]), true);
  assert.equal(P.unlockPrice([{ id: P.UNLOCK_ID, displayPrice: 'CA$12.99' }]), 'CA$12.99');
});
test('owners see the trial screen; caregivers, beta comps and people who already saw it do not', () => {
  assert.equal(P.shouldShowIntro({ is_owner: true, trial_intro_seen: false, state: 'pending' }), true);
  assert.equal(P.shouldShowIntro({ is_owner: false, trial_intro_seen: false, state: 'pending' }), false);
  assert.equal(P.shouldShowIntro({ is_owner: true, trial_intro_seen: true, state: 'pending' }), false);
  assert.equal(P.shouldShowIntro({ is_owner: true, unlocked: true, state: 'unlocked' }), false);
});
test('caregiver and checkup prompts show once, never at night, never when unlocked', () => {
  const trial = { state: 'trial', unlocked: false, caregiver_count: 2 };
  assert.equal(P.shouldShowCaregiverPrompt(trial, 2, false, false), true);
  assert.equal(P.shouldShowCaregiverPrompt(trial, 1, false, false), false);
  assert.equal(P.shouldShowCaregiverPrompt(trial, 2, true, false), false);
  assert.equal(P.shouldShowCaregiverPrompt(trial, 2, false, true), false);
  assert.equal(P.shouldShowCaregiverPrompt({ state: 'unlocked', unlocked: true }, 2, false, false), false);
  assert.equal(P.shouldShowCheckupPrompt(trial, true, false, false), true);
  assert.equal(P.shouldShowCheckupPrompt(trial, false, false, false), false);
  assert.equal(P.shouldShowCheckupPrompt(trial, true, true, false), false);
  assert.equal(P.shouldShowCheckupPrompt(trial, true, false, true), false);
  assert.equal(P.shouldShowCheckupPrompt({ state: 'unlocked', unlocked: true }, true, false, false), false);
});
test('day 10 reminder and end screen stay off at night and after dismiss', () => {
  const ends = new Date(Date.now() + 3 * 864e5).toISOString();
  assert.equal(P.shouldShowDay10({ state: 'trial', trial_ends_at: ends }, false, false), true);
  assert.equal(P.shouldShowDay10({ state: 'trial', trial_ends_at: ends }, true, false), false);
  assert.equal(P.shouldShowDay10({ state: 'trial', trial_ends_at: ends }, false, true), false);
  assert.equal(P.shouldShowEnded({ state: 'expired' }, false, true), false);
  assert.equal(P.shouldShowEnded({ state: 'expired' }, false, false), true);
});
test('expired households cannot log; pending and trial can', () => {
  assert.equal(P.canLog({ state: 'expired', can_log: false }), false);
  assert.equal(P.canLog({ state: 'trial', can_log: true }), true);
  assert.equal(P.canLog({ state: 'pending', can_log: true }), true);
  assert.equal(P.canLog(null), true);
});
test('migration keeps read-only households able to read, and old insert shape still matches', () => {
  assert.ok(/members add entries as themselves/.test(mig));
  assert.ok(/private.baby_can_log\(baby_id\)/.test(mig));
  assert.ok(/force_unlock/.test(mig));
  assert.ok(/beta_comp/.test(mig));
  assert.ok(/insert into private\.purchases/.test(mig) && /beta_comp:' \|\| b\.created_by/.test(mig));
  assert.ok(/hello@getbabyway.com/.test(mig));
});
test('account deletion moves Family Unlock only for babies the deleting user owns', () => {
  const fn = mig.slice(mig.indexOf('create or replace function private.delete_my_account'));
  assert.ok(/select b\.created_by = uid into owned/.test(fn));
  assert.ok(/if owned then/.test(fn));
  assert.ok(/unlock_moved/.test(fn));
  const second = fn.slice(fn.indexOf('Babies this user still owns after leaving'));
  assert.ok(/force_unlock = dst\.force_unlock or src\.force_unlock/.test(second));
  assert.ok(/trial_started_at = coalesce\(dst\.trial_started_at, src\.trial_started_at\)/.test(second));
});
test('PrivacyInfo lists Purchase History, linked, app functionality only', () => {
  assert.ok(/NSPrivacyCollectedDataTypePurchaseHistory/.test(privacyPlist));
  const block = privacyPlist.slice(privacyPlist.indexOf('NSPrivacyCollectedDataTypePurchaseHistory'), privacyPlist.indexOf('NSPrivacyCollectedDataTypePurchaseHistory') + 500);
  assert.ok(/<true\/>/.test(block) && /NSPrivacyCollectedDataTypePurposeAppFunctionality/.test(block));
});
test('invite-code placeholder uses the higher-contrast token', () => {
  assert.ok(/input::placeholder,textarea::placeholder\{color:var\(--soft-t\)/.test(html));
  assert.ok(/id="sCode"/.test(html));
});
test('web-v57 ships paywall.js', () => {
  assert.ok(/const WEB_VERSION='web-v57'/.test(html));
  assert.ok(/little-days-v57/.test(sw) && /paywall\.js/.test(sw));
  assert.ok(/<script src="paywall.js"><\/script>/.test(html));
});
