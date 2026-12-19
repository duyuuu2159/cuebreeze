# Contributing

A contribution should keep the prompter runnable from a folder and as a single HTML file. Use browser APIs and plain JavaScript; do not add runtime dependencies, analytics, remote fonts or background storage. Keep private scripts, project exports and test captures out of commits.

- `src/core.js` is shared by the browser and the Node tests. Change time or format behavior here, not in a DOM callback. Document compatibility changes in [the format contract](docs/format.md).
- `src/reader.js` owns screen-specific layout and rendering. Verify at least two widths and a mirrored view. Do not use scrolling pixels as the source of truth.
- `src/studio.js` owns controls, dialogs, file I/O, and the single clock. The independent display is a renderer, not a second playback engine.
- Add both English and Simplified Chinese strings in `src/labels.js`. Keep the scripts in `examples/` and `src/samples.js` synchronized.

Before proposing a change, run `npm test` and the [offline browser checks](README.md#browser-checks) against the original and a fresh portable build. Include regression tests and describe what you saw. For display changes also try a real second screen, check focus and keyboard access, and switch tabs while playing. Use fictional copy in screenshots.

By contributing, you agree to license your changes under the [MIT license](LICENSE).
