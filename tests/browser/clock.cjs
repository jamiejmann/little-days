// Shared clock so "today" is mid-afternoon, well after the demo baby's birth-time day window
// (avoids entries falling into yesterday). Date advances in real time from that instant so
// live timers still tick; we do not install Playwright fake timers (those pause setTimeout).
const NOW = Date.parse('2026-12-02T15:00:00-05:00');
async function installClock(page) {
  await page.addInitScript(`{
    const ORIGIN = ${NOW};
    const D = Date;
    const REAL0 = D.now();
    const offsetNow = () => ORIGIN + (D.now() - REAL0);
    const F = function Date(...a) {
      if (!new.target) return a.length ? D(...a) : new D(offsetNow()).toString();
      return a.length ? new D(...a) : new D(offsetNow());
    };
    F.now = () => offsetNow();
    F.parse = D.parse.bind(D);
    F.UTC = D.UTC.bind(D);
    F.prototype = D.prototype;
    window.Date = F;
  }`);
}
module.exports = { NOW, installClock };
