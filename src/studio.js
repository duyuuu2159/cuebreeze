/* Offline controller. No localStorage, browser permissions or server required. */
(function () {
  'use strict';
  const C = globalThis.CueCore;
  const $ = id => document.getElementById(id);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const lang = navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  let project, running = false, stamp = 0, frame = 0, display = null, review = null;
  let active = -1, shownMode = '', showingLast = false, draftSpeed, drag;
  let splits = [];
  let toastTimer, idleTimer;
  const t = key => CueLabels[key]?.[project.settings.lang === 'zh' ? 1 : 0] || key;
  const titleOf = s => s.name || t('script');
  const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };
  const viewPos = () => review ? C.atTime(review.run, review.ms) : project.run.pos;
  const isFocused = () => document.body.classList.contains('focused');
  const reader = $('reader');
  function fresh(title, source, settings) {
    const model = C.parse(source);
    return { title, source, settings, model, run: C.fresh(model), take: null, finished: false };
  }
  project = fresh(CueSamples[lang].title, CueSamples[lang].source,
    { ...C.DEFAULTS, lang, speed: lang === 'zh' ? 210 : 135, size: innerWidth < 681 ? 32 : 48 });
  const mainReader = new CueReader(reader, project.model, project.settings);

  function icon(key) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    svg.classList.add('icon');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', '#i-' + key);
    svg.append(use);
    return svg;
  }
  function describe(el, label) {
    el.setAttribute('aria-label', label);
    if (el.matches('button, input')) el.title = label;
  }
  function labelPage() {
    document.documentElement.lang = project.settings.lang === 'zh' ? 'zh-CN' : 'en';
    document.title = project.title + ' · CueBreeze';
    text($('title'), project.title);
    $('title').title = project.title;
    all('[data-t]').forEach(el => text(el, t(el.dataset.t)));
    all('[data-a]').forEach(el => describe(el, t(el.dataset.a)));
    all('[data-icon]').forEach(el => {
      if (!el.querySelector('svg')) el.prepend(icon(el.dataset.icon));
    });
    text($('language'), project.settings.lang === 'en' ? '中文' : 'EN');
    text($('target'), C.clock(project.model.target));
    text($('fullTarget'), C.clock(project.model.target));
    text($('count'), project.model.sections.length + ' ' + t('segments'));
    $('target').parentElement.title = t('target');
    $('speed').value = project.settings.speed;
    $('size').value = project.settings.size;
    $('guide').checked = project.settings.guide;
    $('tips').replaceChildren();
    for (const key of ['editHint', 'runHint', 'timeHint', 'displayHint']) {
      const li = document.createElement('li');
      li.textContent = t(key);
      $('tips').append(li);
    }
    $('keymap').replaceChildren();
    const keys = [['Space', 'playPause'], ['← →', 'section'], ['↑ ↓', 'speed'], ['− +', 'size'],
      ['F', 'focus'], ['M', 'mirror'], ['R', 'reset'], ['E', 'edit'], ['Ctrl+S', 'save'], ['?', 'help']];
    for (const [shortcut, key] of keys) {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      for (const item of shortcut.split(' ')) {
        const kbd = document.createElement('kbd');
        kbd.textContent = item;
        dt.append(kbd);
      }
      dd.textContent = t(key);
      $('keymap').append(dt, dd);
    }
  }

  function settingsUI() {
    const { settings } = project;
    text($('rateValue'), settings.speed + ' ' + t('wpm'));
    text($('sizeValue'), settings.size + ' px');
    $('mirror').setAttribute('aria-pressed', settings.mirror);
    $('screen').setAttribute('aria-pressed', !!display);
    $('focus').setAttribute('aria-pressed', isFocused());
    describe($('focus'), t(isFocused() ? 'exitFocus' : 'focus'));
    $('focus').replaceChildren(icon(isFocused() ? 'exit' : 'focus'));
    for (const input of [$('speed'), $('size')]) {
      const pc = 100 * (input.value - input.min) / (input.max - input.min);
      input.style.setProperty('--pc', pc + '%');
    }
    $('speed').setAttribute('aria-valuetext', $('rateValue').value);
    $('size').setAttribute('aria-valuetext', $('sizeValue').value);
  }

  function chapters() {
    active = -1;
    splits = [];
    $('sections').replaceChildren();
    $('marks').replaceChildren();
    for (const s of project.model.sections) {
      const button = document.createElement('button');
      button.className = 'chapter';
      for (const [name, content] of [['index', C.pad(s.index + 1)], ['name', titleOf(s)],
        ['time', (s.estimated ? '*' : '') + C.clock(s.target)]]) {
        const span = document.createElement('span');
        span.className = name;
        span.textContent = content;
        button.append(span);
      }
      const split = document.createElement('span');
      split.className = 'spent';
      split.hidden = true;
      split.title = t('actual');
      button.lastChild.append(split);
      splits.push(split);
      button.title = titleOf(s) + ' · ' + t('goal') + ' ' + C.clock(s.target);
      button.onclick = () => goTo(s.index);
      $('sections').append(button);
      if (s.index) {
        const tick = document.createElement('i');
        tick.style.left = (100 * s.start / project.model.length) + '%';
        $('marks').append(tick);
      }
    }
  }

  function refresh() {
    labelPage();
    settingsUI();
    chapters();
    mainReader.load(project.model, project.settings);
    if (display) {
      display.window.document.title = document.title;
      display.window.document.documentElement.lang = document.documentElement.lang;
      display.reader.load(project.model, project.settings);
    }
    shownMode = '';
    draw();
  }

  function updateCommands() {
    const { run, finished } = project;
    const key = running ? 'stop' : (review ? 'start' : finished ? 'restart' : run.ms ? 'continue' : 'start');
    $('play').replaceChildren(icon(running ? 'pause' : 'play'));
    describe($('play'), t(key));
    $('leaveReplay').hidden = !review;
    $('marks').hidden = !!review;
    $('stage').classList.toggle('replaying', !!review);
    $('finish').disabled = !!review || finished || (!running && !run.ms);
    $('speed').disabled = !!review;
    $('prev').disabled = !!review || active <= 0;
    $('next').disabled = !!review || active >= project.model.sections.length - 1;
    for (const el of $('sections').children) el.disabled = !!review;
  }

  function draw() {
    const { model, run, finished } = project;
    const pos = viewPos(), s = C.sectionAt(model, pos), block = C.blockAt(model, pos);
    const pc = review ? review.ms / review.run.ms : pos / model.length;
    const mode = review ? (running ? 'review' : 'reviewPause') : finished ? 'done' :
      running ? (block.pause ? 'hold' : 'playing') : (run.ms || pos) ? 'paused' : 'ready';
    text($('counter'), C.clock(review ? review.ms : run.ms, true));
    text($('target'), C.clock(review ? review.run.ms : model.target));
    const modeChanged = s.index !== active || shownMode !== mode;
    for (let i = 0; i < splits.length; i++) {
      if (i !== s.index && !modeChanged) continue;
      const split = splits[i], spent = run.actual[i];
      if (split.hidden !== !!(review || !spent)) split.hidden = !!(review || !spent);
      if (!split.hidden) {
        text(split, C.clock(spent, true));
        split.classList.toggle('over', spent > model.sections[i].target);
      }
    }
    if (modeChanged) {
      const moved = s.index !== active;
      active = s.index;
      shownMode = mode;
      $('status').dataset.mode = mode;
      text($('status'), t(mode));
      text($('position'), C.pad(active + 1) + '  /  ' + titleOf(s));
      Array.from($('sections').children).forEach((button, i) => {
        button.setAttribute('aria-current', i === active ? 'true' : 'false');
        const done = !review && run.actual[i] > 0 && (i !== active || finished);
        button.classList.toggle('done', done);
        if (done) button.firstChild.replaceChildren(icon('check'));
        else button.firstChild.textContent = C.pad(i + 1);
      });
      if (moved) {
        const list = $('sections'), el = list.children[active];
        const offset = el.getBoundingClientRect().top - list.getBoundingClientRect().top;
        if (offset < 0 || offset + el.offsetHeight > list.clientHeight) list.scrollTop += offset;
      }
      updateCommands();
    }
    const value = Math.round(pc * 10000);
    if ($('seek').valueAsNumber !== value) $('seek').value = value;
    $('seek').style.setProperty('--pc', value / 100 + '%');
    const progress = Math.round(pc * 100) + '%';
    text($('percent'), progress);
    $('seek').setAttribute('aria-valuetext', titleOf(s) + ', ' + progress);
    mainReader.show(pos);
    if (display) display.reader.show(pos);
  }

  function notice(message) {
    clearTimeout(toastTimer);
    $('toast').textContent = t(message);
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3900);
  }

  function wake() {
    clearTimeout(idleTimer);
    document.body.classList.remove('idle');
    if (running && isFocused()) idleTimer = setTimeout(() => document.body.classList.add('idle'), 2400);
  }

  function halt() {
    running = false;
    cancelAnimationFrame(frame);
    wake();
  }

  // Consume real active time exactly once, including the last fraction of a frame.
  function settle() {
    if (!running) return;
    const now = performance.now(), ms = now - stamp;
    stamp = now;
    if (ms > 2500) {
      halt();
      notice('hidden');
    } else if (review) {
      review.ms = Math.min(review.ms + ms, review.run.ms);
      if (review.ms >= review.run.ms) halt();
    } else {
      C.advance(project.run, project.model, ms, project.settings.speed);
      if (C.complete(project.run, project.model)) {
        halt();
        if (project.run.ms) {
          project.take = project.run;
          project.finished = true;
        }
      }
    }
  }

  function animate() {
    settle();
    draw();
    if (running) frame = requestAnimationFrame(animate);
    else if (project.finished && !review) openReport();
  }
  function pause() {
    settle();
    halt();
    draw();
  }
  function toggle() {
    if (running) return pause();
    if (document.hidden || document.querySelector('dialog[open]')) return;
    if (review) {
      if (review.ms === review.run.ms) review.ms = 0;
    } else if (project.finished || C.complete(project.run, project.model)) resetRun();
    stamp = performance.now();
    running = true;
    wake();
    draw();
    frame = requestAnimationFrame(animate);
  }
  function resetRun() {
    project.run = C.fresh(project.model);
    project.finished = false;
    shownMode = '';
  }
  function restart() {
    pause();
    if (review) review.ms = 0;
    else {
      if (!project.finished && project.run.ms && !confirm(t('resetAsk'))) return;
      resetRun();
    }
    draw();
  }
  function goTo(i) {
    if (review || !project.model.sections[i]) return;
    settle();
    if (project.finished) resetRun();
    C.seek(project.run, project.model, project.model.sections[i].start);
    draw();
  }
  function finish() {
    pause();
    if (review || !project.run.ms) return;
    project.take = project.run;
    project.finished = true;
    draw();
    openReport();
  }
  function leaveReplay() {
    if (!review) return;
    pause();
    review = null;
    draw();
  }

  // Dialogs always pause first. Opening a file never mutates a running rehearsal.
  function modal(id) {
    pause();
    for (const dialog of all('dialog[open]')) dialog.close();
    $('toast').hidden = true;
    $(id).showModal();
  }
  function message(error) {
    return (error.line ? t('line') + ' ' + error.line + ': ' : '') +
      t(error instanceof C.CueError ? error.message : 'badFile');
  }
  function validate() {
    $('parser').classList.remove('warning');
    const changed = project.source !== $('source').value;
    $('editWarning').hidden = !changed || !(project.run.ms || project.take);
    try {
      const model = C.parse($('source').value);
      text($('parser'), [model.sections.length + ' ' + t('segments'), model.units + ' ' + t('words'),
        t('target') + ' ' + C.clock(model.target)].join('   ·   '));
      return true;
    } catch (error) {
      text($('parser'), message(error));
      $('parser').classList.add('warning');
      return false;
    }
  }

  function editor(title, source, speed = null) {
    modal('editor');
    draftSpeed = speed;
    $('name').value = title;
    $('source').value = source;
    validate();
    $('source').focus();
    $('source').setSelectionRange(0, 0);
    $('source').scrollTop = 0;
  }
  function insert(value, wholeLine = false) {
    const field = $('source');
    const start = field.selectionStart;
    const prefix = wholeLine && start && field.value[start - 1] !== '\n' ? '\n' : '';
    const suffix = wholeLine && field.value[start] !== '\n' ? '\n' : '';
    field.setRangeText(prefix + value + suffix, start, start, 'end');
    field.focus();
    validate();
  }
  function save(content, ext, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = project.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').slice(0, 80) + ext;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function saveProject() {
    pause();
    save(C.encode(project), '.cuebreeze.json', 'application/json');
  }
  async function importFile(input) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    const dialog = input === $('pickText') ? $('editor') : $('projects');
    try {
      if (file.size > 5 * 1024 * 1024) throw new C.CueError('badFile');
      const source = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (!dialog.open) return;
      if (input === $('pickProject') && /\.json$/i.test(file.name)) {
        const next = C.decode(source);
        if (!confirm(t('replace'))) return;
        project = next;
        review = null;
        dialog.close();
        refresh();
        notice('opened');
      } else {
        if (source.includes('\0')) throw new C.CueError('badFile');
        if (source.length > C.LIMITS.chars) throw new C.CueError('tooLong');
        const name = file.name.replace(/\.(md|txt)$/i, '').trim().slice(0, 100);
        editor(name || t('script'), source);
      }
    } catch (error) {
      const el = dialog === $('projects') ? $('fileError') : $('parser');
      el.textContent = message(error);
      el.classList.add('warning');
    }
  }

  const selectedRun = () => showingLast ? project.take : project.run;
  function reportRows() {
    const run = selectedRun();
    const { model } = project;
    text($('takeName'), project.title + '  ·  ' + t(showingLast ? 'lastRun' : 'currentRun'));
    $('currentRun').setAttribute('aria-pressed', !showingLast);
    $('lastRun').setAttribute('aria-pressed', showingLast);
    $('takeChoice').hidden = !project.take || project.finished;
    $('reportRows').replaceChildren();
    $('reportTotals').replaceChildren();
    const max = Math.max(...run.actual, ...model.sections.map(s => s.target));
    function add(body, name, target, actual, estimated) {
      const tr = document.createElement('tr');
      for (const value of [name, (estimated ? '*' : '') + C.clock(target),
        C.clock(actual, true), C.delta(actual - target)]) {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      }
      if (body === $('reportRows')) {
        const chart = document.createElement('span');
        chart.className = 'bar';
        chart.setAttribute('aria-hidden', 'true');
        chart.style.setProperty('--spent', (actual / max * 100) + '%');
        chart.style.setProperty('--planned', (target / max * 100) + '%');
        chart.style.setProperty('--signal', actual > target ? 'var(--danger)' : 'var(--accent)');
        tr.firstChild.append(chart);
      }
      if (Math.round((actual - target) / 100)) tr.lastChild.className = actual > target ? 'over' : 'under';
      body.append(tr);
    }
    model.sections.forEach((s, i) => add($('reportRows'), titleOf(s), s.target, run.actual[i], s.estimated));
    add($('reportTotals'), t('target'), model.target, run.ms, false);
    $('replay').disabled = !run.ms;
    const over = C.longestOverrun(model, run);
    const button = $('reviewOverrun');
    button.hidden = !over;
    if (over) {
      const label = t('overrun').replace('{n}', over.index + 1) + ' · ' + C.delta(over.excess);
      text($('overrunLabel'), label);
      describe(button, label + ' · ' + titleOf(model.sections[over.index]) + ' · ' + C.clock(over.ms, true));
    }
  }
  function openReport() {
    const wasShowingLast = review && review.run === project.take;
    leaveReplay();
    modal('summary');
    showingLast = !!(project.take && (project.finished || wasShowingLast || !project.run.ms));
    reportRows();
  }
  function replay(fromOverrun = false) {
    const run = selectedRun();
    if (!run.ms) return;
    const start = fromOverrun ? C.longestOverrun(project.model, run)?.ms : 0;
    if (start == null) return;
    $('summary').close();
    review = { ms: start, run };
    toggle();
  }

  function speedChange(value) {
    if (review) return;
    settle();
    $('speed').value = value;
    project.settings.speed = $('speed').valueAsNumber;
    settingsUI();
    draw();
  }
  function sizeChange(value) {
    $('size').value = value;
    project.settings.size = $('size').valueAsNumber;
    mainReader.measure();
    display?.reader.measure();
    settingsUI();
  }
  function appearance() {
    mainReader.appearance();
    display?.reader.appearance();
    settingsUI();
  }
  function mirror() {
    project.settings.mirror = !project.settings.mirror;
    appearance();
  }
  function focusMode() {
    const on = document.body.classList.toggle('focused');
    for (const el of all('.top,aside,footer')) el.inert = on;
    settingsUI();
    mainReader.measure();
    reader.focus({ preventScroll: true });
    wake();
  }

  // A fresh about:blank window inherits the opener's document context.
  // No file:// sibling access, cross-tab storage, message bus, or second clock.
  function detach(unexpected) {
    if (!display) return;
    const old = display;
    display = null;
    old.reader.destroy();
    clearInterval(old.watch);
    if (unexpected) {
      pause();
      notice('lost');
    } else if (!old.window.closed) old.window.close();
    settingsUI();
  }
  function screen() {
    if (display) return detach(false);
    const win = window.open('', '_blank', 'popup,width=1000,height=700');
    if (!win) return notice('blocked');
    try {
      const doc = win.document;
      doc.title = document.title;
      doc.documentElement.lang = document.documentElement.lang;
      doc.body.style.cssText = 'margin:0;background:#050808';
      const root = doc.createElement('main');
      root.style.cssText = 'height:100vh;cursor:default';
      doc.body.append(root);
      display = { window: win, reader: new CueReader(root, project.model, project.settings) };
      display.reader.show(viewPos());
      root.addEventListener('click', toggle);
      win.addEventListener('keydown', keyboard);
      const lost = () => {
        if (display?.window === win) detach(true);
      };
      win.addEventListener('pagehide', lost, { once: true });
      display.watch = setInterval(() => {
        try {
          if (win.closed || win.document !== doc) lost();
        } catch { lost(); }
      }, 500);
      settingsUI();
    } catch {
      win.close();
      notice('blocked');
    }
  }

  function keyboard(event) {
    if (event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 's') {
      event.preventDefault();
      if (!event.repeat) saveProject();
      return;
    }
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (key === 'escape') {
      if (isFocused()) focusMode();
      else if (review) leaveReplay();
      else pause();
      return;
    }
    if (event.target.matches?.('input,textarea,select,button,[contenteditable]')) return;
    const { speed, size } = project.settings;
    const commands = {
      ' ': toggle, arrowleft: () => goTo(active - 1), arrowright: () => goTo(active + 1),
      arrowup: () => speedChange(speed + 5), arrowdown: () => speedChange(speed - 5),
      '+': () => sizeChange(size + 2), '=': () => sizeChange(size + 2), '-': () => sizeChange(size - 2),
      r: restart, m: mirror, f: focusMode, '?': () => modal('manual'),
      e: () => editor(project.title, project.source)
    };
    if (!Object.hasOwn(commands, key)) return;
    event.preventDefault();
    if (event.repeat && !['arrowup', 'arrowdown', '+', '=', '-'].includes(key)) return;
    wake();
    commands[key]();
  }

  const handlers = {
    play: toggle, reset: restart, prev: () => goTo(active - 1), next: () => goTo(active + 1),
    finish, report: openReport, replay: () => replay(), reviewOverrun: () => replay(true),
    leaveReplay, mirror, screen, focus: focusMode, saveProject,
    currentRun: () => { showingLast = false; reportRows(); },
    lastRun: () => { showingLast = true; reportRows(); },
    edit: () => editor(project.title, project.source),
    sampleEn: () => editor(CueSamples.en.title, CueSamples.en.source, 135),
    sampleZh: () => editor(CueSamples.zh.title, CueSamples.zh.source, 210),
    files: () => { $('fileError').textContent = ''; modal('projects'); },
    help: () => modal('manual'), keys: () => modal('manual'),
    language: () => {
      project.settings.lang = project.settings.lang === 'zh' ? 'en' : 'zh';
      refresh();
    },
    saveScript: () => save(project.source, '.txt', 'text/plain;charset=utf-8'),
    csv: () => save(C.report(project.model, selectedRun(), project.settings.lang),
      '.timings.csv', 'text/csv;charset=utf-8'),
    markdown: () => save(C.markdownReport(project.model, selectedRun(), project.settings.lang, project.title),
      '.timings.md', 'text/markdown;charset=utf-8'),
    loadProject: () => $('pickProject').click(),
    addFile: () => $('pickText').click(),
    addPause: () => insert(project.settings.lang === 'zh' ? '[暂停 1.5]' : '[pause 1.5]'),
    addSection: () => insert('# ' + t('section') + ' | 00:20', true)
  };
  for (const [id, callback] of Object.entries(handlers)) $(id).onclick = callback;
  for (const button of all('[data-close]')) button.onclick = () => button.closest('dialog').close();
  $('guide').onchange = () => { project.settings.guide = $('guide').checked; appearance(); };
  $('speed').oninput = () => speedChange($('speed').value);
  $('size').oninput = () => sizeChange($('size').value);
  $('seek').oninput = () => {
    const fraction = $('seek').valueAsNumber / 10000;
    pause();
    if (review) review.ms = review.run.ms * fraction;
    else {
      if (project.finished) resetRun();
      C.seek(project.run, project.model, project.model.length * fraction);
    }
    draw();
  };
  $('source').oninput = validate;
  $('scriptForm').onsubmit = event => {
    event.preventDefault();
    if (!validate()) return;
    const title = $('name').value.trim() || t('script'), source = $('source').value;
    if (source !== project.source) {
      const settings = { ...project.settings, speed: draftSpeed || project.settings.speed };
      project = fresh(title, source, settings);
      review = null;
    } else project.title = title;
    $('editor').close();
    refresh();
  };
  for (const input of [$('pickProject'), $('pickText')]) input.onchange = () => importFile(input);

  reader.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { start: event.clientY, pos: viewPos(), ms: review?.ms, moved: false, id: event.pointerId };
    reader.setPointerCapture(event.pointerId);
  });
  reader.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    const dy = drag.start - event.clientY;
    if (!drag.moved && Math.abs(dy) < 7) return;
    if (!drag.moved) {
      pause();
      drag.moved = true;
    }
    if (review) review.ms = C.clamp(drag.ms + dy * 40, 0, review.run.ms);
    else {
      if (project.finished) resetRun();
      C.seek(project.run, project.model, mainReader.moveFrom(drag.pos, dy));
    }
    draw();
  });
  reader.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.id) return;
    if (!drag.moved) toggle();
    drag = null;
  });
  reader.addEventListener('lostpointercapture', () => { drag = null; });
  reader.addEventListener('click', event => { if (event.detail === 0) toggle(); });
  document.addEventListener('keydown', keyboard);
  document.addEventListener('pointermove', wake);
  // Pointer activation need not trap the next Space key. Preserve keyboard focus.
  document.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button && event.detail && !button.closest('dialog')) button.blur();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && running) {
      pause();
      notice('hidden');
    }
  });
  document.addEventListener('freeze', () => { if (running) pause(); });
  window.addEventListener('pagehide', () => { pause(); detach(false); });
  refresh();
})();
