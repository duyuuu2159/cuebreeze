# CueBreeze v1 · file and timing contract

[English guide](../README.md) · [中文指南](../README.zh-CN.md)

## Script

Plain UTF-8. LF, CRLF and CR are accepted. An initial byte-order mark is ignored. Each nonempty line is a paragraph unless it starts with a hash followed by whitespace. A section before the first heading is valid.

- Heading: `# Name` or `# Name | mm:ss`; one to 100 UTF-16 code units in the name, no vertical bars. Minutes have one to three digits, seconds have two digits in 00–59. A specified target must be positive.
- A section needs at least one non-marker paragraph or fragment. Consecutive headings, an empty trailing heading, or a script consisting only of holds are errors.
- A hold is `[pause 1.5]` or `[暂停 1.5]`. English spelling is case-insensitive. The decimal duration is in seconds, 0.1–60 inclusive with at most two fractional digits. A trailing `s` is accepted. Adjacent holds have separate durations.
- Each CJK character, other word, or pictograph is normally one reading unit. Contractions and hyphenated words count as one. A fragment consisting solely of punctuation gets a single fallback unit. The tokenizer is a heuristic, not a language-specific segmenter.
- An automatic target budgets 135 words/min for other words, 210 characters/min for CJK and the explicit holds. It rounds to whole seconds with a minimum of one second per section. It does **not** move when speed changes.

## Project JSON

A minimal, valid paused project:

```json
{
  "format": "CueBreeze",
  "version": 1,
  "title": "Two lines",
  "source": "# Intro | 00:05\nHello there. [pause 1]\nWelcome back.",
  "settings": { "speed": 120, "size": 48, "mirror": false, "guide": true, "lang": "en" },
  "current": [[0, 0], [1000, 2], [1500, 2.5]],
  "last": null,
  "finished": false
}
```

- Speed is an integer from 30 to 420 reading units/min. Font size is 22–88 CSS pixels. Interface language is `en` or `zh`.
- Each trace is an ordered list of `[activeMilliseconds, logicalPosition]` pairs. A speech unit and a hold both occupy one position; the hold's duration is fixed. The example above is halfway through the hold. Position zero is before the first unit. The first timestamp must equal zero, but the starting position need not be zero.
- Increasing timestamps interpolate linearly within one block. Repeated timestamps are instantaneous jumps. A replay at a jump chooses the last point at that timestamp. The controller merges equal-rate frames without crossing block boundaries.
- `current` always exists. `last` is null or the most recent completed or manually ended take. If `finished` is true, both traces must be identical. No playback starts on import.
- Split totals are derived from validated trace intervals rather than trusted from disk. Do not edit the script inside a saved trace: even if positions still fit, the timing would refer to different text. Use the editor to replace the script.
- [Sample project](../examples/rehearsal.cuebreeze.json) · [matching finished take CSV](../examples/finished.timings.csv)

## Timing and rendering

The controller advances from differences in a monotonic clock, not frame counts. Excess time flows across blocks, and time after the final block is discarded. Manual pauses and instant jumps add no active time. Re-entering a section accumulates more time there.

Each display measures line positions from its own DOM using UTF-16 word offsets. It interpolates a logical position to a vertical translation. The upcoming line remains stationary during holds. Wrapping, text sizing and screen resolution can differ without changing time or recorded positions.

The timeline scrubber follows **logical positions** in rehearsal and **elapsed time** during replay. Neither is an audio recording. The controller does not request microphone, camera, clipboard or filesystem permissions.

## Report CSV

UTF-8 with BOM. English column names: `section,title,target_s,actual_s,delta_s,units,marked_pause_s`. Times are seconds with three decimal places; delta is actual minus target. Counts and marked pause lengths describe the script once, not the number of revisits. A zero actual duration means no active time in the section. The final row is the total. Titles are quoted, embedded quotes doubled, and formula-like initial characters prefixed with an apostrophe. The Chinese interface localizes the headers and total label.
