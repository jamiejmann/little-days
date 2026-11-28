// Parser tests for voice logging. Run from the repo root: node --test tests/*.test.js
const test = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path');
const { parseVoice, clean, interpretVoice } = require('../voice.js');
const NOW = new Date(2026, 10, 25, 14, 0).getTime(); // Wed Nov 25 2026, 2:00 PM local
const at = (h, m = 0, dayOffset = 0) => new Date(2026, 10, 25 + dayOffset, h, m).getTime();
const MIN = 60000;
const p = (t, o) => parseVoice(t, NOW, o);

test('bottle: ounces with a clock time', () => { const r = p('4 ounces at 2pm'); assert.equal(r.kind, 'bottle'); assert.equal(r.amount, 4); assert.equal(r.unit, 'oz'); assert.equal(r.at, at(14)); });
test('bottle: ml, formula, minutes ago', () => { const r = p('Fed 120 ml formula 20 minutes ago'); assert.equal(r.kind, 'bottle'); assert.equal(r.amount, 120); assert.equal(r.unit, 'ml'); assert.equal(r.milk, 'Formula'); assert.equal(r.at, NOW - 20 * MIN); });
test('bottle: number words and a half', () => { const r = p('bottle of four and a half ounces'); assert.equal(r.amount, 4.5); assert.equal(r.at, null); });
test('bottle: "oz." and breast milk', () => { const r = p('3.5 oz. of breast milk'); assert.equal(r.amount, 3.5); assert.equal(r.milk, 'Breast milk'); });
test('bottle: one hundred twenty milliliters', () => { const r = p('one hundred twenty milliliters'); assert.equal(r.kind, 'bottle'); assert.equal(r.amount, 120); assert.equal(r.unit, 'ml'); });
test('bottle: "for ounces" heard instead of four', () => { assert.equal(p('fed for ounces').amount, 4); });
test('bottle with no amount still a bottle', () => { const r = p('gave a bottle of formula'); assert.equal(r.kind, 'bottle'); assert.equal(r.amount, null); });
test('future clock time means yesterday', () => { assert.equal(p('4 oz at 3pm').at, at(15, 0, -1)); });
test('clock time without am/pm picks the most recent past one', () => { assert.equal(p('2 ounces at 11').at, at(11)); assert.equal(p('2 ounces at 1:30').at, at(13, 30)); });
test('clock time spoken as words', () => { assert.equal(p('fed 3 ounces at one thirty').at, at(13, 30)); });
test('half an hour ago / an hour ago', () => { assert.equal(p('4 oz half an hour ago').at, NOW - 30 * MIN); assert.equal(p('4 oz an hour ago').at, NOW - 60 * MIN); assert.equal(p('4 oz 1 hour and 15 minutes ago').at, NOW - 75 * MIN); });
test('noon and yesterday', () => { assert.equal(p('4 oz at noon').at, at(12)); assert.equal(p('4 oz yesterday at 9pm').at, at(21, 0, -1)); });

test('breast: minutes on one side', () => { const r = p('nursed 15 minutes on the left'); assert.equal(r.kind, 'breast'); assert.equal(r.action, 'log'); assert.equal(r.left, 15); assert.equal(r.right, 0); assert.equal(r.end, NOW); assert.equal(r.at, NOW - 15 * MIN); });
test('breast: both sides with minutes', () => { const r = p('breastfed left 10 right 5'); assert.equal(r.left, 10); assert.equal(r.right, 5); assert.equal(r.lastSide, 'R'); });
test('breast: start time given', () => { const r = p('left side 12 minutes at 1:30'); assert.equal(r.at, at(13, 30)); assert.equal(r.end, at(13, 42)); });
test('breast: start a timer', () => { const r = p('starting a feed on the right'); assert.equal(r.kind, 'breast'); assert.equal(r.action, 'start'); assert.equal(r.side, 'R'); });
test('breast: "both sides 20 minutes" splits', () => { const r = p('nursed both sides 20 minutes'); assert.equal(r.left + r.right, 20); });

test('diaper: wet', () => { const r = p('wet diaper'); assert.equal(r.kind, 'diaper'); assert.equal(r.subtype, 'pee'); });
test('diaper: dirty with time', () => { const r = p('poopy diaper at 11'); assert.equal(r.subtype, 'poop'); assert.equal(r.at, at(11)); });
test('diaper: both', () => { assert.equal(p('wet and dirty diaper').subtype, 'both'); assert.equal(p('diaper both').subtype, 'both'); assert.equal(p('she peed and pooped').subtype, 'both'); });
test('diaper: "she pooped"', () => { assert.equal(p('she pooped').subtype, 'poop'); });
test('diaper: no type said', () => { const r = p('changed her diaper'); assert.equal(r.kind, 'diaper'); assert.equal(r.subtype, null); });

test('sleep: fell asleep minutes ago', () => { const r = p('fell asleep 10 minutes ago'); assert.equal(r.kind, 'sleep'); assert.equal(r.action, 'start'); assert.equal(r.at, NOW - 10 * MIN); });
test('sleep: woke up (ends the timer)', () => { const r = p('woke up'); assert.equal(r.action, 'end'); assert.equal(r.end, null); assert.equal(p('woke up at 1:45').end, at(13, 45)); });
test('sleep: nap length', () => { const r = p('napped 45 minutes'); assert.equal(r.action, 'log'); assert.equal(r.end, NOW); assert.equal(r.at, NOW - 45 * MIN); });
test('sleep: an hour and a half', () => { const r = p('she slept for an hour and a half'); assert.equal(r.minutes, 90); });
test('sleep: range', () => { const r = p('nap from 11 to 12:30'); assert.equal(r.at, at(11)); assert.equal(r.end, at(12, 30)); });
test('sleep: overnight range', () => { const r = p('slept from 11 last night to 5 this morning'); assert.equal(r.at, at(23, 0, -1)); assert.equal(r.end, at(5)); });
test('sleep: down for a nap at noon', () => { const r = p('down for a nap at noon'); assert.equal(r.action, 'start'); assert.equal(r.at, at(12)); });
test('sleep: nap length that woke up a while ago', () => { const r = p('napped 40 minutes woke up 10 minutes ago'); assert.equal(r.end, NOW - 10 * MIN); assert.equal(r.at, NOW - 50 * MIN); });

test('medicine: vitamin D', () => { const r = p('gave Vitamin D'); assert.equal(r.kind, 'medicine'); assert.equal(r.name, 'Vitamin D'); assert.equal(r.dose, ''); });
test('medicine: vitamin D one drop', () => { assert.equal(p('vitamin d one drop').dose, '1 drop'); });
test('medicine: ml is a dose, not a bottle', () => { const r = p('Tylenol 2.5 ml at 9am'); assert.equal(r.kind, 'medicine'); assert.equal(r.dose, '2.5 ml'); assert.equal(r.at, at(9)); });
test('medicine: a name the family used before', () => { const r = p('gave Zyrtec half', { meds: ['Zyrtec'] }); assert.equal(r.kind, 'medicine'); assert.equal(r.name, 'Zyrtec'); });
test('medicine: generic word with no name', () => { const r = p('gave her medicine'); assert.equal(r.kind, 'medicine'); assert.equal(r.name, ''); });

test('pump: amount', () => { const r = p('pumped 3 ounces'); assert.equal(r.kind, 'pump'); assert.equal(r.amount, 3); });
test('pump: sides and minutes', () => { const r = p('pumped 4 oz both sides 15 minutes'); assert.equal(r.side, 'both'); assert.equal(r.minutes, 15); });

test('a feed with nothing else', () => { const r = p('fed at 2'); assert.equal(r.kind, 'feed'); assert.equal(r.at, at(14)); });
test('two things at once is not guessed', () => { const r = p('fed two ounces and changed a wet diaper'); assert.equal(r.kind, null); assert.equal(r.reason, 'multiple'); });
test('nonsense is not understood', () => { assert.equal(p('hello there').kind, null); assert.equal(p('hello there').reason, 'unknown'); });
test('empty text', () => { assert.equal(p('').reason, 'empty'); assert.equal(p('   ').reason, 'empty'); });
test('never returns a future time', () => {
  for (const t of ['4 oz at 11pm', 'nap at 9', 'woke up at 8pm', 'fed at 10 tonight', 'nursed 20 minutes at 1:55']) { const r = p(t); if (r.at != null) assert.ok(r.at <= NOW + MIN, t); if (r.end != null) assert.ok(r.end <= NOW + MIN, t); }
});
test('compound number words', () => { assert.equal(p('twenty five ml bottle').amount, 25); assert.equal(p('ninety milliliters of formula').amount, 90); });
test('am/pm spoken as "p.m."', () => { assert.equal(p('wet diaper at 11 a.m.').at, at(11)); assert.equal(p('4 oz at 1:15 p.m.').at, at(13, 15)); });

const sleep45 = (t) => { const r = p(t); assert.equal(r.kind, 'sleep', t); assert.equal(r.action, 'log', t); assert.equal(r.minutes, 45, t); assert.equal(r.amount, undefined, t); };
test('nap mishearings: map, nab, knap, snap and the real phrase are a 45 minute sleep', () => {
  for (const t of ['nap for 45 minutes', 'Nap for 45 minutes', 'map for 45 minutes', 'Map for 45 minutes', 'nab for 45 minutes', 'knap for 45 minutes', 'snap for 45 minutes', 'mapped 45 minutes', 'nabbed 45 minutes', 'knapped 45 minutes', 'snapped 45 minutes']) sleep45(t);
  assert.equal(p('down for a map').action, 'start'); assert.equal(p('a map').action, 'start'); assert.equal(p('map').action, 'start');
  assert.equal(clean('nap for 45 minutes').trim(), 'nap for 45 minutes');
  assert.equal(p('open the maps').kind, null); assert.equal(p('snapshot of the baby').kind, null); assert.equal(p('roadmap to the park').kind, null);
});
test('sleep mishearings: slip, sleet, slipped', () => {
  assert.equal(p('slip for 20 minutes').minutes, 20); assert.equal(p('sleet for 20 minutes').kind, 'sleep');
  assert.equal(p('slipped for 30 minutes').minutes, 30); assert.equal(p('she slipped').action, 'start');
  assert.equal(p('slipping').action, 'start');
});
test('feed mishearings only beside a unit: bed, fad, feet', () => {
  for (const t of ['bed 4 ounces', 'fad 4 ounces', 'feet 4 ounces', 'feet 4 oz']) { const r = p(t); assert.equal(r.kind, 'bottle', t); assert.equal(r.amount, 4, t); assert.equal(r.unit, 'oz', t); }
  assert.equal(p('feet for 20 minutes').kind, 'breast'); assert.equal(p('feet for 20 minutes').minutes, 20);
  assert.equal(p('bed for 45 minutes').kind, 'breast'); assert.equal(p('put her to bed').kind, 'sleep'); assert.equal(p('put her to bed').action, 'start');
  assert.equal(p('in bed for 45 minutes').kind, null); assert.equal(p('to bed').action, 'start');
});
test('bottle mishearings: bottom, model, battle', () => {
  for (const t of ['model of formula', 'battle of formula', 'bottom of formula', 'gave a bottom']) assert.equal(p(t).kind, 'bottle', t);
  assert.equal(p('model of formula').milk, 'Formula'); assert.equal(p('4 ounce bottom').amount, 4);
  assert.equal(p('changed her bottom').kind, 'diaper'); assert.equal(p('changed her bottom').kind !== 'bottle', true);
});
test('breast mishearings: brest, and breath only in a feeding phrase', () => {
  assert.equal(p('3 ounces of brest milk').milk, 'Breast milk'); assert.equal(p('3 ounces of breath milk').milk, 'Breast milk');
  assert.equal(p('brestfed 10 minutes').kind, 'breast'); assert.equal(p('on the breath for 10 minutes').minutes, 10);
  assert.equal(p('breath').kind, null);
});
test('nursed mishearings: nurse, nursery, versed', () => {
  assert.equal(p('nurse 10 minutes').kind, 'breast'); assert.equal(p('nurse 10 minutes').minutes, 10);
  assert.equal(p('nursery for 10 minutes').kind, 'breast'); assert.equal(p('in the nursery').kind, null);
  const r = p('versed 15 minutes on the left'); assert.equal(r.kind, 'breast'); assert.equal(r.left, 15); assert.equal(r.right, 0);
});
test('left and right side mishearings', () => {
  assert.equal(p('let side 12 minutes').left, 12); assert.equal(p('write side 8 minutes').right, 8);
  assert.equal(p('on the write for 8 minutes').right, 8); assert.equal(p('ride side 5 minutes').right, 5);
  assert.equal(p('left side 12 minutes').left, 12); assert.equal(p('right side 8 minutes').right, 8);
  assert.equal(p('let her sleep').kind, 'sleep'); assert.equal(p('on the ride').kind, null);
});
test('ounce and ml mishearings, including for/to/too only next to a unit', () => {
  for (const t of ['4 owns', '4 aunces', '4 outs', '4 ounce', '4 oz']) { const r = p(t); assert.equal(r.amount, 4, t); assert.equal(r.unit, 'oz', t); }
  assert.equal(p('two oz').amount, 2); assert.equal(p('too oz').amount, 2); assert.equal(p('to ounces').amount, 2); assert.equal(p('for milliliters').amount, 4);
  for (const [t, n] of [['120 em el', 120], ['120 mils', 120], ['120 mL', 120], ['120 milliliters', 120], ['90 m.l.', 90]]) { const r = p(t); assert.equal(r.unit, 'ml', t); assert.equal(r.amount, n, t); }
  const heard = p('for ounces at to pm'); assert.equal(heard.kind, 'bottle'); assert.equal(heard.amount, 4); assert.equal(heard.unit, 'oz'); assert.equal(heard.at, at(14));
  const plain = p('4 ounces at 2pm'); assert.equal(plain.kind, 'bottle'); assert.equal(plain.amount, 4); assert.equal(plain.unit, 'oz'); assert.equal(plain.at, at(14));
  assert.equal(p('3 oz at too pm').at, at(14)); assert.equal(p('3 oz around to pm').at, at(14));
  assert.equal(clean('for ounces at to pm').trim(), '4 ounces at 2 pm');
  assert.equal(p('she owns a toy').kind, null); assert.equal(p('nap from 11 to 12:30').minutes, 90);
});
test('diaper mishearings: dyper, viper, die per, diapers', () => {
  for (const t of ['dyper', 'diper', 'die per', 'viper', 'diaper', 'diapers']) assert.equal(p(t).kind, 'diaper', t);
});
test('wet mishearings: what and went only before a diaper, wit always', () => {
  for (const t of ['what diaper', 'wit diaper', 'went diaper', 'wet diaper']) assert.equal(p(t).subtype, 'pee', t);
  assert.equal(p('went down for a nap').kind, 'sleep'); assert.equal(p('what time is lunch').kind, null); assert.equal(p('went to the store').kind, null);
});
test('poop and pee mishearings', () => {
  for (const t of ['pool', 'poob', 'pupe', 'poo', 'pooped', 'poopy diaper', 'poop']) assert.equal(p(t).subtype, 'poop', t);
  assert.equal(p('swimming pool').kind, null);
  for (const t of ['pea', 'p', 'pee pee', 'pee']) assert.equal(p(t).subtype, 'pee', t);
});
test('dirty and both mishearings', () => {
  for (const t of ['dirtie diaper', 'dirdy diaper', 'dertie diaper', 'dirty diaper']) assert.equal(p(t).subtype, 'poop', t);
  assert.equal(p('thirty milliliters').kind, 'bottle'); assert.equal(p('thirty milliliters').amount, 30);
  assert.equal(p('diaper bof').subtype, 'both'); assert.equal(p('diaper both').subtype, 'both');
  const r = p('boat sides 20 minutes'); assert.equal(r.kind, 'breast'); assert.equal(r.left + r.right, 20);
  assert.equal(p('nursed boat sides 20 minutes').left + p('nursed boat sides 20 minutes').right, 20);
  assert.equal(p('boat').kind, null);
});
test('supplement mishearings: vitamin dee, iron, probiotic', () => {
  for (const [t, name] of [['gave vitamin dee', 'Vitamin D'], ['Gave Vitamin Dee', 'Vitamin D'], ['gave vitamins d', 'Vitamin D'], ['vitamins dee', 'Vitamin D'], ['gave vitamin d', 'Vitamin D'], ['gave eye on', 'Iron'], ['gave ion', 'Iron'], ['gave iron', 'Iron'], ['pro biotic', 'Probiotic'], ['pro biotics', 'Probiotic'], ['probiotics', 'Probiotic'], ['probiotic', 'Probiotic']]) {
    const r = p(t); assert.equal(r.kind, 'medicine', t); assert.equal(r.name, name, t);
  }
  assert.equal(p('keep an eye on her').kind, null);
});
test('formula and pumped mishearings', () => {
  assert.equal(p('4 ounces of former').milk, 'Formula'); assert.equal(p('4 oz of formulas').milk, 'Formula'); assert.equal(p('formula').milk, 'Formula');
  assert.equal(p('bumped 3 ounces').kind, 'pump'); assert.equal(p('bumped 3 ounces').amount, 3);
  assert.equal(p('bump 2 ounces').kind, 'pump'); assert.equal(p('pump 3 ounces').amount, 3); assert.equal(p('pumped 3 ounces').amount, 3);
});
test('spit up is recognized as spit up and is not logged as something else', () => {
  for (const t of ['spit up', 'spit-up', 'spitup', 'split up']) {
    assert.match(clean(t), / spit up /); assert.equal(p(t).kind, null, t); assert.equal(p(t).reason, 'unknown', t);
  }
});
test('unrelated sentences still fail gracefully', () => {
  for (const t of ['hello there', 'good morning', 'what a lovely day', 'the cat sat down']) { const r = p(t); assert.equal(r.kind, null, t); assert.equal(r.reason, 'unknown', t); }
});
test('alternatives: the first transcript that parses is the one confirmed', () => {
  const r = interpretVoice(['hello there', 'map for 45 minutes', 'wet diaper'], NOW);
  assert.equal(r.kind, 'sleep'); assert.equal(r.minutes, 45); assert.equal(r.heard, 'map for 45 minutes');
  const top = interpretVoice(['wet diaper', 'napped 45 minutes'], NOW);
  assert.equal(top.kind, 'diaper'); assert.equal(top.subtype, 'pee'); assert.equal(top.heard, 'wet diaper');
  const miss = interpretVoice(['hello there', 'good morning'], NOW);
  assert.equal(miss.kind, null); assert.equal(miss.reason, 'unknown'); assert.equal(miss.heard, 'hello there');
  assert.equal(interpretVoice(['', '   '], NOW).reason, 'empty');
  const oz = interpretVoice(['blah blah', 'for ounces at to pm'], NOW);
  assert.equal(oz.kind, 'bottle'); assert.equal(oz.amount, 4); assert.equal(oz.at, at(14));
});
test('recognizer asks for up to 5 alternatives', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'voice.js'), 'utf8');
  assert.match(src, /maxAlternatives\s*=\s*5/);
  assert.match(src, /maxResults:\s*5/);
});
