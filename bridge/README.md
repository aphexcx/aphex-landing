# The deck bridge

A small program for the Mac beside the stage. It gives the visualizer at `/live/` what the page cannot hear: which track
plays, its beats, its waveform and its phrases. And it sends the page's lights to the stage, as Art-Net, and to the room's LED
ceiling, as KiNET. Kotlin on JDK 17, on Deep Symmetry's [beat-link](https://github.com/Deep-Symmetry/beat-link) 8.0.0.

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
./show.sh --lights 192.168.4.1     # everything below in one command, with the lights; ./show.sh alone is without them
```

`show.sh` builds the page and the bridge from what is checked out, runs the bridge with the page and a recording, and keeps
the Mac awake. The first run on a Mac needs the internet, later ones do not. Options go on to the bridge
(`./show.sh --player 6`). The long form:

```sh
build/install/bridge/bin/bridge run --player 5 --page .. --record ~/.aphex-live/recordings/set.jsonl --lights 192.168.4.1
```

Then open <https://aphex.cx/live/> in Chrome on this Mac: the page comes from the internet, and finds the bridge here. The first
time in a Chrome open <https://aphex.cx/live/?hud> and click Allow before full screen; the site's README ("The show at the
decks") has the steps, and what the page's stats say when something is missing. **The way back, without the internet, is
<http://127.0.0.1:17352/live/>**, this bridge's own page. Close rekordbox on this Mac first: it holds the same network ports.

**After a merge, pull `main` and start the bridge again** (`show.sh` builds what is checked out). The page at aphex.cx is the
newest `main` within minutes; the bridge stays what it was when it was built. The terminal says its commit as it starts, and the page's stats say whether the two are the same.

**Allow the microphone at both addresses, before the show.** To Chrome they are two sites, so it asks for each. With
the decks connected the show looks right without it, and then has nothing to go on when the cable comes out.

| Option | What it does |
| --- | --- |
| `--player <1 to 15>` | the number we take on the decks' network, 5 without it. It must be one no deck uses |
| `--page <folder>` | the built site: the folder that holds `live/` and `dist/` |
| `--media <folder>` | a folder of audio files, served under `/media/`, for rehearsal |
| `--record <file>` | writes everything the page is told to a file. An older file is never written over |
| `--lights <address>[:<universe>]` | the Art-Net node of the lights, by its address in numbers; universe 0 when none is given. Without it nothing below under "The lights" and "The ceiling" is there, and nothing is sent |

The terminal says what the decks do and how the lights are, one line per change. The details are in `~/.aphex-live/bridge.log`.

**What it does on the decks' network.** It announces itself as one more player that never plays, and the players then
report to it. It asks them for the loaded track's names, key, cues, beat grid, phrases, waveform and vocal positions. It never tells a
player to do anything: no load, sync, tempo, master or start. If the cable comes out it goes back on the network by itself,
under the same number.

### The network on the night

The Mac is on two networks at once, three with the ceiling, and none of them has the internet. The page at aphex.cx needs one
more that has it (a phone by USB, the house's by cable) whenever it is opened or reloaded:

- **by cable on the decks' switch**, for the tracks;
- **by Wi-Fi on the node's own network** (the PKnight Easynode makes one; the node is `192.168.4.1` there), for the lights;
- **by a second cable on the ceiling's switch**, for the ceiling ("The ceiling", below).

macOS can leave a Wi-Fi without internet for another it knows: switch off Auto-Join for every other network in reach.

**`Found` is not heard.** A player calls out to everybody on its network, and `Found` means no more than that. What it plays it
tells only the devices that it sees itself. When decks are found and none has said a word for 5 seconds, the terminal says
so, with what to try, and the bridge's bar in the page's stats (Shift+H) turns red and says the same. When it is over, the
terminal says `The decks are heard again`.

`DECKS FOUND BUT NOT HEARD: decks 1, 2, 3 and 4 are on en10 (USB 10/100/1000 LAN), and none says what it plays. ...`

1. **Take the decks' network adapter out of the Mac, count to ten, and put it back in.** Not only the cable: the adapter. The
   bridge joins again by itself.
2. **Pull the ceiling's cable, if it is in the decks' switch.** The show can do without the ceiling, not without the decks.
3. **Another cable, and another port on that switch.**

Seen with four real CDJ-3000s and a mixer on 2026-12-30, for over an hour. All of them fell silent at the same moment, and went on
calling. They did not count this Mac among the devices they see, and the ceiling's boxes on the same adapter did not answer
either: what the Mac sent by that adapter seems to have reached nobody. The cable's link went down and came back four times, and
that did not help; the adapter itself was not pulled. It began 48 seconds after the ceiling's packets did, 960 a second by the same
adapter, and it went on long after nothing got out to the boxes any more. NOT KNOWN: whether it was the adapter, the cable, the
switch or the ceiling's traffic. NOT VERIFIED: that 1, 2 or 3 ends it. Best is an adapter and a switch for the decks alone, and no
cable between that switch and the ceiling's (NOT TRIED).

One deck that is silent while another is heard gets no such line: the page's stats have `NOT HEARD` on that deck. Decks that are
switched off do not get it either.

**A phone on USB, or the Wi-Fi, does not silence the decks.** Decks on a plain switch give themselves addresses that begin with
`169.254`, and macOS sends what goes to an address of that kind it has not met yet by one network only, often the one with the
internet. But the bridge's calls and the decks' answers go by a socket that is tied to the decks' adapter, and macOS sends from the
adapter it is tied to, wherever its route points (measured on a Mac with two networks). On 2026-12-30 the decks were heard, and their
tracks named, with the phone plugged in. Only the connections for the tracks' names and waveforms go by the route. So if decks are
**heard and never name a track**, look at it:

- `route -n get <that player's address>` names an `interface`: it must be the decks' adapter. Take the address of a real player (the
  log, `~/.aphex-live/bridge.log`, has them): for another one the answer can be another.
- Set Service Order in System Settings does not move it: macOS ranks a service without a router last, wherever it stands in the
  list (read in Apple's source, not tried). This does, until a cable or a network changes (NOT TRIED), with the decks' adapter for
  `en10`: `sudo route -n delete -net 169.254.0.0/16; sudo route -n add -net 169.254.0.0/16 -interface en10`

### When the decks' adapter is knocked out

Seen on 2026-12-31: a hub that falls off the Mac's USB when it is touched, for 1 to 60 seconds at a time, and the decks' network
with it. The players play on, so the bridge does too. When nothing at all is heard any more, of no player and no mixer, it goes on
telling the page what each deck last said (its track, tempo, on air or not), run on at that tempo, for 90 seconds at most
(`Hold.kt`). The page knows nothing of the gap: the story, the beat and the drops go on. As soon as a deck is heard again its own
word counts. The terminal and the page's stats say `THE DECKS' NETWORK IS GONE`.

- **What he does on a player in the gap the show cannot know:** a stop, a cue or a mix comes to it with the return. Until then it
  follows the old track, and may strike a drop that was not played.
- One deck that falls silent while another, or the mixer, is heard is gone at once, as it is without a gap. All decks switched off
  together with the mixer look like a gap: the show plays on for 90 seconds.
- The ceiling is on the same hub: it has nothing until the hub is back. The stage lights, by Wi-Fi, go on.

### The lights

The page works out what every DMX channel should be and sends it to the bridge; the bridge sends it to the node, all 512
channels, 40 times a second, from the first frame on until the bridge is stopped, however slowly the page sends. It knows
channels and no lights.

When the page has said nothing for 2 seconds (closed, crashed, being reloaded) the bridge fades over 2 seconds to the rest
look the page has given it, and holds that; dark, if it gave none. The page's next frame is taken at once.

The terminal says:

| Line | What it means |
| --- | --- |
| `Lights: on one network with the node 192.168.4.1, universe 0` | the way is open. A node sends no receipt for what it gets, so whether anything lights up is for the eye |
| `Lights: this Mac is on no network with the node 192.168.4.1. Put its Wi-Fi on the node's own network` | nothing arrives. Once the Wi-Fi is on it the line above comes; nothing needs a restart |
| `Lights: nothing gets out to the node 192.168.4.1 (...)` | macOS refuses the packets, and why. `No route to host` with the Wi-Fi in place: System Settings, Privacy & Security, Local Network, and allow the terminal |
| `Lights: the page sends them` | the page has the lights |
| `Lights: no word from the page for 2 seconds, going to the rest look` | it is gone, and the fade begins |

**One sender only.** A second `/live/` page on this bridge, or a second program that sends to the node (another bridge, a hand
tool), makes every light flicker between the two. Close the other one.

### The ceiling

The room's ceiling hangs on three Philips Color Kinetics boxes that take KiNET. It rides in the same 512 channels: from 317 on
they are the colours of up to 65 zones, and every light of the ceiling shows the colour of one zone. So the page needs nothing
new. Each frame goes to the boxes right after it went to the node, 40 times a second, one packet for each output, always with
all 512 channels of that output. When the page is silent the ceiling goes to the same rest look at the same pace.

**The switch is the file `~/.aphex-live/ceiling.json`**, which the ceiling's tools write. There is no option for it: with the
file and `--lights` the ceiling is on. The bridge looks at it every second, so a new one needs no restart. An output the new
one does not have goes dark, and so does the whole ceiling when the file is taken away. Of what is in it the bridge needs:

| Field | What it is |
| --- | --- |
| `v` | 1 |
| `bind` | this Mac's own address on the ceiling's cable |
| `boxes` | the name of each box and its address, which begins with `10.` (or `127.`, for a trial on this Mac) |
| `zones` | `id`, and `address`: the channel of the zone's red, 317 to 509, with green and blue behind it. No two overlap |
| `runs` | for each output with lights its `box`, its `output` (1 to 8), and in `zone` one entry for each light, the one nearest the box first: the `id` of its zone, or null for a light that stays dark |

**On the night, look at the adapter on the ceiling's cable** (System Settings, Network): its address is set by hand, it is
letter for letter the one under `bind`, the mask is `255.0.0.0` and the router is empty. The packets leave by the adapter that
has this address and by no other. If the cable comes out, only the ceiling stops, and it goes on by itself.

**One sender only, here too.** The ceiling's hand tool (`ceiling.py`) can go on sending in the background after a test: stop it
before the show, or the whole ceiling flickers between the two. And stop the bridge before the hand tool films a map.

**A trial lights the real ceiling** when its cable is in, also with `--lights 127.0.0.1` and also a `replay`: the bridge goes by
the file. For a trial give it a home of its own: `JAVA_OPTS=-Duser.home=<an empty folder>` in front of `bridge`.

The terminal says:

| Line | What it means |
| --- | --- |
| `Ceiling: there is no .../ceiling.json, so nothing goes to the ceiling` | the ceiling is off |
| `Ceiling: ceiling.json is read: 24 runs on the boxes 41, 42, 43, 1184 lights in 24 zones` | the file is in use; it comes again with each new one |
| `Ceiling: ceiling.json is refused, and the last good one stays in use: zone c07: its address 512 is not from 317 to 509` | nothing of that file is used, and why. If there was no good one yet: `and nothing goes to the ceiling until it is right` |
| `Ceiling: its cable is there, with this Mac's address ...` | the way is open. The boxes send no receipt either |
| `Ceiling: this Mac has no address ..., so nothing goes to the ceiling. ...` | the cable or the adapter is out, or its address is another one. It is tried again every second |
| `Ceiling: nothing gets out to box 42 (Host is down)` | that box does not answer on the network: its power, its cable. The others go on. All the boxes in one line: it is this Mac's own cable or adapter. When all is well again the line `its cable is there` comes ten seconds after the last failure, later than the light |

## `replay`: the night again, without decks

```sh
build/install/bridge/bin/bridge replay ~/.aphex-live/recordings/set.jsonl --page ..
```

It starts from the top each time a page connects, so a reload is a rerun. `--lights` works here too, and then so does the ceiling.

## What it serves

On `127.0.0.1:17352`, for pages loaded from this Mac, and for the page at `https://aphex.cx`, letter for letter. That one gets the
two sockets and the files under `/local/`, not the built site and not `/media/`. Every other site is refused (403), whatever its
name looks like. And Chrome itself lets aphex.cx through only once that was allowed on this Mac.

| Address | What it is |
| --- | --- |
| `/live/` | the page, with the rest of the built site |
| `/deck` | the decks' socket |
| `/lights` | the lights' socket |
| `/media/<name>` | the files of `--media` |
| `/local/pairing.json`, `/local/corrections.json` | those two files of `~/.aphex-live/`, read at each request; empty when there is none |
| `/local/rig.json` | which light stands where: `~/.aphex-live/rig.json`, read at each request, 204 while there is none. `PUT` writes it whole and keeps the one before as `rig.json.bak`; what is not a JSON object is refused (400) and nothing is written |
| `/local/ceiling.json` | the ceiling file that is in use, as it was written; 204 while there is none |
| `/local/dmx.json` | what the lights are sent now, `{"1":255,"12":128}`: the channels that are not 0 |

`/lights` and the last three are there with `--lights` only.

The decks' socket sends one JSON object per message, and a page skips one it does not know. A page that connects late first gets everything that still holds.

```
{"t":"build","build":"<commit, 40 characters> <its time, in seconds>"}
{"t":"hello","v":1,"player":5}
{"t":"devices","decks":[{"n":1,"name":"CDJ-3000"}],"mixer":true}
{"t":"unheard","say":"DECKS FOUND BUT NOT HEARD: ..."}
{"t":"track","deck":1,"ref":"1/USB_SLOT/42/REKORDBOX","analysis":{...}}
{"t":"pos","deck":1,"ref":"1/USB_SLOT/42/REKORDBOX","ms":183042.5,"bpm":138.02,"playing":true,"onAir":true,"master":false,"at":5123.456}
```

- `build` is what this bridge was built from. It comes first, once for each page. It is not in a recording, and a bridge built
  without git does not say it.
- `unheard` comes when decks are found and none says what it plays ("The network on the night"): `say` is the line for the person at
  the Mac, as the terminal has it. With `say` null that is over: a deck is heard, or none is there any more.
- `ref` names the track a deck holds, as the deck's own status does: the player whose stick or disc it is on, which of the
  two, and its number there. It is null when the deck holds none, or one without a name. The same track keeps its name over
  a lost network and a restart of the bridge, so another `ref` is a load, and nothing else is: not a null `analysis`, not
  a silence, and not which of two messages came first. A `pos` is about the track it names.
- `track` comes when the name changes, or the deck is found again after a lost network, with `analysis` null; again when
  the track's beat grid is here, which can be a moment or half a minute later; and again with each part that arrives.
- `pos`: 40 times a second while a deck plays, 5 times a second while it stands. A deck that has been silent for a second
  has no `pos`, unless all of them and the mixer fell silent at once ("When the decks' adapter is knocked out"). After a load the first one can come a fifth of a second after the new
  name, and after the data too: until then nobody knows where that track is, or whether it plays.
  A deck that sends its precise position (a CDJ-3000, every 30 ms) is followed by that alone, and an older player by its beats
  and its status, which was never tried with a real one.
- `at` is the bridge's own clock in seconds. `onAir` is null until a mixer reports its channels.

A recording is the same objects, one per line, with `at` in front. It also notes when a page comes to the lights' socket and
when it leaves (`{"at":5123.456,"t":"lights","connected":true}`), but not what it sends there.

To the lights' socket the page sends a binary message of exactly 512 bytes for each frame, channel 1 first, and one text
message, when it connects and when its rig changes: the rest look.

```
{"t":"rest","dmx":"<512 bytes as base64>"}
```

Anything else is ignored, and the first such message of a page is in `~/.aphex-live/bridge.log`. The socket says nothing back.

## The hour with the decks

None of this has met a real player yet. It was run against two simulated CDJ-3000s and a mixer. Tick these off with the real
ones, and keep the recording: it becomes the test input from then on.

**Before.** The Mac by cable on the same switch as the players and the mixer, and its Wi-Fi on the lights' node's own network
("The network on the night"). rekordbox closed on the Mac. A stick exported from this Mac's rekordbox after phrase analysis.
No player on number 5.

- [ ] `./show.sh` says `Found` for each player and the mixer, then `Joined the decks' network as player 5`.
- [ ] The same with the Wi-Fi on the node, started with `--lights`: it joins the decks' network, names a loaded track, and says
      `Lights: on one network with the node`. If it says `DECKS FOUND BUT NOT HEARD`, or no track is named: "The network on the
      night".
- [ ] Reload the page while it lights the stage: the lights hold for two seconds, go to the rest look, and are the page's again
      as soon as it sends.
- [ ] With the ceiling's cable in and `ceiling.json` there: `Ceiling: its cable is there`, and the ceiling follows the page. Pull
      that cable for ten seconds: the stage lights and the decks do not notice, and the ceiling goes on when it is back.
- [ ] <https://aphex.cx/live/> connects as it opens, and the bar in its stats (Shift+H) is green: `the same version`.
- [ ] Chrome has the microphone there and at <http://127.0.0.1:17352/live/>, and the page hears it with the decks' cable out.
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
- [ ] Pull the Mac's cable for 20 seconds while a deck plays a build: the drop strikes on its beat all the same, and the stats' bar is
      red, `THE DECKS' NETWORK IS GONE`. Pulled for longer than 90 seconds the page goes on by the microphone. Put it back: the bridge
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
