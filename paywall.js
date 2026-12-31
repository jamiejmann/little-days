/* Babyway trial + Family Unlock. Loaded by index.html.
   Purchase UI never hard-codes a price: it uses StoreKit's localized displayPrice.
   Web visitors are not sold anything; an expired household is told to unlock in the iPhone app. */
(function (root) {
  const TRIAL_ID = 'com.jamiejmann.littledays.trial14';
  const UNLOCK_ID = 'com.jamiejmann.littledays.family_unlock';
  const DAY = 864e5;
  const PREVIEW_KEY = 'littledays.paywallPreview';

  const COPY = {
    trialTitle: '14-day Trial',
    trialLead: 'New parents are often asked how feeding, diapers and sleep are going. Keep one log so everyone caring for your baby can help.',
    freeDownload: 'Free download, 14 days free',
    trialStarts: 'Your 14-day trial starts when you log your first entry.',
    after14: 'After 14 days',
    after14Body: 'Adding entries stops unless you unlock Babyway. Your log stays available to view and export.',
    unlockName: 'Family Unlock',
    unlockOnce: 'once',
    unlockHousehold: 'Every baby and every caregiver in your household. No subscription, no ads. Nothing is charged automatically.',
    startTrial: 'Start 14-day free trial',
    notNow: 'Not now',
    restore: 'Restore Purchases',
    terms: 'Terms of Use',
    privacy: 'Privacy policy',
    seeUnlock: 'See Family Unlock',
    quietPending: 'Your 14-day free trial starts when you log your first entry.',
    quietTrial: 'Free for 14 days from your first logged entry, then Family Unlock',
    noSub: 'No subscription, no ads.',
    day10Title: 'Your free trial ends in',
    day10Body: 'Your log stays available to view and export either way. Family Unlock is',
    endedTitle: 'Your free trial has ended',
    endedBody: 'Everything you logged is still here to view and export. Unlock Babyway to keep adding entries.',
    unlockTitle: 'Unlock Babyway for your family',
    unlockLead: 'Share one log with every caregiver, for every baby in your household.',
    unlockFine: 'Family Unlock for every baby and every caregiver in your household. No subscription, no ads.',
    unlockTrialNote: 'Your 14-day trial starts with your first logged entry. Family Unlock lets you keep adding entries after the trial.',
    priceMissing: "Couldn't load the price",
    priceMissingBody: 'Check your connection and try again. Your log is still here to view and export.',
    tryAgain: 'Try again',
    familyRow: 'Unlock Babyway',
    familyRowSub: 'One-time purchase for every baby and every caregiver.',
    readOnly: 'Read-only',
    readOnlyNote: 'Your free trial has ended. Your log is read-only. You can still view and export it.',
    webUnlock: 'Unlock Babyway in the iPhone app.',
    pendingAsk: 'Ask to Buy is waiting for approval. Logging stays available until the trial ends.',
    cancelled: 'Purchase cancelled.',
    failed: "The purchase didn't go through. Please try again.",
    restored: 'Purchases restored.',
    restoreNone: 'No Family Unlock was found for this Apple ID.',
    daycare: 'Running a daycare or care business? Email us at hello@getbabyway.com',
    beforeFirst: 'Your 14-day free trial starts when you log your first entry. Then Family Unlock is a one-time purchase, with no subscription and no ads.',
    caregiverTitle: 'A second caregiver joined',
    caregiverBody: 'Family Unlock covers every baby and every caregiver in your household.',
    checkupTitle: 'Your first checkup summary is ready',
    checkupBody: 'Family Unlock keeps adding entries open for every caregiver in your household.'
  };

  function isNightHour(d) {
    const h = (d || new Date()).getHours();
    return h >= 22 || h < 6;
  }
  function daysLeft(endsAt, now) {
    if (!endsAt) return null;
    const ms = Date.parse(endsAt) - (now || Date.now());
    return Math.max(0, Math.ceil(ms / DAY));
  }
  function trialDayNumber(startedAt, now) {
    if (!startedAt) return 0;
    return Math.floor(((now || Date.now()) - Date.parse(startedAt)) / DAY) + 1;
  }
  function priceText(products, id) {
    const p = (products || []).find((x) => x.id === id);
    return p && p.displayPrice ? String(p.displayPrice) : '';
  }
  function unlockPrice(products) { return priceText(products, UNLOCK_ID); }
  function canStartTrial(products) { return !!unlockPrice(products); }

  function previewState(name) {
    const now = Date.now();
    const started = new Date(now - 2 * DAY).toISOString();
    const day10 = new Date(now - 10 * DAY).toISOString();
    const ended = new Date(now - 15 * DAY).toISOString();
    const base = { is_owner: true, trial_intro_seen: true, unlocked: false, can_log: true, caregiver_count: 1, preview: name };
    if (name === 'trialStart') return Object.assign({}, base, { state: 'pending', trial_intro_seen: false, trial_started_at: null, trial_ends_at: null });
    if (name === 'beforeFirst') return Object.assign({}, base, { state: 'pending', trial_started_at: null, trial_ends_at: null });
    if (name === 'today' || name === 'family') return Object.assign({}, base, { state: 'trial', trial_started_at: started, trial_ends_at: new Date(Date.parse(started) + 14 * DAY).toISOString() });
    if (name === 'day10') return Object.assign({}, base, { state: 'trial', trial_started_at: day10, trial_ends_at: new Date(Date.parse(day10) + 14 * DAY).toISOString() });
    if (name === 'ended' || name === 'readOnly') return Object.assign({}, base, { state: 'expired', can_log: false, trial_started_at: ended, trial_ends_at: new Date(Date.parse(ended) + 14 * DAY).toISOString() });
    if (name === 'unlock' || name === 'priceUnavailable') return Object.assign({}, base, { state: 'trial', trial_started_at: started, trial_ends_at: new Date(Date.parse(started) + 14 * DAY).toISOString() });
    if (name === 'caregiver' || name === 'checkup') return Object.assign({}, base, { state: 'trial', caregiver_count: name === 'caregiver' ? 2 : 1, trial_started_at: started, trial_ends_at: new Date(Date.parse(started) + 14 * DAY).toISOString() });
    return null;
  }

  function shouldShowIntro(access, opts) {
    if (!access || !access.is_owner) return false;
    if (access.unlocked || access.state === 'unlocked') return false;
    if (access.trial_intro_seen) return false;
    if (opts && opts.caregiverOnly) return false;
    return true;
  }
  function shouldShowDay10(access, dismissed, night) {
    if (!access || access.state !== 'trial' || night) return false;
    if (dismissed) return false;
    const left = daysLeft(access.trial_ends_at);
    return left != null && left <= 4 && left > 0;
  }
  function shouldShowEnded(access, dismissed, night) {
    if (!access || access.state !== 'expired' || night) return false;
    return !dismissed;
  }
  function canLog(access) {
    if (!access) return true; // migration not applied yet, or demo
    if (access.can_log === false || access.state === 'expired') return false;
    return true;
  }
  function householdUnlocked(access) {
    return !!(access && (access.unlocked || access.state === 'unlocked'));
  }
  function shouldShowCaregiverPrompt(access, caregiverCount, shown, night) {
    if (!access || householdUnlocked(access) || night || shown) return false;
    return (caregiverCount || access.caregiver_count || 0) >= 2;
  }
  function shouldShowCheckupPrompt(access, summaryMade, shown, night) {
    if (!access || householdUnlocked(access) || night || shown) return false;
    return !!summaryMade;
  }

  root.BabywayPaywall = {
    TRIAL_ID, UNLOCK_ID, COPY, PREVIEW_KEY,
    isNightHour, daysLeft, trialDayNumber, priceText, unlockPrice, canStartTrial,
    previewState, shouldShowIntro, shouldShowDay10, shouldShowEnded, canLog,
    householdUnlocked, shouldShowCaregiverPrompt, shouldShowCheckupPrompt
  };
})(typeof window !== 'undefined' ? window : globalThis);
