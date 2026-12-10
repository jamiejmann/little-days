// web-v54: names never save on blur. Source checks (the browser check is tests/browser/name-save.e2e.cjs).
const test = require('node:test'); const assert = require('node:assert');
const fs = require('fs'); const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('web-v54: no name or birth field saves from blur / change', () => {
  assert.ok(!/#meName'\)\.onblur|\$\('#meName'\)\.addEventListener\('blur'/.test(html), 'the name field has no blur handler');
  assert.ok(!/saveMyName\('blur'\)|saveMePointer/.test(html), 'the old blur-save and press flag are gone');
  for (const id of ['pName', 'pBirth', 'pBirthTime', 'sName', 'aName', 'cgName']) {
    assert.ok(!new RegExp("\\$\\('#" + id + "'\\)\\.(onblur|onchange)").test(html), id + ' has no blur/change save');
  }
});
test('web-v54: Return/Done saves, Save name saves, leaving Family reverts', () => {
  assert.ok(/e\.key==='Enter'\)\{e\.preventDefault\(\);\$\('#meName'\)\.blur\(\);saveMyName\('return'\)\}/.test(html));
  assert.ok(/\$\('#saveMe'\)\.onclick=\(\)=>saveMyName\('button'\)/.test(html) && /enterkeyhint="done"/.test(html));
  assert.ok(/function setView\([^)]*\)\{if\(v!=='family'\)discardNameDrafts\(\)/.test(html));
  assert.ok(/let myNameSaving=false,myNameDraft=null,profDirty=false/.test(html) && /if\(myNameSaving\)return/.test(html));
});
