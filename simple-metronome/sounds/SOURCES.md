# Simple Metronome sound sources
Version 2.0.0 · Date 2026-12-02

Recordings for the Jingle bells, Cat (meow) and Dog (woof) sounds, replaced in Simple Metronome 2026-12-02.3 with new recordings the owner picked by ear (version 1.0.0 of this file listed the 2026-12-02.1 recordings). Each is under CC0 1.0 (public domain dedication, https://creativecommons.org/publicdomain/zero/1.0/): no attribution required, commercial use allowed. Licence read on each sound's page on 2026-12-02.

| File | Source | Author | Licence | Source quality | What was done |
|---|---|---|---|---|---|
| `jingle-bells.mp3` | https://freesound.org/people/Joao_Janz/sounds/482618/ ("Sleigh Bells 2_6") | Joao_Janz (Freesound) | CC0 1.0 | Freesound HQ preview (ogg ~192k) | Onset-detected trim (2 ms pre-roll, 1.5 ms fade-in), 120 Hz 4th-order high-pass, raised-cosine fade-out, 350 ms, peak-normalized to −1 dBFS, MP3 160 kbps CBR mono 44.1 kHz, no denoise |
| `cat.mp3` | https://bigsoundbank.com/mewing-kitten-3-weeks-s0390.html ("Mewing kitten (3 weeks)", from 7.121 s) | Joseph Sardin (BigSoundBank) | CC0 1.0 | BigSoundBank FLAC, 48 kHz (lossless) | Onset-detected trim (2 ms pre-roll, 1.5 ms fade-in), 150 Hz 4th-order high-pass, raised-cosine fade-out, 255 ms, peak-normalized to −1 dBFS, MP3 160 kbps CBR mono 44.1 kHz, no denoise |
| `dog.mp3` | https://bigsoundbank.com/barking-dog-2-s2954.html ("Barking dog #2", from 0.073 s) | Joseph Sardin (BigSoundBank) | CC0 1.0 | BigSoundBank FLAC, 48 kHz/24-bit, Sennheiser ME66 | Onset-detected trim (2 ms pre-roll, 1.5 ms fade-in), 90 Hz 4th-order high-pass, raised-cosine fade-out, 298 ms, peak-normalized to −1 dBFS, MP3 160 kbps CBR mono 44.1 kHz, no denoise |

Playback levels in `simple-metronome/index.html` (`voice()`): jingle ×1.3, cat ×0.7, dog ×0.83, so each sits near the hand clap and tambourine (RMS matched to about −17 dB).

Older files in this folder (`cowbell.mp3`, `cowbell-soft.mp3`, `tambourine.mp3`, `clap.mp3`, `shaker.mp3`) are not covered here; the cowbell is marked VCSL (CC0) in `simple-metronome/index.html`, and the tambourine and clap are noted in `CHANGELOG.html` as the Modal Metronome's recordings.
