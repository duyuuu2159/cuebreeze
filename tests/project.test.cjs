'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const C = require('../src/core.js');
require('../src/samples.js');
require('../src/labels.js');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const example = read('examples/rehearsal.cuebreeze.json');
const altered = change => {
  const file = JSON.parse(example);
  change(file);
  return JSON.stringify(file);
};

test('both downloadable scripts match their built-in radio copy', () => {
  assert.equal(read('examples/morning-ferry.txt'), CueSamples.en.source);
  assert.equal(read('examples/morning-ferry.zh-CN.txt'), CueSamples.zh.source);
  for (const script of Object.values(CueSamples)) assert.equal(C.parse(script.source).target, 76000);
});
test('template labels and button descriptions exist in each language', () => {
  const keys = Array.from(read('index.html').matchAll(/data-[at]="([^"]+)"/g), m => m[1]);
  for (const k of keys) {
    assert.equal(CueLabels[k]?.length, 2, k);
    assert.ok(CueLabels[k].every(label => label.trim()), k);
  }
});
test('project sample resumes both a live rehearsal and a completed take', () => {
  const p = C.decode('\uFEFF' + example);
  assert.equal(p.title, CueSamples.en.title);
  assert.equal(p.run.ms, 23800);
  assert.equal(p.take.ms, 73150);
  assert.equal(C.sectionAt(p.model, p.run.pos).index, 1);
  assert.equal(p.finished, false);
  assert.equal(p.settings.speed, 112);
  assert.equal(p.take.pos, p.model.length);
});
test('project encoding omits derived totals and round-trips every position', () => {
  const p = C.decode(example);
  const saved = C.encode(p);
  assert.ok(!Object.hasOwn(JSON.parse(saved), 'actual'));
  assert.deepEqual(C.decode(saved), p);
  C.advance(p.run, p.model, 1250, p.settings.speed);
  assert.equal(C.decode(C.encode(p)).run.ms, 25050);
  assert.equal(p.take.ms, 73150);
});
test('a manually finished partial take can be restored and replayed', () => {
  const p = C.decode(example);
  p.finished = true;
  p.take = p.run;
  const restored = C.decode(C.encode(p));
  assert.equal(restored.finished, true);
  assert.equal(C.atTime(restored.take, restored.take.ms), p.run.pos);
});
test('broken JSON, non-project data, unsupported versions and invalid titles fail safely', () => {
  for (const bad of ['{', 'null', '[]', '{}', altered(p => p.format = 'other'), altered(p => p.version = 2),
    altered(p => p.title = ' '.repeat(3)), altered(p => p.title = 'x'.repeat(101))]) {
    assert.throws(() => C.decode(bad), /badFile/);
  }
});
test('invalid speeds, font sizes, toggles and languages fail validation', () => {
  for (const [key, value] of [['speed', 0], ['speed', 420.5], ['size', 21], ['size', 89],
    ['mirror', 1], ['guide', 'true'], ['lang', 'fr']]) {
    assert.throws(() => C.decode(altered(p => p.settings[key] = value)), /badSettings/);
  }
});
test('unknown settings never enter the app state', () => {
  const p = C.decode(altered(f => { f.settings.extra = 'unknown'; f.settings.constructor = 3; }));
  assert.deepEqual(Object.keys(p.settings), Object.keys(C.DEFAULTS));
});
test('trace validation rejects non-zero starts, backward time and off-script positions', () => {
  const m = C.parse('one two three');
  for (const trace of [null, [], [0], [[5, 1]], [[0, -1]], [[0, 4]], [[0, 0], [500, 1], [480, 2]],
    [[0, 0], [NaN, 1]], [[0, 1], [400, 0]], [[0, 0], [500, 1, 1]]]) {
    assert.throws(() => C.restoreRun(m, trace), /badTrace/);
  }
});
test('trace validation enforces speech rate, block boundaries and marked pauses', () => {
  const m = C.parse('one [pause 2] two');
  for (const trace of [[[0, 0], [1, 1]], [[0, 0], [3000, 1]],
    [[0, 0], [1000, 2]], [[0, 1], [1000, 2]]]) {
    assert.throws(() => C.restoreRun(m, trace), /badTrace/);
  }
});
test('a finished state must name a nonempty matching take', () => {
  for (const mutate of [p => p.finished = true, p => p.last = [[0, 0]],
    p => { p.finished = true; p.last = null; }]) {
    assert.throws(() => C.decode(altered(mutate)), /badTrace/);
  }
});
test('many changes in step size, speed and seeks are restorable to sub-ms accuracy', () => {
  const p = C.decode(example);
  const run = C.fresh(p.model);
  for (let i = 1; i <= 1500; i++) {
    if (i % 91 === 0) C.seek(run, p.model, (i * 117) % p.model.length);
    C.advance(run, p.model, (i * 113) % 197 + .125, (i * 71) % 391 + 30);
  }
  const restored = C.restoreRun(p.model, run.trace);
  assert.equal(restored.pos, run.pos);
  run.actual.forEach((n, i) => assert.ok(Math.abs(n - restored.actual[i]) < 1e-5));
});
test('CSV fixture exactly reflects the example take, including total and BOM', () => {
  const p = C.decode(example);
  const csv = C.report(p.model, p.take);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.equal(csv.replaceAll('\r\n', '\n'), read('examples/finished.timings.csv'));
  assert.match(csv, /"Total",76\.000,73\.150,-2\.850/);
});
test('CSV quotes titles and keeps spreadsheet formulas as literal labels', () => {
  const model = C.parse('# =SUM(1,2) "x" | 00:02\nhi\n# @next\nhello');
  const csv = C.report(model, C.fresh(model), 'zh');
  assert.ok(csv.includes('段落,目标秒数'));
  assert.ok(csv.includes('"\'=SUM(1,2) ""x"""'));
  assert.ok(csv.includes('"\'@next"'));
  assert.ok(csv.includes('"总计"'));
});
test('single-file builder embeds all scripts, styles and license without overwriting files', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuebreeze-test-'));
  const target = path.join(temp, 'Cue Breeze 中文.html');
  const build = () => spawnSync(process.execPath, [path.join(root, 'tools/inline.cjs'), target], { encoding: 'utf8' });
  try {
    const result = build();
    assert.equal(result.status, 0, result.stderr);
    const html = fs.readFileSync(target, 'utf8');
    assert.ok(html.includes(read('LICENSE')));
    assert.ok(html.includes('class CueReader'));
    assert.ok(html.includes('function advance('));
    assert.ok(html.includes('<style>'));
    assert.doesNotMatch(html, /<(script|link) [^>]*(src|href)=/i);
    assert.notEqual(build().status, 0);
    assert.equal(fs.readFileSync(target, 'utf8'), html);
  } finally {
    if (fs.existsSync(target)) fs.unlinkSync(target);
    fs.rmdirSync(temp);
  }
});
