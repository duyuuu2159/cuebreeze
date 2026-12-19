/* One logical scroll map per screen. Both use the same controller time. */
(function () {
  'use strict';
  const C = globalThis.CueCore;
  const skin = `
  .cb-view {
    --cue: #6ee5c1;
    --line: 1.35;
    --eye: 31%;
    position: relative;
    overflow: hidden;
    user-select: none;
    touch-action: none;
    cursor: pointer;
    isolation: isolate;
    color: #f7fafa;
    font-family: "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  }
  .cb-mask {position:absolute; inset:0; overflow:hidden;
    mask-image:linear-gradient(to bottom, transparent, #0009 13%, #000 25%, #000 40%, #000b 65%, #0006 89%, transparent);}
  .cb-rail {position:absolute; width:100%; left:0; top:0; will-change:transform;}
  .cb-paper {max-width:30em; width:83%; margin:auto; line-height:var(--line); font-weight:550;
    letter-spacing:-.022em; overflow-wrap:anywhere; word-break:normal;}
  .cb-paper p {margin:0; padding:0 0 .56em; white-space:pre-wrap;}
  .cb-paper h3 {font:650 clamp(12px,.32em,21px)/1.4 "Segoe UI",system-ui,sans-serif;
    color:var(--cue); display:flex; gap:12px; align-items:center; margin:0;
    letter-spacing:.09em; text-transform:uppercase; padding:1.65em 0 1.1em;}
  .cb-paper h3::before {content:""; width:1.55em; height:2px; flex-shrink:0; background:currentColor;}
  .cb-breath {display:flex; align-items:center; gap:.58em; width:max-content;
    background:#142820; color:#84edc9; border:1px solid #26493b; border-radius:.45em; letter-spacing:.06em;
    padding:.38em .7em; font:650 clamp(12px,.29em,20px)/1.3 "Segoe UI",system-ui,sans-serif;
    text-transform:uppercase; margin:.15em 0 1.85em;}
  .cb-breath::before {content:""; width:.21em; height:.8em; border-inline:.19em solid currentColor;}
  .cb-line {position:absolute; top:var(--eye); transform:translateY(-50%); height:calc(1em * var(--line));
    inset-inline:0; border-block:1px solid #64f2bf24; pointer-events:none;
    background:linear-gradient(90deg,#59ffd10f,#59ffd106 20%,#59ffd106 80%,#59ffd10f);}
  .cb-line::before,.cb-line::after {content:""; position:absolute; top:50%;
    border:.16em solid transparent; border-left:.22em solid var(--cue); transform:translateY(-50%);}
  .cb-line::before {left:3%;}
  .cb-line::after {right:3%; transform:translateY(-50%) rotate(180deg);}
  .cb-mirror .cb-paper {transform:scaleX(-1);}
  `;

  class CueReader {
    constructor(root, model, settings) {
      const doc = this.doc = root.ownerDocument;
      this.root = root;
      if (!doc.querySelector('#cb-skin')) {
        const style = doc.createElement('style');
        style.id = 'cb-skin';
        style.textContent = skin;
        doc.head.append(style);
      }
      root.classList.add('cb-view');
      const node = (parent, className) => {
        const el = doc.createElement('div');
        el.className = className;
        parent.append(el);
        return el;
      };
      root.replaceChildren();
      this.line = node(root, 'cb-line');
      this.rail = node(node(root, 'cb-mask'), 'cb-rail');
      this.paper = node(this.rail, 'cb-paper');
      this.pos = 0;
      this.load(model, settings);
      this.observer = new doc.defaultView.ResizeObserver(() => this.measure());
      this.observer.observe(root);
    }

    load(model, settings) {
      const doc = this.doc;
      this.model = model;
      this.settings = settings;
      this.paper.replaceChildren();
      this.nodes = [];
      let last = -1;
      for (const block of model.blocks) {
        if (last !== block.section) {
          last = block.section;
          const title = doc.createElement('h3');
          title.textContent = C.pad(last + 1) + '   /   ' + (model.sections[last].name ||
            (settings.lang === 'zh' ? '讲稿' : 'Script'));
          this.paper.append(title);
        }
        const item = doc.createElement(block.pause ? 'div' : 'p');
        if (block.pause) {
          item.className = 'cb-breath';
          item.textContent = settings.lang === 'zh' ? '停顿 ' + block.pause / 1000 + ' 秒' :
            'Pause ' + block.pause / 1000 + 's';
        } else item.textContent = block.text;
        this.paper.append(item);
        this.nodes.push(item);
      }
      this.measure();
    }

    measure() {
      if (!this.root.isConnected || !this.root.clientWidth) return;
      const { root, settings, model } = this;
      // The displayed font-size setting is exact on every connected screen.
      this.size = settings.size;
      root.style.fontSize = this.size + 'px';
      root.style.setProperty('--eye', root.clientHeight < 230 ? '40%' : '31%');
      this.appearance();
      const origin = this.rail.getBoundingClientRect().top;
      const range = this.doc.createRange();
      const anchors = [];
      let pending = null, lastY = 0, markerY = 0;
      // Read all layout measurements after DOM writes. No geometry reads while rolling.
      model.blocks.forEach((block, index) => {
        const item = this.nodes[index];
        if (block.pause) {
          pending ??= block.start;
          const rect = item.getBoundingClientRect();
          markerY = rect.top - origin + rect.height / 2;
          return;
        }
        const text = item.firstChild;
        block.indices.forEach((start, i) => {
          range.setStart(text, start);
          range.setEnd(text, start + (block.text.codePointAt(start) > 65535 ? 2 : 1));
          const rect = range.getBoundingClientRect();
          const y = rect.top - origin + rect.height / 2;
          if (pending !== null) {
            // Keep the upcoming line steady for the entire timed pause.
            anchors.push([pending, y]);
            pending = null;
          }
          if (i === 0 || y > lastY + this.size * .6) {
            anchors.push([block.start + i, y]);
            lastY = y;
          }
        });
      });
      if (pending !== null) anchors.push([pending, markerY]);
      anchors.push([model.length, pending !== null ? markerY : lastY + this.size]);
      this.knots = anchors;
      this.eye = root.clientHeight * (root.clientHeight < 230 ? .4 : .31);
      this.show(this.pos);
    }

    appearance() {
      this.root.classList.toggle('cb-mirror', this.settings.mirror);
      this.line.hidden = !this.settings.guide;
    }

    show(pos) {
      this.pos = pos;
      if (!this.knots) return;
      const y = this.eye - C.project(this.knots, pos);
      this.rail.style.transform = 'translate3d(0,' + y.toFixed(2) + 'px,0)';
    }

    moveFrom(pos, dy) {
      return C.unproject(this.knots, C.project(this.knots, pos) + dy);
    }

    destroy() {
      this.observer.disconnect();
    }
  }
  globalThis.CueReader = CueReader;
})();
