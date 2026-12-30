// Legal copy checks (privacy, terms, in-app sign-up consent). Run: node --test tests/
// Keeps the in-app pages in step with the website pages (same wording on both).
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const privacy = read('privacy.html'), terms = read('terms.html'), html = read('index.html'), sw = read('sw.js');
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const SELL = 'We never sell your baby’s data or share it with advertisers or data brokers. Only the caregivers you invite can see it.';

test('privacy: never-sell wording is the approved sentence, and the old "doesn\'t sell or share" line is gone', () => {
  assert.ok(text(privacy).includes(SELL));
  assert.ok(!/doesn.t sell or share/i.test(privacy) && !/doesn.t sell or share/i.test(html));
});
test('privacy: website and beta emails name Resend; sign-in emails name Supabase', () => {
  assert.ok(text(privacy).includes('We send website and beta emails through Resend, which processes your email address only to deliver them.'));
  assert.ok(text(privacy).includes('Sign-in emails are sent by our hosting provider, Supabase.'));
});
test('privacy: breach wording has no fixed day count', () => {
  assert.ok(text(privacy).includes('we\'ll tell you without unreasonable delay and as the law requires.'));
  assert.ok(!/within 60 days/i.test(privacy));
});
test('privacy: consent sentence still matches the sign-up flow (checkbox, required, unticked, links to Privacy)', () => {
  assert.ok(text(privacy).includes('The app asks for your OK when you create an account, before you log anything.'));
  assert.ok(/<input type="checkbox" id="aConsent">/.test(html), 'checkbox is not pre-ticked');
  assert.ok(/By creating an account, you agree to the <a href="terms.html">Terms of Use<\/a> and <a href="privacy.html">Privacy policy<\/a>/.test(html));
  assert.ok((html.match(/needConsent\(m\)/g) || []).length >= 4, 'email, sign-in link and Apple all check consent');
});
test('terms: Apple standard EULA reference and a beta clause; operator is still Jamie Manning, an individual', () => {
  assert.ok(/apple\.com\/legal\/internet-services\/itunes\/dev\/stdeula/.test(terms));
  assert.ok(/Beta \(TestFlight\) versions/.test(terms) && /pre-release software/.test(terms));
  assert.ok(/Jamie Manning<\/b>, an individual/.test(terms));
});
test('no "$14.99", "regular price" or "launch price" in the legal pages', () => {
  for (const s of [privacy, terms]) assert.ok(!/\$14\.99|regular price|launch price/i.test(s));
});
test('iOS Info.plist declares no non-exempt encryption', () => {
  const plist = read('ios-app/ios/App/App/Info.plist');
  assert.ok(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/.test(plist));
});
test('the service worker caches the legal pages and its version moved with this change', () => {
  assert.ok(/'\.\/privacy\.html', '\.\/terms\.html'/.test(sw));
  assert.ok(/little-days-v(5\d|[6-9]\d)/.test(sw));
  assert.ok(/paywall\.js/.test(sw));
});
