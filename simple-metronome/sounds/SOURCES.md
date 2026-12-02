# Simple Metronome sound sources
Version 2.1.0 · Date 2026-12-02 (2.1.0: Timpani, Toms, Snare and Bongos added for Simple Metronome 2026-12-02.5)

Recordings for the Jingle bells, Cat (meow) and Dog (woof) sounds, replaced in Simple Metronome 2026-12-02.3 with new recordings the owner picked by ear (version 1.0.0 of this file listed the 2026-12-02.1 recordings). Each is under CC0 1.0 (public domain dedication, https://creativecommons.org/publicdomain/zero/1.0/): no attribution required, commercial use allowed. Licence read on each sound's page on 2026-12-02.

| File | Source | Author | Licence | Source quality | What was done |
|---|---|---|---|---|---|
| `jingle-bells.mp3` | https://freesound.org/people/Joao_Janz/sounds/482618/ ("Sleigh Bells 2_6") | Joao_Janz (Freesound) | CC0 1.0 | Freesound HQ preview (ogg ~192k) | Onset-detected trim (2 ms pre-roll, 1.5 ms fade-in), 120 Hz 4th-order high-pass, raised-cosine fade-out, 350 ms, peak-normalized to −1 dBFS, MP3 160 kbps CBR mono 44.1 kHz, no denoise |
| `cat.mp3` | https://bigsoundbank.com/mewing-kitten-3-weeks-s0390.html ("Mewing kitten (3 weeks)", from 7.121 s) | Joseph Sardin (BigSoundBank) | CC0 1.0 | BigSoundBank FLAC, 48 kHz (lossless) | Onset-detected trim (2 ms pre-roll, 1.5 ms fade-in), 150 Hz 4th-order high-pass, raised-cosine fade-out, 255 ms, peak-normalized to −1 dBFS, MP3 160 kbps CBR mono 44.1 kHz, no denoise |
| `dog.mp3` | https://bigsoundbank.com/barking-dog-2-s2954.html ("Barking dog #2", from 0.073 s) | Joseph Sardin (BigSoundBank) | CC0 1.0 | BigSoundBank FLAC, 48 kHz/24-bit, Sennheiser ME66 | Onset-detected trim (2 ms pre-roll, 1.5 ms fade-in), 90 Hz 4th-order high-pass, raised-cosine fade-out, 298 ms, peak-normalized to −1 dBFS, MP3 160 kbps CBR mono 44.1 kHz, no denoise |

Playback levels in `simple-metronome/index.html` (`voice()`): jingle ×1.3, cat ×0.7, dog ×0.83, so each sits near the hand clap and tambourine (RMS matched to about −17 dB).

Older files in this folder (`cowbell.mp3`, `cowbell-soft.mp3`, `tambourine.mp3`, `clap.mp3`, `shaker.mp3`) are not covered here; the cowbell is marked VCSL (CC0) in `simple-metronome/index.html`, and the tambourine and clap are noted in `CHANGELOG.html` as the Modal Metronome's recordings.

## Timpani, Toms, Snare and Bongos (Simple Metronome 2026-12-02.5, owner request)

All CC0 1.0. Two new files; the other four sounds reuse CC0 recordings already in the repo (no added bytes). Added size: 18.3 KB.

| Sound | File | Source | Licence | What was done |
|---|---|---|---|---|
| Timpani, level 3 (high drum) | `timpani-hi.mp3` | VCSL (Versilian Community Sample Library, Versilian Studios), `Membranophones/Struck Membranophones/Timpani 1/Hit/Timpani5_Hit_v4_rr1_Sum.wav`, https://github.com/sgossner/VCSL | CC0 1.0 (repository LICENSE, read 2026-12-02) | Stereo summed to mono, onset trim (2 ms pre-roll, 1.5 ms fade-in), 40 Hz high-pass, 700 ms with a 250 ms fade-out, peak-normalized to −1 dBFS, MP3 96 kbps CBR mono 44.1 kHz |
| Timpani, levels 2, 1 and subdivisions (low drum) | `timpani-lo.mp3` | VCSL, same folder, `Timpani3_Hit_v4_rr1_Sum.wav` (a fourth below) | CC0 1.0 | as above |
| Toms, level 3 (high tom) | `../../drum-machine/kits/jazz-virtuosity/tomh_center_4_1.mp3` | Virtuosity Drums (Versilian Studios and Karoryfer Samples), the Modal Metronome's jazz kit | CC0 1.0 | reused as is |
| Toms, other levels (low tom) | `../../drum-machine/kits/jazz-virtuosity/toml_center_3_1.mp3` | Virtuosity Drums | CC0 1.0 | reused as is |
| Snare | `../../drum-machine/kits/jazz-virtuosity/snare_center_6_1.mp3` | Virtuosity Drums | CC0 1.0 | reused as is |
| Bongos, level 3 (high, macho) | `../../drum-machine/kits/perc-2026/bongohi_open_3_1.mp3` | VCSL bongos, the Modal Metronome's percussion set | CC0 1.0 | reused as is |
| Bongos, other levels (low, hembra) | `../../drum-machine/kits/perc-2026/bongolo_open_3_1.mp3` | VCSL bongos | CC0 1.0 | reused as is |

Playback levels in `voice()`: RMS over the first 250 ms matched to the average of the hand clap (×0.78) and tambourine (about −17 dB): timpani high ×0.97, low ×0.7; high tom ×0.71, low tom ×1.28; snare ×1.35; high bongo ×1.1, low bongo ×1.04 (snare and bongos about 1 dB under the match, so their loudest hits stay under full scale). Each has a synthesized stand-in (`drum()`: a falling sine, plus noise for the snare) if its recording can't load.
