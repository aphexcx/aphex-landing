# The deck bridge

A small program for the Mac beside the stage. It gives the visualizer at `/live/` what the page cannot hear: which track
plays, its beats, its waveform and its phrases. Kotlin on JDK 17, on Deep Symmetry's
[beat-link](https://github.com/Deep-Symmetry/beat-link) 8.0.0.

It is a project of its own. The site's `npm run build` and `npm test` do not touch it, and the deploy workflow does not
build it: GitHub Pages publishes the checkout as it is, so these sources are only copied along with it.

## Build

```sh
cd bridge
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
./gradlew test installDist
build/install/bridge/bin/bridge        # says what it can do
```

## `library`: the analysis of a rekordbox collection

```sh
build/install/bridge/bin/bridge library ~/Library/Pioneer/rekordbox/share --out ~/.aphex-live/analysis
build/install/bridge/bin/bridge library ~/Library/Pioneer/rekordbox/share --out ~/.aphex-live/analysis --match "part of a title"
```

It writes one JSON file per track and `index.tsv`, which says which file is which track, what is in it, and where its
audio file is. `--match` keeps the tracks whose title, artist or file path contains every word given.

One file is one `TrackAnalysis`, the shape the page also gets from a deck:

| Field | What it is |
| --- | --- |
| `id` | `title\|artist\|seconds`: how `pairing.json` and `corrections.json` name a track |
| `durationSec`, `bpm` | as in rekordbox's collection |
| `beats` | the beat grid: each beat's time in milliseconds and its place in the bar, 1 to 4 |
| `wave` | the three bands of the CDJ-3000's waveform, 150 columns a second, each a base64 string of bytes (0 to 127 in every file sampled) |
| `phrases` | rekordbox's phrases. `beat` and `endBeat` are indexes into `beats`, from 0. `kind` is rekordbox's own label: Intro 1 and 2, Up 1 to 3, Down, Chorus 1 and 2, Outro 1 and 2 (mood high); Intro, Verse 1 to 6, Bridge, Chorus, Outro (mid and low) |
| `vocal` | where rekordbox hears a voice, 0 to 4, about 21.5 steps a second |

A part rekordbox does not have is `null`. An `endBeat`, and now and then a phrase, can lie past the last beat.

rekordbox's files are only read. Its collection, `master.db`, is copied to a temporary folder first, so rekordbox may be
open. The collection is encrypted with one key that is the same in every rekordbox 6 and 7. It is not in this repo: the
[pyrekordbox](https://github.com/dylanljones/pyrekordbox) project publishes it. Put it, alone, in
`~/.aphex-live/rekordbox.key`.

What this writes is private and never goes into the repo, which is public.
