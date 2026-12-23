/*
 * CueBreeze's clock knows words, not pixels. One logical unit is a word,
 * a CJK character, or a timed pause. Only the renderer knows about wrapping.
 */
(function (global, factory) {
  const api = factory();
  if (typeof module === 'object') module.exports = api;
  else global.CueCore = api;
})(globalThis, function () {
  'use strict';

  const LIMITS = { chars: 60000, units: 16000, sections: 100, points: 30000, ms: 86400000 };
  const DEFAULTS = { speed: 135, size: 48, mirror: false, guide: true, lang: 'en' };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const valid = (n, lo, hi) => Number.isFinite(n) && lo <= n && n <= hi;
  const pad = n => String(n).padStart(2, '0');

  function clock(ms, tenths = false) {
    const n = Math.round(Math.abs(ms) / (tenths ? 100 : 1000));
    const sec = tenths ? Math.floor(n / 10) : n;
    return pad(Math.floor(sec / 60)) + ':' + pad(sec % 60) + (tenths ? '.' + n % 10 : '');
  }

  function delta(ms) {
    const n = Math.round(ms / 100);
    return (n ? (n < 0 ? '−' : '+') : '') + clock(n * 100, true);
  }

  class CueError extends Error {
    constructor(code, line = 0) {
      super(code);
      this.line = line;
    }
  }

  function targetMs(token, line = 0) {
    const m = /^(\d{1,3}):([0-5]\d)$/.exec(token);
    if (!m || !(+m[1] || +m[2])) throw new CueError('badTarget', line);
    return (+m[1] * 60 + +m[2]) * 1000;
  }

  // Browser Range uses UTF-16 offsets. Never split emoji or strip the user's punctuation.
  const east = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const words = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{M}\p{N}])+(?:['’\-](?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{M}\p{N}])+)*|[\p{Extended_Pictographic}](?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;
  function offsets(text) {
    const list = Array.from(text.matchAll(words), match => match.index);
    return list.length ? list : [0];
  }

  // Lines beginning with "# " define sections. Pauses work inline and on their own.
  function parse(source) {
    if (typeof source !== 'string' || source.length > LIMITS.chars) throw new CueError('tooLong');
    const sections = [], blocks = [];
    let pos = 0, section, units = 0, pauses = 0;

    function next(name, target, line) {
      if (section && !section.units) throw new CueError('noSpeech', section.line);
      if (sections.length >= LIMITS.sections) throw new CueError('tooMany', line);
      section = { index: sections.length, name, target, line, start: pos, end: pos,
        units: 0, pauses: 0, eastern: 0, estimated: !target };
      sections.push(section);
    }

    function add(text, pause, line) {
      if (!section) next('', 0, line);
      const indices = pause ? null : offsets(text);
      const count = pause ? 1 : indices.length;
      if (pos + count > LIMITS.units) throw new CueError('tooLong', line);
      blocks.push({ text, pause, indices, section: section.index, start: pos, end: pos + count });
      if (pause) {
        pauses += pause;
        section.pauses += pause;
      } else {
        section.units += count;
        units += count;
        section.eastern += indices.filter(i => east.test(String.fromCodePoint(text.codePointAt(i)))).length;
      }
      pos += count;
      section.end = pos;
    }

    source.replace(/^\uFEFF/, '').split(/\r\n?|\n/).forEach((raw, index) => {
      const line = index + 1;
      const text = raw.trim();
      if (!text) return;
      if (/^#(?:\s|$)/.test(text)) {
        const parts = text.slice(1).split('|').map(part => part.trim());
        if (!parts[0] || parts[0].length > 100 || parts.length > 2) throw new CueError('badHeading', line);
        next(parts[0], parts.length === 2 ? targetMs(parts[1], line) : 0, line);
        return;
      }
      const pieces = text.split(/(\[(?:pause|暂停)\b[^\]]*\]|\[暂停[^\]]*\])/i);
      for (const piece of pieces) {
        const part = piece.trim();
        if (!part) continue;
        if (/\[(?:pause\b|暂停)/i.test(part)) {
          const match = /^\[(?:pause|暂停)\s+(\d{1,2}(?:\.\d{1,2})?)\s*s?\]$/i.exec(part);
          if (!match || !valid(+match[1], 0.1, 60)) throw new CueError('badPause', line);
          add('', +match[1] * 1000, line);
        } else add(part, 0, line);
      }
    });
    if (!section || !section.units) throw new CueError('noSpeech', section?.line);
    let target = 0;
    for (const s of sections) {
      if (s.estimated) {
        const ms = (s.units - s.eastern) * 60000 / 135 + s.eastern * 60000 / 210 + s.pauses;
        s.target = Math.max(1000, Math.round(ms / 1000) * 1000);
      }
      target += s.target;
    }
    return { blocks, sections, length: pos, units, pauses, target };
  }

  // Upper bound makes jumps at the same timestamp right-continuous during replay.
  function floorAt(rows, value, get) {
    let left = 0, right = rows.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (get(rows[mid]) <= value) left = mid + 1;
      else right = mid;
    }
    return Math.max(0, left - 1);
  }

  const blockAt = (model, pos) => model.blocks[floorAt(model.blocks, pos, b => b.start)];
  const sectionAt = (model, pos) => model.sections[floorAt(model.sections, pos, s => s.start)];

  function fresh(model) {
    return { pos: 0, ms: 0, actual: model.sections.map(() => 0), trace: [[0, 0]] };
  }

  // A jump costs no active time. Coalesce repeated scrubs and equal-slope frames.
  function seek(run, model, pos) {
    if (!Number.isFinite(pos)) return;
    const end = clamp(pos, 0, model.length);
    if (end === run.pos || run.trace.length >= LIMITS.points) return;
    const last = run.trace.at(-1);
    if (run.trace.at(-2)?.[0] === run.ms || !run.ms) last[1] = end;
    else run.trace.push([run.ms, end]);
    run.pos = end;
  }

  function advance(run, model, dt, speed) {
    if (!valid(speed, 30, 420) || !Number.isFinite(dt) || dt <= 0) return;
    let left = Math.min(dt, LIMITS.ms - run.ms);
    while (left > 0 && run.pos < model.length && run.trace.length < LIMITS.points) {
      const block = blockAt(model, run.pos);
      const rate = block.pause || 60000 / speed;
      const remaining = (block.end - run.pos) * rate;
      const spent = Math.min(left, remaining);
      const stop = left + 1e-7 >= remaining;
      const last = run.trace.at(-1), prev = run.trace.at(-2);
      const slope = prev && last[1] > prev[1] ? (last[0] - prev[0]) / (last[1] - prev[1]) : 0;
      const merge = prev && prev[1] >= block.start && last[0] > prev[0] && Math.abs(slope - rate) < 1e-5;
      run.pos = stop ? block.end : run.pos + spent / rate;
      run.ms += spent;
      run.actual[block.section] += spent;
      if (merge) run.trace[run.trace.length - 1] = [run.ms, run.pos];
      else run.trace.push([run.ms, run.pos]);
      left -= spent;
    }
  }

  function atTime(run, ms) {
    const i = floorAt(run.trace, ms, p => p[0]);
    const [a, pos] = run.trace[i], next = run.trace[i + 1];
    if (!next || ms <= a) return pos;
    return pos + (next[1] - pos) * (ms - a) / (next[0] - a);
  }

  function longestOverrun(model, run) {
    let best = null;
    for (const { index, target } of model.sections) {
      const excess = run.actual[index] - target;
      if (Math.round(excess / 100) > 0 && (!best || excess > best.excess)) {
        best = { index, excess };
      }
    }
    if (!best) return null;
    // Zero-duration jumps are not visits. A timed interval belongs to its start block.
    for (let i = 0; i + 1 < run.trace.length; i++) {
      const [ms, pos] = run.trace[i];
      if (run.trace[i + 1][0] > ms && blockAt(model, pos).section === best.index) {
        return { ...best, ms };
      }
    }
    return null;
  }

  function complete(run, model) {
    return run.pos >= model.length || run.ms >= LIMITS.ms || run.trace.length >= LIMITS.points;
  }

  // Display position is a piecewise interpolation, never accumulated scrollTop.
  function project(knots, pos) {
    const i = floorAt(knots, pos, row => row[0]);
    const [start, y] = knots[i], end = knots[i + 1];
    if (!end || pos <= start) return y;
    return y + (end[1] - y) * (pos - start) / (end[0] - start);
  }

  function unproject(knots, y) {
    const i = floorAt(knots, y, row => row[1]);
    const [pos, top] = knots[i], end = knots[i + 1];
    if (!end || y <= top) return pos;
    return pos + (end[0] - pos) * (y - top) / (end[1] - top);
  }

  // Project files store only the trace. Derive all timing totals on import.
  function restoreRun(model, trace) {
    if (!Array.isArray(trace) || !trace.length || trace.length > LIMITS.points) throw new CueError('badTrace');
    const run = fresh(model);
    run.trace = [];
    for (const point of trace) {
      if (!Array.isArray(point) || point.length !== 2) throw new CueError('badTrace');
      const [ms, pos] = point;
      if (!valid(ms, run.ms, LIMITS.ms) || !valid(pos, 0, model.length) ||
          (!run.trace.length && ms !== 0)) throw new CueError('badTrace');
      if (ms > run.ms) {
        const block = blockAt(model, run.pos);
        if (pos <= run.pos || pos > block.end) throw new CueError('badTrace');
        const rate = (ms - run.ms) / (pos - run.pos);
        const tolerance = 0.01;
        if (block.pause ? Math.abs(rate - block.pause) > tolerance :
          !valid(rate, 60000 / 420 - tolerance, 2000 + tolerance)) throw new CueError('badTrace');
        run.actual[block.section] += ms - run.ms;
      }
      run.ms = ms;
      run.pos = pos;
      run.trace.push([ms, pos]);
    }
    return run;
  }

  function encode({ title, source, settings, run, take, finished }) {
    return JSON.stringify({ format: 'CueBreeze', version: 1, title, source,
      settings, current: run.trace, last: take?.trace ?? null, finished });
  }

  function decode(text) {
    let file;
    try { file = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { throw new CueError('badFile'); }
    if (!file || file.format !== 'CueBreeze' || file.version !== 1 ||
        typeof file.title !== 'string' || !file.title.trim() || file.title.length > 100 ||
        typeof file.finished !== 'boolean') throw new CueError('badFile');
    const f = file.settings;
    if (!f || !['en', 'zh'].includes(f.lang) || !Number.isInteger(f.speed) ||
        !valid(f.speed, 30, 420) || !Number.isInteger(f.size) || !valid(f.size, 22, 88) ||
        typeof f.mirror !== 'boolean' || typeof f.guide !== 'boolean') throw new CueError('badSettings');
    const settings = Object.fromEntries(Object.keys(DEFAULTS).map(k => [k, f[k]]));
    const model = parse(file.source);
    const run = restoreRun(model, file.current);
    const take = file.last === null ? null : restoreRun(model, file.last);
    if ((take && !take.ms) || (file.finished && (!take || JSON.stringify(run.trace) !== JSON.stringify(take.trace)))) {
      throw new CueError('badTrace');
    }
    return { title: file.title, source: file.source, settings, model, run, take, finished: file.finished };
  }

  function csvText(s) {
    const text = String(s);
    return '"' + (/^[\s]*[=+\-@\t\r]/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
  }

  function report(model, run, lang = 'en') {
    const zh = lang === 'zh';
    const rows = [zh ? '段号,段落,目标秒数,实际秒数,差值秒数,字词数,标记停顿秒数'
      : 'section,title,target_s,actual_s,delta_s,units,marked_pause_s'];
    function row(i, title, plan, actual) {
      const sec = ms => (ms / 1000).toFixed(3);
      rows.push([i, csvText(title), sec(plan.target), sec(actual), sec(actual - plan.target),
        plan.units, sec(plan.pauses)].join(','));
    }
    model.sections.forEach((s, i) => row(i + 1, s.name || (zh ? '讲稿' : 'Script'), s, run.actual[i]));
    row('', zh ? '总计' : 'Total', model, run.ms);
    return '\uFEFF' + rows.join('\r\n') + '\r\n';
  }

  // A plain-text companion to CSV for issue trackers, chat and rehearsal notes.
  // Escape user text as plain Markdown; the script itself is never included.
  function markdownReport(model, run, lang = 'en', title = '') {
    const zh = lang === 'zh';
    const clean = value => String(value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\\/g, '&#92;').replace(/`/g, '&#96;')
      .replace(/\r\n?|\n/g, '<br>')
      .replace(/[|*_~\[\]()]/g, character => ({ '|': '&#124;', '*': '&#42;', '_': '&#95;', '~': '&#126;', '[': '&#91;', ']': '&#93;', '(': '&#40;', ')': '&#41;' })[character]);
    const sec = ms => (ms / 1000).toFixed(3);
    const heading = zh ? '计时报告' : 'Timing report';
    const columns = zh
      ? ['段号', '段落', '目标秒数', '实际秒数', '差值秒数', '字词数', '标记停顿秒数']
      : ['Section', 'Title', 'Target (s)', 'Actual (s)', 'Delta (s)', 'Units', 'Marked pause (s)'];
    const lines = ['# ' + heading];
    if (title) lines.push('', '**' + clean(title) + '**');
    lines.push('', '| ' + columns.join(' | ') + ' |', '| ' + columns.map(() => '---').join(' | ') + ' |');
    model.sections.forEach((s, i) => {
      const name = s.name || (zh ? '讲稿' : 'Script');
      const actual = run.actual[i];
      lines.push('| ' + [i + 1, clean(name), sec(s.target), sec(actual), sec(actual - s.target),
        s.units, sec(s.pauses)].join(' | ') + ' |');
    });
    lines.push('|  | **' + (zh ? '总计' : 'Total') + '** | ' +
      [sec(model.target), sec(run.ms), sec(run.ms - model.target), model.units, sec(model.pauses)].join(' | ') + ' |');
    return lines.join('\n') + '\n';
  }

  return { DEFAULTS, LIMITS, clamp, clock, delta, pad, CueError, targetMs, offsets, parse,
    blockAt, sectionAt, fresh, seek, advance, atTime, complete, project, unproject,
    restoreRun, encode, decode, report, markdownReport, longestOverrun };
});
