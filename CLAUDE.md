# CLAUDE.md — piano_rebellion_apps (public repo)

This repo is PUBLIC and its gh-pages branch is the live studio app site.

## Names (LOCKED 2026-11-13, Derek, relaying a beta tester's request)
- Never put a student's or beta tester's name in a commit message, PR title or body, branch name, code comment, file name or app text.
- Credit feedback generically: "beta tester request", "student feedback".
- The only names allowed in app credits are the ones Derek approves (Derek Berg, Evan Dunn).
- **Check before you ask (LOCKED 2026-11-17, Derek, all repos):** before any question to Derek, buttons included, search this repo, the sibling repos, Notion, the connected mailbox and anything already in the chat; derive the answer when the data supports it and cite the source in one line. Ask only what no source answers. Source of truth: `dereks-dashboard` CLAUDE.md §HARD RULES (reference only).

## Changelog (LOCKED 2026-11-20, Derek)
- Every version bump adds an entry to `CHANGELOG.html` in the same commit (newest first, Added/Changed/Fixed, folder path).
- `CHANGELOG.html` is never linked from the hub or any page.

## Beta lane and app feedback (LOCKED 2026-11-20, Derek, button "Beta lane first")
- Student and Claude-scan requests live in Notion APP UPDATES (DB); the public Jotform feeds it; the daily Routine "Apps - Daily Feedback & Update Run" (7:41 PM CT) triages, builds and ships.
- Every auto-shipped change goes to the beta copy first: `python3 tools/make_beta.py <folder> <gh-pages worktree>` writes `<folder>-beta/index.html` on gh-pages (noindex, BETA ribbon, never linked). The next run promotes it to the live folder after 24 hours with no new errors and no Declined.
- main can hold a change that is still in beta. Before publishing any app folder from main to gh-pages by hand, check APP UPDATES rows with Status "Beta" for that app; publish only what is meant to go live.

## Background playback (LOCKED 2026-12-02, owner: 'that definitely needs to be corrected on any app we make')
- Every app that plays sound must keep playing when the user switches tabs or apps, or locks the screen, using `shared/bgaudio.js` (iPad/iPhone Safari suspends a hidden page's AudioContext; a playing `<audio>` element keeps going). New apps adopt it before release.
- Pattern (see the header of `shared/bgaudio.js` and Simple Metronome 2026-12-02.4): `navigator.audioSession.type='playback'`, `player.unlock()` on the Start tap, `player.prepare(loopBuffer, gain)` while visible, hand over to the `<audio>` element on hidden and back to Web Audio on visible, phase-aligned. Foreground timing must not change; check with `tools/check_bgaudio.js` (adapt it per app) and the app's own checker.
- 'playback' plays through the silent switch and pauses other apps' music; say so in the app's notes. A desktop browser cannot reproduce iPad background suspension: every adoption is tested on a real iPad before it leaves beta.
- Adopted: Simple Metronome (`simple-metronome/`, 2026-12-02.4, beta).
- To adopt (continuous audio):
  - Modal Metronome (`drum-machine/`): rendered grooves looped on Web Audio, same shape as Simple Metronome; fills and bass lines change bar to bar, so the WAV needs a longer span.
  - Hanon Speed Trainer (`hanon-player/`): already plays `<audio>` tracks; add audioSession + Media Session handlers and confirm on iPad.
  - Song Dissector (`song-player/`): Web Audio playback with pitch/speed processing; hidden needs a rendered `<audio>` copy of the current section or a MediaStream route.
  - Blues Shuffle and Major 7th play-alongs (`practice-player/blues-shuffle/`, `practice-player/major-7th/`): decoded tracks on Web Audio; loop in an `<audio>` element while hidden.
  - Meter Master (`meter-master/`), Rhythm Trainer (`rhythm-trainer/`), Riff Simon Says (`riff-says/`): groove or click plus microphone; background matters less (the student must tap or play on the page), decide per app whether to hold or pause cleanly.
  - Moonbeam Cartridge Club (`arcade/`): game music; pause cleanly when hidden is acceptable.
- Not needed (short sounds only, or microphone tuners): Ear Trainer, Key Finder, Note Sprint, Symbol Memory, Guitar and Piano Strobe Tuners, Pop Quiz, Fab Fours, Couch Tour.
