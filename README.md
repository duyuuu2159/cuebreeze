> **Development has moved.** [Open the maintained project](https://github.com/duyuuu2159/duyu-offline/tree/main/apps/cuebreeze). This repository preserves the original versions and history.

# CueBreeze

[简体中文](README.zh-CN.md) · [Example take](examples/rehearsal.cuebreeze.json) · [Project format](docs/format.md) · [MIT](LICENSE)

**A teleprompter that tells you where a rehearsal ran long.** Read from a laptop or a second screen, compare each section with its target, then replay the scrolling pace without a microphone. Works offline in English and Simplified Chinese.

![CueBreeze showing the first section of The Morning Ferry, with speed and display controls](docs/desktop.png)

## Run a first take

1. Open [index.html](index.html) in a recent desktop browser. Keep its `src/` folder beside it. No server, account, install or build is required.
2. Press **Space** or tap the script. Adjust speed with **↑ / ↓**. Click a section in **Rundown** or use **← / →** to move between sections.
3. Press the flag to finish early, or read to the end. In **Timing report**, inspect each split, choose **Replay pace**, or download a UTF-8 CSV/Markdown report for notes and issue trackers.
4. Use **Files → Save project** before closing. Nothing is uploaded or automatically stored. Open the resulting `.cuebreeze.json` to continue, including on a different machine.

**Try a comparison without waiting:** open [the rehearsal example](examples/rehearsal.cuebreeze.json) through **Files → Open project or text**. It resumes paused at 00:23.8. In **Timing report → Last finished take**, the crossing went about 1.7 seconds over target even though the whole show came in under time.

![Actual time bars, target ticks, and the overrun in the second section](docs/report.png)

## Write a script

Paste plain text into **Edit script** or import UTF-8 `.txt` or `.md`. Each nonempty line becomes a paragraph; Markdown is not rendered. Both markers below are optional.

```text
# Opening | 00:12
At five this morning, the harbor sounded like a kitchen.
[pause 1.5]
A spoon tapped the rim of a cup.

# Crossing
The first ferry is pulling away.
```

- `# Title | mm:ss` starts a section. A target guides the comparison; it never changes scrolling speed. Omit the target for a fixed estimate, marked with an asterisk.
- `[pause 1.5]` or `[暂停 1.5]` holds the upcoming line for 1.5 seconds **while the clock runs**. Markers can also go inside a line, where they break the text. Manual pauses stop both clock and motion.
- Speed counts words or individual CJK characters per minute, not pixels. Resizing the window, changing text size or mirroring preserves the logical reading position.
- **中文 / EN** changes the interface, not your text. **Files** includes two original fictional radio scripts: [The Morning Ferry](examples/morning-ferry.txt) and [清晨的渡轮](examples/morning-ferry.zh-CN.txt).

<table>
<tr>
<td width="32%"><img src="docs/mobile.png" width="300" alt="Chinese touch controls, script and rundown on a phone"></td>
<td valign="top">

### On stage

Tap the script to play or pause. Drag it vertically or use the progress slider to reposition; scrubbing stops playback. Use focus mode to give the entire viewport to the reader. The controls fade while rolling and return on pointer movement or pause.

The monitor button on wider screens opens a clean display. Allow pop-ups, move it to the second screen, and keep the controller visible. Both displays use one clock and independent text wrapping. Closing the external window unexpectedly pauses the controller.

The display is a fresh, directly controlled blank window. It does not read another file, require cross-tab storage, or rely on two local files sharing an origin. It is **not** a network remote.

</td>
</tr>
</table>

### Keyboard

| Shortcut | Action |
| --- | --- |
| Space | Play, pause or start another take |
| ← / → | Previous / next section |
| ↑ / ↓ | Change speed by 5 units per minute |
| − / + | Change font size by 2 px |
| F / M | Focus mode / mirror horizontally |
| R | Return to start; prompts before discarding an unfinished run |
| E / ? | Edit script / quick start |
| Ctrl+S or ⌘S | Save project |
| Esc | Close a dialog, leave focus or replay, otherwise pause |

Use Tab to reach buttons and native sliders, and Enter or Space to activate buttons. Global shortcuts yield to dialogs and focused controls. The reading surface is itself a keyboard focus target.

## How to read the numbers

**Review the largest overrun.** When the selected take has a positive displayed delta, jump to that section's first timed visit. Replay continues along the recorded timeline. Repeat visits count; zero-time scrubs do not. Ties use script order. Exit replay to return to the untouched rehearsal.

- **Actual** is how long the prompter was advancing in a section, including marked holds and repeat visits. A jump adds no time to skipped text. The tool does not listen to speech or infer when you finished speaking.
- **Markdown** is a compact, escaped table containing the same section timings as CSV. It includes no script text, so it is convenient to paste into a review or issue without exposing the whole draft.
- **Replay** follows the recorded timing, jumps and speed changes. It does not record audio, video, manual pause lengths or exact pixel positions. In replay the slider seeks through time; leaving replay restores the working run.
- The controller pauses when its tab becomes hidden. If the browser stalls for more than 2.5 seconds, the unobservable gap is discarded and playback stops. A project always reopens stopped.
- The app retains the current run and the last finished take only. Applying changed script text clears both. Save a project before editing. Exported files contain readable text and are not encrypted.
- Limits: 5 MiB per import, 60,000 UTF-16 code units, 16,000 reading units including pause slots, 100 sections, 30,000 trace points and 24 hours per run. See [format details](docs/format.md).

## Make a portable HTML file

Node.js 20+ is only needed for tooling. Run from the repository root:

```sh
npm test
node tools/inline.cjs dist/cuebreeze.html
```

Open the generated HTML directly, or copy just that file to a presentation computer. The builder embeds all CSS, scripts, sample copy and the MIT license. It refuses to overwrite existing files; choose a new output name for another build.

### Browser checks

The integration suite needs Playwright Core **only for testing** and a Chromium-family browser. With Node.js available:

```sh
npm install --no-save --ignore-scripts --no-package-lock playwright-core@1.66.1
npx --no-install playwright-core install chromium
node tests/browser.cjs
```

Set `BROWSER_EXE` to use an existing Edge or Chromium binary instead of installing Chromium. Set `STUDIO_PATH` to any local build (default: `index.html`) and `QA_OUT` to an output folder (default: `.qa/browser`). For example in PowerShell:

```powershell
$env:STUDIO_PATH = (Resolve-Path .\dist\cuebreeze.html).Path
$env:QA_OUT = '.qa\portable'
node tests/browser.cjs
```

Tests load via `file://` with networking disabled. They check responsive layout, touch, real elapsed time and downloads, project round trips, replay and a second window. Because headless tabs stay visible, the visibility-change signal is simulated; the clock and UI remain live. The [workflow](.github/workflows/ci.yml) exercises both source and portable builds.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
