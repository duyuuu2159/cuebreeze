'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../src/core.js');

const approx = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' ≠ ' + b);
const script = '# Opening | 00:04\nOne two [pause 1.5] three.\n# Close | 00:03\nFour five.';
function setup(source = script) {
  const m = C.parse(source);
  return [m, C.fresh(m)];
}

test('BOM, blank lines and CRLF produce a single implicit section', () => {
  const m = C.parse('\uFEFFHi there.\r\n\r\nHello!\r');
  assert.equal(m.sections.length, 1);
  assert.equal(m.blocks.length, 2);
  assert.equal(m.units, 3);
  assert.equal(m.sections[0].estimated, true);
});
test('heading targets, speech units and pause slots are independent', () => {
  const [m] = setup();
  assert.equal(m.target, 7000);
  assert.equal(m.units, 5);
  assert.equal(m.pauses, 1500);
  assert.equal(m.length, 6);
  assert.deepEqual(m.sections.map(s => [s.name, s.start, s.end]), [['Opening', 0, 4], ['Close', 4, 6]]);
});
test('Chinese and English markers can occur on the same line', () => {
  const m = C.parse('字[暂停 1.25]词[PAUSE 2s]again');
  assert.equal(m.pauses, 3250);
  assert.equal(m.units, 3);
  assert.equal(m.blocks.length, 5);
});
test('partial headings without the # separator remain spoken text', () => {
  const m = C.parse('#1 hit\n# Next\n#tag');
  assert.equal(m.blocks[0].text, '#1 hit');
  assert.equal(m.sections[1].name, 'Next');
});
test('word counter preserves contractions and hyphenated words', () => {
  assert.equal(C.offsets("don't stop — it’s well-lit.").length, 4);
});
test('CJK characters alongside Latin text count individually with valid UTF-16 offsets', () => {
  const text = '航海ABC東京🐬가';
  const indexes = C.offsets(text);
  assert.deepEqual(indexes, [0, 1, 2, 5, 6, 7, 9]);
  assert.equal(C.parse(text).sections[0].eastern, 5);
});
test('family emoji and combining accents do not become multiple words', () => {
  assert.equal(C.offsets('👨‍👩‍👦 cafe\u0301').length, 2);
});
test('punctuation-only lines still have finite scroll coordinates', () => {
  const [m, r] = setup('…\nHi');
  C.advance(r, m, 5000, 60);
  assert.equal(r.ms, 2000);
});
test('estimates include timed holds without changing explicit targets', () => {
  const m = C.parse('# intro\none two three [pause 3]\n# fixed | 00:01\nany text [pause 5]');
  assert.deepEqual(m.sections.map(s => s.target), [4000, 1000]);
});
test('invalid targets and zero durations are rejected', () => {
  for (const t of ['1:60', '00:00', '-1:20', '2:5', '00:12.5', '00:01:10', '']) {
    assert.throws(() => C.targetMs(t), /badTarget/);
  }
  assert.equal(C.targetMs('120:30'), 7230000);
});
test('invalid headings identify the source line', () => {
  assert.throws(() => C.parse('hello\n# A|B|C'), { message: 'badHeading', line: 2 });
  assert.throws(() => C.parse('# \ntext'), /badHeading/);
});
test('no silent-only or empty sections', () => {
  for (const text of ['', '\n', '[pause 1]', '# A\n# B\nText', 'Hello\n# End\n']) {
    assert.throws(() => C.parse(text), /noSpeech/);
  }
});
test('bad pause syntax never silently changes the timing', () => {
  for (const mark of ['[pause -1]', '[pause 0]', '[pause 61]', '[暂停]', '[pause 1', '[pause 2.555]']) {
    assert.throws(() => C.parse('A ' + mark + ' B'), /badPause/);
  }
});
test('enforces source, reading-unit and section limits', () => {
  assert.throws(() => C.parse('x'.repeat(C.LIMITS.chars + 1)), /tooLong/);
  assert.throws(() => C.parse('船'.repeat(C.LIMITS.units + 1)), /tooLong/);
  assert.throws(() => C.parse('# x\nhello\n'.repeat(C.LIMITS.sections + 1)), /tooMany/);
});
test('boundary lookup chooses the right-hand section and clamps the end', () => {
  const [m] = setup();
  assert.equal(C.blockAt(m, 2).pause, 1500);
  assert.equal(C.sectionAt(m, 3.99).index, 0);
  assert.equal(C.sectionAt(m, 4).index, 1);
  assert.equal(C.sectionAt(m, 6).index, 1);
});
test('one delayed frame spanning several blocks is billed by actual section', () => {
  const [m, r] = setup();
  C.advance(r, m, 5000, 60);
  assert.deepEqual(r.actual, [4500, 500]);
  assert.equal(r.pos, 4.5);
  assert.equal(r.ms, 5000);
});
test('time after natural completion is not billed', () => {
  const [m, r] = setup();
  C.advance(r, m, 60000, 120);
  assert.equal(r.ms, 4000);
  assert.equal(C.complete(r, m), true);
  assert.equal(r.pos, m.length);
  C.advance(r, m, 5, 120);
  assert.equal(r.ms, 4000);
});
test('manual pause means no advance: resuming does not reset a hold', () => {
  const [m, r] = setup();
  C.advance(r, m, 2750, 60);
  assert.equal(r.pos, 2.5);
  C.advance(r, m, 750, 240);
  assert.equal(r.pos, 3);
  assert.equal(r.ms, 3500);
});
test('adjacent pause marks keep separate exact durations', () => {
  const [m, r] = setup('[pause 1][pause 2]a[pause 0.5]');
  C.advance(r, m, 6000, 60);
  assert.equal(r.ms, 4500);
  assert.equal(C.atTime(r, 2000), 1.5);
  assert.equal(C.atTime(r, 4250), 3.5);
});
test('speed changes preserve exact progress and prior replay slopes', () => {
  const [m, r] = setup();
  C.advance(r, m, 500, 60);
  C.advance(r, m, 500, 120);
  assert.equal(r.pos, 1.5);
  assert.equal(C.atTime(r, 250), .25);
  assert.equal(C.atTime(r, 750), 1);
});
test('non-finite inputs and invalid speeds leave a run unchanged', () => {
  const [m, r] = setup();
  for (const dt of [NaN, Infinity, 0, -1]) C.advance(r, m, dt, 120);
  for (const speed of [0, 421, NaN, Infinity]) C.advance(r, m, 100, speed);
  C.seek(r, m, NaN);
  assert.deepEqual(r, C.fresh(m));
});
test('rehearsal started from a later section is replayable from that section', () => {
  const [m, r] = setup();
  C.seek(r, m, 4);
  C.advance(r, m, 500, 60);
  assert.equal(C.atTime(r, 0), 4);
  assert.deepEqual(r.actual, [0, 500]);
});
test('seeking backward retains previous timings and accumulates returns', () => {
  const [m, r] = setup();
  C.advance(r, m, 5000, 60);
  C.seek(r, m, 0);
  C.advance(r, m, 500, 60);
  assert.deepEqual(r.actual, [5000, 500]);
  assert.equal(C.atTime(r, 4999), 4.499);
  assert.equal(C.atTime(r, 5000), 0);
});
test('slider jumps are clamped and coalesced at one timestamp', () => {
  const [m, r] = setup();
  C.advance(r, m, 250, 60);
  C.seek(r, m, -42);
  C.seek(r, m, 3);
  C.seek(r, m, 900);
  assert.deepEqual(r.trace, [[0, 0], [250, .25], [250, 6]]);
});
test('replay clamps at both playback edges', () => {
  const [m, r] = setup();
  C.advance(r, m, 2500, 60);
  assert.equal(C.atTime(r, -1), 0);
  assert.equal(C.atTime(r, 9000), r.pos);
});
test('equal-slope frame compression preserves block boundaries', () => {
  const [m, r] = setup();
  for (let i = 0; i < 6500; i++) C.advance(r, m, 1, 60);
  assert.equal(r.trace.length, m.blocks.length + 1);
  approx(r.ms, 6500);
  approx(C.atTime(r, 2750), 2.5);
});
test('timing is invariant under variable frame cadence', () => {
  const [m, r] = setup('one two three four [pause 1.2] five\n# B\nsix seven');
  const expected = C.fresh(m);
  C.advance(expected, m, 3700, 133);
  let remaining = 3700;
  for (let i = 1; remaining; i++) {
    const dt = Math.min((i * 137) % 53 + 1, remaining);
    C.advance(r, m, dt, 133);
    remaining -= dt;
  }
  approx(r.ms, expected.ms);
  approx(r.pos, expected.pos);
  r.actual.forEach((ms, i) => approx(ms, expected.actual[i]));
});
test('line mapping is continuous and pauses hold one physical location', () => {
  const map = [[0, 100], [5, 160], [6, 160], [8, 240]];
  assert.equal(C.project(map, 2.5), 130);
  assert.equal(C.project(map, 5.5), 160);
  assert.equal(C.unproject(map, 160), 6);
  assert.equal(C.unproject(map, 200), 7);
});
test('reflow changes coordinates but not the spoken unit', () => {
  const wide = [[0, 40], [10, 80], [20, 120]];
  const narrow = [[0, 30], [5, 60], [10, 90], [15, 120], [20, 150]];
  const pos = C.unproject(wide, 70);
  assert.equal(C.project(narrow, pos), 75);
  assert.equal(C.unproject(narrow, 75), pos);
});
test('clock rounds across minute boundaries without a negative zero', () => {
  assert.equal(C.clock(59999, true), '01:00.0');
  assert.equal(C.clock(3600000), '60:00');
  assert.equal(C.delta(-.5), '00:00.0');
  assert.equal(C.delta(-1600), '−00:01.6');
  assert.equal(C.delta(100), '+00:00.1');
});
test('a report with no displayed overrun does not offer a shortcut', () => {
  const m = C.parse('# 开场 | 00:01\n你好');
  const r = C.fresh(m);
  assert.equal(C.longestOverrun(m, r), null);
  C.advance(r, m, 1049, 60);
  assert.equal(C.longestOverrun(m, r), null);
  C.advance(r, m, 1, 60);
  assert.deepEqual(C.longestOverrun(m, r), { index: 0, excess: 50, ms: 0 });
});

test('revisits accumulate but replay begins at the first timed visit, not an earlier scrub', () => {
  const m = C.parse('# A | 00:01\nOne two\n# B | 00:01\nThree four');
  const r = C.restoreRun(m, [[0,2], [0,0], [1000,1], [1000,3], [2000,4], [2000,0],
    [2500,1], [2500,2], [4500,4]]);
  const before = JSON.stringify(r);
  const over = C.longestOverrun(m, r);
  assert.deepEqual(over, { index: 1, excess: 2000, ms: 1000 });
  assert.equal(C.atTime(r, over.ms), 3);
  assert.equal(JSON.stringify(r), before);
});

test('ties prefer the first section in the script and planned holds count', () => {
  const m = C.parse('# A | 00:01\n[pause 1] One\n# B | 00:01\nTwo three');
  const r = C.fresh(m);
  C.seek(r, m, 2);
  C.advance(r, m, 2000, 60);
  C.seek(r, m, 0);
  C.advance(r, m, 2000, 60);
  assert.deepEqual(C.longestOverrun(m, r), { index: 0, excess: 1000, ms: 2000 });
});

test('Markdown timing report is deterministic, escaped and bilingual', () => {
  const [m, r] = setup('One | two\n# 第二段 | 00:03\n三四 [暂停 1.2]');
  C.advance(r, m, 2500, 120);
  const en = C.markdownReport(m, r, 'en', 'A | **rehearsal** `draft` <script>');
  assert.match(en, /^# Timing report\n/);
  assert.match(en, /A &#124; &#42;&#42;rehearsal&#42;&#42; &#96;draft&#96; &lt;script&gt;/);
  assert.match(en, /\| 2 \| 第二段 \|/);
  assert.match(en, /\|  \| \*\*Total\*\* \|/);
  assert.doesNotMatch(en, /\r/);
  const zh = C.markdownReport(m, r, 'zh');
  assert.match(zh, /^# 计时报告\n/);
  assert.match(zh, /\| 段号 \| 段落 \|/);
});
