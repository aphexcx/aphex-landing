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

## `run`: the night

```sh
./show.sh                 # everything below in one command; ./show.sh --player 6 for another number
```

`show.sh` builds the page and the bridge from what is checked out, runs the bridge with the page and a recording, and keeps
the Mac awake. The first run on a Mac needs the internet, later ones do not. The long form:

```sh
build/install/bridge/bin/bridge run --player 5 --page .. --record ~/.aphex-live/recordings/set.jsonl
```

Then open <http://127.0.0.1:17352/live/> in Chrome. Close rekordbox on this Mac first: it holds the same network ports.

**Allow the microphone at this address, before the show.** To Chrome it is another site than aphex.cx, so it asks again. With
the decks connected the show looks right without it, and then has nothing to go on when the cable comes out.

| Option | What it does |
| --- | --- |
| `--player <1 to 15>` | the number we take on the decks' network, 5 without it. It must be one no deck uses |
| `--page <folder>` | the built site: the folder that holds `live/` and `dist/` |
| `--media <folder>` | a folder of audio files, served under `/media/`, for rehearsal |
| `--record <file>` | writes everything the page is told to a file. An older file is never written over |

The terminal says what the decks do, one line per change. The details are in `~/.aphex-live/bridge.log`.

**What it does on the decks' network.** It announces itself as one more player that never plays, and the players then
report to it. It asks them for the loaded track's names, beat grid, phrases, waveform and vocal positions. It never tells a
player to do anything: no load, sync, tempo, master or start. If the cable comes out it goes back on the network by itself,
under the same number.

## `replay`: the night again, without decks

```sh
build/install/bridge/bin/bridge replay ~/.aphex-live/recordings/set.jsonl --page ..
```

It starts from the top each time a page connects, so a reload is a rerun.

## What it serves

On `127.0.0.1:17352`, for pages loaded from this Mac and nothing else:

| Address | What it is |
| --- | --- |
| `/live/` | the page, with the rest of the built site |
| `/deck` | the socket |
| `/media/<name>` | the files of `--media` |
| `/local/pairing.json`, `/local/corrections.json` | those two files of `~/.aphex-live/`, read at each request; empty when there is none |

The socket sends one JSON object per message. A page that connects late first gets everything that still holds.

```
{"t":"hello","v":1,"player":5}
{"t":"devices","decks":[{"n":1,"name":"CDJ-3000"}],"mixer":true}
{"t":"track","deck":1,"ref":"1/USB_SLOT/42/REKORDBOX","analysis":{...}}
{"t":"pos","deck":1,"ref":"1/USB_SLOT/42/REKORDBOX","ms":183042.5,"bpm":138.02,"playing":true,"onAir":true,"master":false,"at":5123.456}
```

- `ref` names the track a deck holds, as the deck's own status does: the player whose stick or disc it is on, which of the
  two, and its number there. It is null when the deck holds none, or one without a name. The same track keeps its name over
  a lost network and a restart of the bridge, so another `ref` is a load, and nothing else is: not a null `analysis`, not
  a silence, and not which of two messages came first. A `pos` is about the track it names.
- `track` comes when the name changes, or the deck is found again after a lost network, with `analysis` null; again when
  the track's beat grid is here, which can be a moment or half a minute later; and again with each part that arrives.
- `pos`: 40 times a second while a deck plays, 5 times a second while it stands. A deck that has been silent for a second
  has no `pos`, so a pulled cable does not play on. After a load the first one can come a fifth of a second after the new
  name, and after the data too: until then nobody knows where that track is, or whether it plays.
- `at` is the bridge's own clock in seconds. `onAir` is null until a mixer reports its channels.

A recording is the same objects, one per line, with `at` in front.

## The hour with the decks

None of this has met a real player yet. It was run against two simulated CDJ-3000s and a mixer. Tick these off with the real
ones, and keep the recording: it becomes the test input from then on.

**Before.** The Mac by cable on the same switch as the players and the mixer, its Wi-Fi off. rekordbox closed on the Mac.
A stick exported from this Mac's rekordbox after phrase analysis. No player on number 5.

- [ ] `./show.sh` says `Found` for each player and the mixer, then `Joined the decks' network as player 5`.
- [ ] Chrome has the microphone at <http://127.0.0.1:17352/live/>, and the page hears it with the decks' cable out.
- [ ] No player shows a warning or drops off the network, at the start and after ten minutes.
- [ ] Load a track, do not play it. Within a few seconds the terminal names it with `(beats, phrases, waveform, vocals)`.
      Write down any part that is missing. `vocals` is the open question: nobody is known to have read them over the link.
- [ ] Its `id` in the recording is a line of `~/.aphex-live/analysis/index.tsv`, letter for letter. If not, pairings and
      corrections would miss it.
- [ ] Press play and pause: the time in `stopped at` is the time on the player, to about 50 ms.
- [ ] Play from a hot cue at a drop: the page changes on the beat, not after it.
- [ ] Hot cue, needle search, a 4-beat loop, reverse: the terminal says `jumped`, and the page is in the right chapter at once.
- [ ] Move the pitch: `bpm` in the recording follows the player's display.
- [ ] Each channel fader, the crossfader and the trim: `on air` and `off air` follow. If nothing is said, look for the
      channels-on-air setting in the mixer's menu.
- [ ] Load a track on deck 2 from the stick in deck 1.
- [ ] Load a track over the one that plays, so that it stands at its cue: the page goes to the other deck or to the microphone,
      and shows the new track's scene only when it is started. In the recording no `pos` under the new `ref` says
      `"playing":true` before that.
- [ ] Pull the Mac's cable while a deck plays: the page goes on by the microphone within two seconds. Put it back: the bridge
      joins again as player 5 and the page returns to the decks.
- [ ] Switch the mixer off and on again while a deck plays. Then a player that is not playing: its next track is named again.
- [ ] Pull a stick whose track is loaded: the terminal says the deck is empty once the player drops the track.
- [ ] Run for the whole hour. Afterwards look through `~/.aphex-live/bridge.log` for `ERROR`.

If the terminal never says `Found`: another DJ Link program is open, macOS is refusing the terminal in System Settings,
Privacy & Security, Local Network, or the Mac is not on the players' switch.

## `library`: the analysis of a rekordbox collection

```sh
build/install/bridge/bin/bridge library ~/Library/Pioneer/rekordbox/share --out ~/.aphex-live/analysis
build/install/bridge/bin/bridge library ~/Library/Pioneer/rekordbox/share --out ~/.aphex-live/analysis --match "part of a title"
```

It writes one JSON file per track and `index.tsv`, which says which file is which track, what is in it, and where its
audio file is. `--match` keeps the tracks whose title, artist or file path contains every word given.

rekordbox names the files of its cloud library by their path from the Dropbox folder on (`/Music/...`). The index has the whole
path, for a file that is there: the folder is `~/Dropbox`, or the one `--dropbox <folder>` names. A file that is found with
the other AIFF ending (`.aif`, `.aiff`) is named as it lies. A file that is not on this Mac keeps rekordbox's path.

One file is one `TrackAnalysis`, the shape the page also gets from a deck:

| Field | What it is |
| --- | --- |
| `id` | `title\|artist\|seconds`: how `pairing.json` and `corrections.json` name a track |
| `durationSec`, `bpm` | as in rekordbox's collection |
| `beats` | the beat grid: each beat's time in milliseconds and its place in the bar, 1 to 4 |
| `wave` | the three bands of the CDJ-3000's waveform (`low` about 20 to 200 Hz, `mid` to 2 kHz, `high` above 4 kHz), 150 columns a second, each a base64 string of bytes (0 to 127 in every file sampled) |
| `phrases` | rekordbox's phrases. `beat` and `endBeat` are indexes into `beats`, from 0. `kind` is rekordbox's own label: Intro 1 and 2, Up 1 to 3, Down, Chorus 1 and 2, Outro 1 and 2 (mood high); Intro, Verse 1 to 6, Bridge, Chorus, Outro (mid and low) |
| `vocal` | where rekordbox hears a voice, 0 to 4, about 21.5 steps a second |

A part rekordbox does not have is `null`. An `endBeat`, and now and then a phrase, can lie past the last beat.

rekordbox's files are only read. Its collection, `master.db`, is copied to a temporary folder first, so rekordbox may be
open. The collection is encrypted with one key that is the same in every rekordbox 6 and 7. It is not in this repo: the
[pyrekordbox](https://github.com/dylanljones/pyrekordbox) project publishes it. Put it, alone, in
`~/.aphex-live/rekordbox.key`.

What this writes is private and never goes into the repo, which is public.
