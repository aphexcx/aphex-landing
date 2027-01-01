# aphex-landing

The Aphex site. Four pages:

- `/` is the landing page: a single `index.html` plus a Three.js particle scene in `src/particles.ts`. Add `?show` or `#show` to the URL for kiosk mode (logo and Instagram QR) at live shows.
- `/live/` is the live visualizer for the screen behind the decks: `live/index.html` plus `src/visualizer/`. The microphone starts by itself as the page opens; click once for fullscreen (in a browser that holds sound back until a click, that click also starts the listening). From then on it runs by itself: it follows the kick, the tempo, breakdowns and drops from the microphone and moves through a set of logo scenes. On the Mac at the decks it finds the deck bridge and has the tracks and the room's lights too ("The show at the decks").
- `/press/` is the press kit: the logos to download, white and black on a transparent background (SVG and PNG, made from `aphex-logo.svg`, in `press/`), white on black (`aphex-logo-black.png`), and all of them as one zip. `/logos/` opens it (`logos/index.html` sends the browser on).
- `/live/rig/` is the rig room: a 3D picture of a round room in which the show's lights are dragged to where they stand (`live/rig/index.html` plus `src/rig/`; see "The rig room").

### The story, and when the show changes

One show tells one track's story, in chapters that follow the music. A breakdown and a drop change the chapter, never the show.

| Chapter | What the music does | From the microphone |
| --- | --- | --- |
| intro | the show comes in | its first 4 bars |
| groove | the kick is in | until a breakdown |
| breakdown | the kick and the bass are gone: gentle, floating | until a build or a drop; when it was only a dip (under 8 bars) the chapter before it goes on once the kick has been back two bars |
| build | it builds up to the drop; from the decks also the end of a groove that rises for 16 or 32 beats and then falls into a breakdown | while one is heard |
| drop | the drop's first 4 bars | from the kick that comes back after a build or 8 bars of breakdown, or when the detector calls it. When that kick proves a lone hit, the breakdown goes on where it was |
| peak | the groove after a drop: the show at its fullest | 32 bars |
| outro | the track winds down | 4 bars, from a phrase line |

From the decks (see below) the chapters are the track's own: a map of them is worked out from its beat grid, its waveform and its phrases before it plays, and the page follows the deck's position in it, so it knows a drop is coming, and a cue or a loop lands in the right chapter at once (but not out of a chapter's first bar, below). A track is one show: the one `pairing.json` names for it, else the one shown longest ago (one not shown yet since the page was opened, first).

**A show can be bound to its track** (`bound` in its scene; so far Rain Window is). It comes with the track that `pairing.json` names it for, always, and with the operator's keys or `?scene=`; the page never picks it by itself for another track, nor as the first picture, nor by ear. So without the decks, which alone know the track, it comes only by a key. To bind another show, give its scene the word.

Many a track fakes its drop: over the last 4 or 8 bars of a groove a riser climbs, and then it falls into the breakdown. The map calls that stretch a build, and the breakdown begins where the riser falls away, also when the kick has gone before. Through such a build the page keeps the groove's kick and level, and both go on the breakdown's first beat; no drop strikes, nothing goes dark before it, and the stats say how far the breakdown is. A show asks `falls(story)`; how far the next breakdown is stands in `Story.toBreak`.

From the microphone a show hands over to the next one on the phrase line its outro ends on. A show still in its groove 300 seconds after it came in goes to its outro too; a breakdown heard in an outro takes the story on instead. The next show is the one shown longest ago, never one that is bound to its track; a show that throws or does not compile is passed over. The keys win at any moment.

Every show gets the story each frame as `Frame.story` and in the shaders as `uChapter`, `uChapterP`, `uBuild`, `uToDrop`, `uDrops` and `uVocal` (the clock: `src/visualizer/story.ts`; the contract: `src/visualizer/scene.ts`). A show with a story of its own declares `story` and says what plays on its drop: one of the shared drop effects (`flash-cut`, `white-out`, `zoom-punch`, `shockwave`, `glitch-burst`), the page's pick of them, or its own bang. A show without one gets the plain story (`src/visualizer/plain.ts`): it floats in the breakdown, the pace and the picture close in through the build, a drop effect plays over it with new colours, and the peak pumps harder than the groove. The first show's story begins with the first picture, not while the page is still getting its scenes ready.

### The accent on the line

In trance the music changes every 32 beats, and whichever show is on the screen answers it (`src/visualizer/accent.ts`): the page draws the accent over the finished picture, so no show has to know of it, and the room's lights strike with it.

| Chapter | On the screen | In the room |
| --- | --- | --- |
| groove, peak, outro, an intro with its kick, and a line on the first beat of a breakdown | a crash: light bursts out of the middle in the show's colours, lights the picture up, jolts and bends it, throws sparks, and dies away in four beats. Three figures in turn: a ring, shafts of light, two curtains. The strongest in a peak | every lamp at once in the brightest colour, down over three beats; over the crowd the same figure rolls on |
| the rest of a breakdown, an intro without a kick | a slow wide wave of light, eight beats long, no jolt | a slow wave from the booth over the crowd, the heads swell with it; nothing sharp |
| build | light rises through the picture from the floor | a run from the outermost bars in to the booth, and from the walls to the middle of the ceiling |
| drop, and a line on the first beat of a breakdown that a build falls into | nothing: the drop, or that none comes, is the accent | nothing: the hit is there already, or the light falls |

From the decks the lines are the track's own (`src/visualizer/story/lines.ts`), worked out as it is loaded, and counted as a DJ counts them: from the moment the last drop hits, or from where a groove begins, exactly every 32 beats. A peak, a breakdown, a build and an outro begin no count of their own; the next drop begins it anew, so a breakdown with eight beats more than one thinks leaves nothing wrong behind. What comes before a track's first groove or drop is counted back from it. From the microphone the lines are every 32 beats of the page's own count, which begins anew at a drop that the detector calls: they come evenly, and stand on the track's own where that drop was the track's. A microphone that gives silence strikes none. A line is struck once: a loop held over one strikes once a bar at the most. It is no change of show, and `Frame.audio.onPhrase` stays what it was, every 16 beats of the chapter (in a track's first chapter counted back from its first groove or drop, as the lines are: a file often begins in the middle of a bar; from the microphone, of the page's own count). The lights' hold key keeps the look without the accent.

### A change of show

A change of show is one of two moments, which set how long it is. The hand-over between the two pictures is one a show asks for, or one of the shared set (`src/visualizer/transitions.ts`), never the same twice in a row; or the shows play their own exit and entrance (`Frame.exit`, `Frame.arrive` and `moves` in `src/visualizer/scene.ts`).

| Moment | When | Length | The shared set |
| --- | --- | --- | --- |
| phrase | from one track's show to the next one's | 8 to 32 beats, bar line to bar line; each show plays the longer of its own `phrase` and `break` moves | `push`, `logo-iris`, `radial-wipe`, `zoom-through`, `glitch-slices`, `rgb-split` |
| manual | a key or a lock | 1 beat | as phrase |

### The show at the decks

The show is **https://aphex.cx/live/**, in Chrome on the Mac where the deck bridge runs (`bridge/`). The page comes from the internet, always as the newest `main` has it; the decks and the lights come from the bridge on that Mac, at `127.0.0.1:17352` (`src/bridge.ts`). The bridge cannot be part of the page: no page may join the decks' network or send to the lights.

**The first time in a Chrome**, before full screen:

1. Open `https://aphex.cx/live/?hud`, with the bridge running. The stats are on, and Chrome asks: "aphex.cx wants to access other apps and services on this device". Click Allow. The decks appear in the stats.
2. Allow the microphone, if Chrome asks for it.
3. Click the page: the show starts, in full screen. Chrome asks for MIDI (the mixer's knobs, "The decks"): allow it.

Chrome keeps the answers for aphex.cx, and what was allowed for `http://127.0.0.1:17352` does not count there. **From then on** open `https://aphex.cx/live/` and click: it connects by itself. Nobody else who opens the page is asked: the question comes only when the stats are opened and Chrome has no answer yet. `Shift`+`H` on the plain address asks too, but every key goes into full screen, and what Chrome makes of its question there was not tried; and the click that asks for MIDI is over by then, so reload after Allow. While the question is open, the show runs by the microphone.

**The stats (`Shift`+`H`) have a bar for the bridge, right under the decks.** Once it is connected it also names the address of the page that is open, which nothing else shows in full screen:

| The bar begins | What it means |
| --- | --- |
| green: `BRIDGE CONNECTED: it and the page at aphex.cx are the same version` | all is well (`of an unknown build`, amber: that one was built without git). The bridge's own page, freshly loaded, is green also when `main` is newer |
| amber: `BRIDGE CONNECTED, BUT OLDER` | something was merged since the bridge was built, be it only a text; both builds are named. The show goes on: what an old bridge does not tell yet, the page does without. Start it again from the newest `main` when there is time |
| amber: `BRIDGE CONNECTED, BUT NEWER` | reload the page. A browser may keep what it has of aphex.cx for ten minutes, so for that long a reload can bring the old one |
| red: `THE DECKS' NETWORK IS GONE` | nothing is heard of any deck or the mixer: look at the hub and the decks' cable. The show plays on with what the decks last said for up to 90 seconds, then by the microphone |
| red: `DECKS FOUND BUT NOT HEARD` | the bridge is connected and the decks are on the network, but for 5 seconds none has said what it plays, so the show runs by the microphone. The bar says what to try, in order: take the decks' network adapter out of the Mac for ten seconds; pull the ceiling's cable, if it is in the decks' switch; another cable and another port on that switch (`bridge/README.md`, "The network on the night"). It goes by itself when a deck is heard |
| red: `NO BRIDGE ON THIS MAC, or one too old for this page` | it is not running, or it is from before it let aphex.cx in. The page looks for it every second |
| amber: `NO DECKS YET: Chrome is asking` | click Allow; if no question is to be seen, open `https://aphex.cx/live/?hud` |
| red: `NO DECKS: Chrome blocks the bridge` | it was answered with Block. The icon left of the address, Site settings, "Apps on device": Allow. The open page then connects by itself |
| red: `NO DECKS: only Chrome can reach the bridge` | this browser has no such permission: open the page in Chrome |

A build is the commit it was made from, as git had it at the time (`npm run build`, `bridge/build.gradle.kts`); changes that were not committed do not show.

**The way back is the bridge's own page, `http://127.0.0.1:17352/live/`**: the same show from the same Mac, of the bridge's own commit. It needs no internet and no such permission. Take it when the internet is gone: the page at aphex.cx plays on once it is open, but cannot be opened or reloaded without it, and that goes for the reload it makes itself when the picture has been away for long. Take it too when the internet is slow: **after every merge the browser fetches all of the scenes' files anew, up to 115 MB, and what is not in after a minute is left out** (the opening page names those scenes). So open aphex.cx once after the last merge, wait until its scenes are ready, and merge nothing more before the show. Close the other page first: of two pages in sight, both send to the lights.

### The decks

Where the page has a deck bridge ("The show at the decks"), it asks it for the decks, and as long as one leads, the story, the beat, the kick, the tempo, the breakdowns and the drops are its track's (`src/visualizer/story/decks.ts`). So the kick goes on when the bass is turned down on the mixer. Where no microphone hears the room, the levels come from the track's waveform too. A page at any address but aphex.cx and this Mac's own never looks for decks.

| | Which deck leads |
| --- | --- |
| a mixer is on the network | the deck whose story is on the screen, until that story is told. While a second deck is on the air too, the DJ is mixing: the old show stays. The second takes the lead once the leading deck is off the air or stopped, at its own next four-bar line; and on its own drop at once, whatever the leading track does. So a build or a drop is never cut but by another drop. Pulled out again, the old show comes back |
| and the page knows its LOW knobs | the same, and the bass swap moves the lead too: once the second deck's LOW is up (from about eleven o'clock on) and the leading deck's is cut (below about half past nine), the second takes the lead at its next bar line, in any chapter, with both on the air; in the last four bars before its own drop it waits for the drop. When the first deck's LOW is up again within four bars, the old show is back at once; swapped back later, at its own next bar line. A deck that is not on the air, or for under a second, never takes it |
| no mixer | the deck that plays. The next one takes over when it stops, or, while the leading track is in its outro, once the next has played 128 beats |

A show that comes in late in its track's intro, or in its groove, has its intro all the same: as long as the track's own lasts, 16 beats at the least, or what is left to the groove's end if that is less. In any other chapter it comes in there.

The LOW knobs come by MIDI over the mixer's USB cable (`src/visualizer/story/knobs.ts`): plug it into this Mac and light the mixer's MIDI button (`ON/OFF` under MIDI). A DJM-900NXS2 and a DJM-A9 are known; mixer channel n is deck n, as on the decks' network, so decks on channels 2 and 3 are players 2 and 3. The mixer sends a knob only when it is turned, so turn each LOW once after the page is open. Chrome asks for MIDI once, with the click that starts the show (on aphex.cx only if the page may reach the bridge by then), and not again once it was allowed; the page only listens. The stats say what a hand-over goes by: `lead: bass` once the LOW knobs of two channels are known, else `lead: faders` (no cable, not allowed, MIDI off from the start, no knob turned yet), and then the rest of the table holds as it is. When MIDI is switched off on the mixer in the middle of a set, the page cannot tell: the knobs stand for it where they last were.

There is at most one hand-over in four bars (one called off in its first four bars is taken back at once), a cut on a fader (under two seconds) is none, and the same track on a second deck, or the same track again after a stop, keeps its show. Nothing off the air drives the screen: when the leading deck is off the air, stopped, or loads another track and no other deck is on, and when the bridge or the decks fall silent, the microphone goes on with the story within two seconds (when the decks' whole network is gone at once, the bridge runs the decks on for up to 90 seconds first: `bridge/README.md`, "When the decks' adapter is knocked out"); when they are back, the same track goes on with the same show. A track whose data is not there yet, or cannot be used (the console says so), plays by the microphone. A scene picked with a key stays until the next hand-over.

A show can tease itself over another one (`src/visualizer/hints.ts`): a few small things it is known by, drawn over the picture of the show on the screen, which keeps its story and its word. While the next track is on the air and does not lead yet, its show's hint grows over 32 beats and holds; as the show comes in, it goes. After the change the hint of the show that has left lingers, less and less over 32 beats (after a mix on a drop some of it stays until the old deck is not heard any more). There is one hint at a time, the coming one first. There is none without a mixer on the network, neither before the change nor after it (nobody else can tell a track that is mixed in from one in the headphones), none from the microphone alone, and none for a track that `pairing.json` names no show for. A hint moves to the beat of its own track, not to that of the one that leads. A show says what its hint is with `hint` (`Hint` in `src/visualizer/scene.ts`); one without a hint gives none, and one whose hint would not run plays without it (the opening page says so).

The beat is the deck's own. A drop strikes on it, in the frame of its first beat, when the deck has played up to it for more than a bar (4.5 beats) since it last jumped or was started. Otherwise the drop, and every other chapter always, counts once the deck has played 70 ms into it: after a cue onto the drop or close before it, and at every turn of a loop that ends on it. So a loop held before the drop, or a press of CUE, sets off no drop (in a roll of half a beat a late packet now and then does). What nobody can know before the beat: that he stops the deck on it, or closes a loop on it by hand; nor any loop's first end from a player that does not tell of its loops (older than a CDJ-3000). That strikes, once: the show plays the drop's first bar, goes back to the build, and the drop comes when the deck plays into it. When the track that comes in drops on the same beat as the leading one (within 40 ms), there is one drop on the screen, the new one's: it takes the lead on it.

The first bar of a chapter is told to its end when the leading deck goes back out of it; then the story is with the deck again. So a loop of less than a bar held over a drop flashes and bursts about once a bar, not at every turn; and a cue back that comes to the same drop again before that bar is over does not strike it again. Another drop he cues to does, also out of the middle of this one. Whatever he does with cues and faders, the leading track's drop does not strike within 0.9 seconds of the last one: a drop he comes to sooner plays without its flash, it never flashes late.

Two files beside the bridge say what a person knows better (`~/.aphex-live/`): `pairing.json`, `{ "<track id>": "<scene name>" }`, and `corrections.json`, a list of `{ "id": "<track id>", "starts": [{ "chapter": "drop", "bar": 65 }] }`. The starts are all of the track's chapters; a build in them leads to a drop, or falls into a breakdown less than 16 bars later. The page reads them as it opens. What it cannot use it leaves out, and says so on the setup screen and in the stats overlay.

### The rig room

`/live/rig/` is where one says which lights stand where. It shows the room, the DJ booth, the crowd's place and every light, true to size, with its DMX address over it. Drag a light over the floor, lift it with the green arrow, turn it with the rings (`T`; `M` goes back to moving), or type its numbers beside the picture, where whatever is picked, in the picture or in the list, has them: a light, the booth, the crowd, and the room itself when nothing is. `Cmd`+`Z` undoes and `Shift`+`Cmd`+`Z` does it again, `Cmd`+`S` saves, `Delete` removes the light that is picked, `Escape` lets go of it, and the arrow keys go through the list. In a number's field the undo keys, `Delete` and `Escape` are the field's own. `Escape` in the middle of a drag puts everything back as it was. When the room's size leaves a light outside, the page says so and moves it only when asked. The camera and the handles are three.js's own, and the icons are Lucide's (ISC; the ones in use are in the page itself).

Where it saves depends on where it is open. A server on the same Mac that serves the page and answers `GET` and `PUT` on `/local/rig.json` (204 while there is no rig yet) keeps the file, `~/.aphex-live/rig.json`; so does the deck bridge for `https://aphex.cx/live/rig/`, once Chrome lets aphex.cx reach it ("The show at the decks"; the rig room itself never asks for that); anywhere else the rig stays in the browser, and Export and Import carry the same JSON. A rig that cannot be read is refused with the reason, and never overwritten without a copy. When the file is changed by another hand while the page is open (a second tab, a program), the page takes that in within two seconds; what was changed here and is not saved yet stays, down to a single number of a light.

With such a server that also has `/local/dmx.json` (`{ "<channel>": <0 to 255> }`, what the DMX line carries now), the room shows every light as it is lit, at the lamps' own rate: they get forty frames a second, and the page reads the line twice in the time of each, so that it misses none; nothing is smoothed. And "Light the real one" (`I`) turns the picked one dark for a moment and then white for three seconds (its dimmer and its white LEDs, or red, green, blue and amber where it has none) and then puts back what stood there. It needs the light's colours in its profile, and sends nothing to a channel nobody knows. A server that takes no `PUT` on `/local/dmx.json` (405: the deck bridge, whose show runs the lights) only shows them: the page asks once, with an empty `PUT`, and does not offer the button there.

A room with an LED ceiling shows it too. When the server has a ceiling file on `/local/ceiling.json` (`~/.aphex-live/ceiling.json`, written by the ceiling's own tools; the page only reads it, and again within two seconds of a change), every light of it that has a place hangs there, in the colour its zone has on the DMX line now; unlit, it is a grey dot. Seen from above, a lit one is a wide mark with a glow, and a weak one is shown brighter than it is, so that its colour can be told. In the floor plan it is drawn right over what it hangs over. A light with `seen` 0 has a provisional place, a guess: it is drawn like any other, and the line under the list of lights says so. Zones none of whose lights has a place yet are a strip of swatches under that line. A light of the ceiling cannot be pressed and never covers a stage light, and the button `Ceiling` hides them all. Without the file the room is as it is without a ceiling, and that line says so; a file that is refused is named there with the reason. `src/rig/ceiling.ts` is the file's reader: `zones` (`id`, the DMX `address` of its red with green and blue after it, 317 to 509, and the place `x`, `y`, `z` of its middle, in the rig's metres), `runs` (for each output of a box, the zone of each of its lights, the one nearest the box first; `null` stays dark), `lights` (the ones with a place: `box`, `output`, `light` from 1, `x`, `y`, `z`, and `seen`, in how many clips it was read) and `unseen` (the ones looked for and not found). The addresses of the boxes, which are in the file as well, are never taken into the page.

The rig file:

```json
{
  "v": 1,
  "room": { "shape": "round", "radius": 6, "height": 4 },
  "booth": { "x": 0, "z": -4, "width": 2, "depth": 1, "height": 1.1, "yaw": 0 },
  "audience": { "x": 0, "z": 1.5 },
  "fixtures": [
    { "id": "bar1", "kind": "bar", "address": 1, "profile": "bar-rgbw", "x": -3, "y": 0, "z": -4, "yaw": 0, "pitch": 90, "roll": 0 },
    { "id": "head1", "kind": "head", "address": 101, "profile": "head-wash", "x": -3.5, "y": 1, "z": -3.5, "yaw": 0, "pitch": 0, "roll": 0 },
    { "id": "bigbar1", "kind": "bigbar", "address": 301, "profile": "bigbar", "x": 0, "y": 2.5, "z": -4, "yaw": 0, "pitch": 0, "roll": 0, "length": 1 }
  ],
  "sticks": [
    { "id": "stick1", "kind": "stick", "address": 171, "profile": "stick-48", "x": -1.5, "y": 0, "z": -3, "yaw": 0, "pitch": 0, "roll": 0 }
  ],
  "profiles": {
    "bar-rgbw": { "channels": ["red", "green", "blue", "white"] },
    "head-wash": { "channels": ["pan", "tilt", "dimmer", "red", "green", "blue", "white", "unknown", "unknown"] },
    "bigbar": { "channels": ["red", "green", "blue", "amber", "red", "green", "blue", "amber", "red", "green", "blue", "amber", "strobe", "unknown", "unknown", "dimmer"] },
    "stick-48": { "channels": ["red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue", "red", "green", "blue"] }
  }
}
```

- Metres and degrees; `y` is up; the room's centre is 0, 0. A light's `x`, `y`, `z` is the spot it stands on (`y` 0 is the floor).
- What is turned by nothing faces `+z`, and a positive `yaw` turns it towards `+x`. `pitch` tips it up: a bar at 90 shines at the ceiling; a head at 0 stands upright on its base. `roll` turns it about its own way out. They apply in the order roll, pitch, yaw.
- `audience` is where the crowd looks from, towards the booth: left and right are as seen from there.
- `kind` is `bar`, `head`, `bigbar` or `stick`; only a big bar has a `length`. `id` is unique and does not change when a light is moved.
- A stick is a lamp 1.55 m tall that stands upright on its foot and shines all round, in sections one over the other. The sticks have a list of their own in the file, `sticks`, which a rig without any does not have: a page from before there were sticks reads past it and plays every other light, where it would refuse the whole file for a kind it does not know. The page itself treats them as lights like the others.
- Sticks may share an address (and then have the same profile): they show the same, as one lamp that stands in several places. `Stick` puts the first two on channels of their own from 171 on, and the ones after them, when no 48 channels are left before 301, on the address that the fewest have; the panel says which show the same.
- A stick that lies on the channels of another light, of the ceiling, or of a stick before it that shows something else, is not played: an address typed wrong at a stick costs no other light anything. Nor does anything else that is wrong among the `sticks`: a number missing or written as a word, a name that is taken, a profile that is not there or names no colours, no list at all. Only that stick is left out, the line under the list of lights says which and why, and a save keeps what stood there.
- `address` is the light's first DMX channel, 1 to 512. Its profile's `channels` says what that channel and the ones after it do, in order: `red`, `green`, `blue`, `white`, `amber`, `uv`, `dimmer`, `strobe`, `pan`, `pan-fine`, `tilt`, `tilt-fine`; any other name (`speed`, `unknown`) holds its place and is not drawn. An empty list means nobody knows yet (for the three profiles a new rig starts with, the page then fills in its own).
- A light with sections names its colours again for each of them: a colour that comes a second time begins the next section, from left to right as one sees who looks into the light. One `dimmer` is over all of them. A stick's sections go from its foot up; when the real one counts from its top down, its profile says `"first": "top"`. The profile a new stick gets is `stick-48`: red, green and blue, sixteen times.
- A head's front, which its `yaw` turns, is the side of its base with the display (red in the picture). In the middle of its pan and tilt it points straight away from its base; a lower tilt leans it to its front, and a higher pan turns it the way a higher yaw does. A profile can say how many degrees they go from 0 to 255: `panRange` (540 when it is not given) and `tiltRange` (180), less than 0 for a head that turns the other way.
- A field this page does not know stays in the file when it saves.

### The room's lights

When the page has a deck bridge ("The show at the decks") and a rig is saved (`~/.aphex-live/rig.json`, see "The rig room"), the page also plays the room's lights (`src/visualizer/lights/`): forty times a second, however many frames the picture draws, it works out all 512 values of the DMX line and sends them to the bridge, which sends them to the lamps (`bridge/README.md`). The rig file is read again every two seconds: a light he moves or a number he changes while the show runs is taken over without a gap. (A server that answers 404 for it, as the bridge does without `--lights`, is not asked again until the page is loaded anew.) Whenever the sending begins (the page is opened or reloaded, comes to the front, finds the bridge again), it begins from what the bridge is sending (`/local/dmx.json`) and glides to the look in one second, in which nothing changes sharply. Without a rig there are no lights and nothing is sent; at any other address the page does not even ask for one.

A room with an LED ceiling has it in the show too: the page reads the `zones` of `/local/ceiling.json` ("The rig room") as often, and plays each of them as a lamp of its own, red, green and blue on its three channels. A map that gets better while the show runs is taken over without a gap. Without the file, or with one that has no zones, the frames are what they are without a ceiling; a file that cannot be used changes nothing, and the setup screen and the stats say what is wrong with it. Taking the file away switches the ceiling off.

The lights follow the same story as the picture, from the decks or from the microphone, in the colours the show has at that moment. This is the language every show has (`language.ts`):

| Chapter | The bars | The heads | The big bar over the DJ |
| --- | --- | --- | --- |
| intro | one slow swell from side to side; where the track has its kick already, the two beside the booth beat with it, then more of them | low, on the wall behind the DJ | barely lit |
| groove | carry the beat, in another figure every four bars: left against right, out from the booth, inner against outer, a run across | hold a look; through the last of every four bars they go to the next one and arrive on the line | the bar's first beat |
| breakdown | long low waves from colour to colour, no beat | sweep slowly under the ceiling, wider and brighter as it goes on | a breath |
| build | the light runs in from the outermost to the booth, a step a beat, two over the last sixteen beats before the drop (or before it falls into a breakdown), four over the last eight | draw together under the middle of the ceiling | rises in the second half |
| drop | everything on; then the whole room on every beat, its two sides in two colours that change places; everything on once more in its middle | wide, over the crowd, one side against the other | with every beat |
| peak | a chase across the bars and the big bar, there and back, other ways every four bars; before each line one beat of dark, and the hit on it | fan out and in on the bar lines, and for every other eight bars on the other side of the ceiling | part of the chase, and alone in that dark beat |
| outro | the beat thins out, the outermost first, into the next intro's swell; it can be held | back to the wall | barely lit |

The ceiling does not beat with the bars. It is the one light that can carry a shape over the whole crowd, so it carries what they do, in the same direction and over the heads of the people (`ceiling.ts`):

| Chapter | The ceiling |
| --- | --- |
| intro | the stage's slow swell goes on over the crowd, from the booth to the back |
| groove | one soft wave in every bar, from its first beat, four bars each: from side to side; out from the DJ; in from the back; across from the left to the right |
| breakdown | two colours drift through each other, and a few single zones at a time come up like stars; brighter as it goes on |
| build | a ring closes from the walls to the middle, and behind it everything is in one colour, wave after wave running in |
| drop | all of it with the hit; then every beat rolls a new colour out from the DJ |
| peak | a wave in every bar, the way the chase goes, and at times in rings from the middle or round the room like a lighthouse; dark in the dark beat, and all of it with the hit after that |
| outro | it goes out from the back to the booth |

Sticks, where the rig has some, are the lights that can show something rise (`sticks.ts`). They play in turn, every other address counted from the booth:

| Chapter | The sticks |
| --- | --- |
| intro | a glow at the foot that swells and sinks, and comes up higher as it goes on |
| groove | on the beat a column jumps up from the foot and falls back, the sticks in turn; four bars later all of them, the outer ones half a beat behind; in turn again; and one light going up in every bar |
| breakdown | two soft lights drift slowly up and down through each other |
| build | the column fills up from the foot to the top, with light running up through it, twice as fast over the last sixteen beats |
| drop | all of it with the hit; then every beat drives a new colour up from the foot |
| peak | a light goes up on every beat; up and down, one stick against the other; out from the middle; columns with the kick: four bars each. Dark in the dark beat |
| outro | the column sinks into the next intro's glow |

What a show says to the `bars` it says to the sticks too.

A look goes by where the zones hang. Where they are strips side by side, a cable each, the waves go across the strips, to the sides or out from the middle, and the lighthouse is one side and then the other: a way in which the zones' middles lie close together, beside the other way, does not count. Zones that all have the same place in the file (nobody has mapped them yet) are laid out over the ceiling in their order.

On the lines, every 32 beats, the accent goes over all of it ("The accent on the line").

How bright the ceiling is beside the stage is one number in its file, `"level"`, from 0 to 1 and 0.9 when it is not given: over everything the ceiling does, a flash and the calm look too, and taken over within two seconds while the show runs.

When the decks say when the drop is, the last beat and a half before it is dark. A build that falls into a breakdown has no such dark: it climbs to its end, and the light goes down with the music within two beats. From the microphone nobody knows, and the build goes on until the drop is heard. The light goes out ahead of the music by the time it takes to the lamps: `"latencyMs"` in the rig file, 60 when it is not given.

A show can add to this in the same frame in which it draws the thing on the screen, with `stageLights` (`src/visualizer/lights/accents.ts`): a `flash`, a `wash` that takes lamps over (each of them for `bars`, `heads`, `big`, `ceiling` or `all`), the `dark`, a point for the heads to `look` at. So far Rain Window (the cold of its storm, each lightning strike, from the side it comes from, and its sunrise in amber, on the ceiling too), Black Hole (dark as the hole takes the picture, its explosions) and Chamber (at the drop the heads meet in one column over the DJ, as the shaft of light does).

What holds whatever a show or a key asks for:

- At most three sharp changes in any second, a sharp one being a change of more than a quarter of the light within a tenth of a second (`guard.ts`). What goes past that comes as a slower change. It holds for the stage; for the ceiling, which is sharp only together with the stage, and no further than the stage goes; and for the part of the ceiling that one person has over them, any quarter of its zones: then only that part is slower. The sticks go by the ceiling's rule: sharp only together with the stage, and no further. The stage plays the same with a ceiling and without one, and with sticks and without: every other channel carries the same values.
- A channel of a stage light is never the ceiling's: a zone that lies on one is not played, and the browser's console names it and the light.
- A `strobe` channel, and every channel whose name the page does not know, stays 0, also where another light of the rig file lies on the same channel (the browser's console names lights that do). The page flashes by its own values.
- A head is never sent faster than 90 degrees a second.
- A page that is hidden sends nothing: of two open ones, the one that is seen has the lamps. When no page sends for two seconds (it is closed, or stands still), the bridge fades to a calm look that the page gave it: warm and low, the ceiling a last glow, at the master level, and dark in a blackout.

### Live visualizer keys and options

Until its first click or key the page is setting up. First it gets every scene ready, so that no scene's first frame, nor a part of a scene that first shows later (a burst, a dive), holds up the picture in the show (the intro counts them: getting scenes ready: 7 of 24; meanwhile the screen shows the logo, still). The intro stays up until 12 seconds after they are ready, and a line says so if the microphone is blocked or missing. The first click or key starts the show (one made before the scenes are ready starts it once they are, unless a scene was left out: then the page says which, and the next click or key starts the show; the second click of a double-click does not), which is a performance mode until the page is closed: nothing but the picture is drawn (what the page has to say is in the stats overlay), the cursor stays hidden, a click or any key goes into fullscreen when the page is not in it, a double-click, a right-click, a pinch or a swipe does nothing, the browser's own shortcuts are held back (Esc still leaves fullscreen), and a key does something only with Shift held:

A scene can be made of files, textures and models, in a folder of its own: `live/<scene>/` (so far Rain Window is, `live/rain-window/`, and the Earth under Lattice, `live/lattice/`; Nixie and Particles share `live/fire/`, and Nixie reads `live/night/`). A scene asks for them through `src/visualizer/stock.ts`; each folder's `CREDITS.md` names every file, its source and its licence, and `test/scene-files.test.ts` holds the folders to that and to their size. The page fetches all of them as it opens and waits for them, a minute at most (when nothing at all has come in for ten seconds, what is missing is asked for again): no show starts before every such scene is whole, and nothing of one comes in once the minute is over. If a file cannot be had, or a scene's shader does not run, that scene is left out and the others play; the opening page then names every scene that will not play, says that a reload tries again, and stands there until the show is started. Open the page once before a set: after that the browser has the files, at aphex.cx until the next merge (every deploy makes them new to it).

| Key (with Shift) | Does |
| --- | --- |
| `Shift`+`F` | Fullscreen on and off (the only way out besides the browser's Esc) |
| `Shift`+`H` | Stats overlay on and off (it stays until the key is pressed again; its beat numbers change on the beat): the decks ("The decks in the stats overlay"), under them a bar on the bridge ("The show at the decks"), and then the page's own lines in three blocks. The show: the scene, its story (the chapter, how far through it, the drops so far, and whether the decks or the microphone time it), a hint when there is one, the room's lights (frames a second, master level, blackout, kept). The sound: the tempo and the deck that leads, the beat, the levels. The page: frame rate, targets, the microphone, and what is wrong |
| `Shift`+`→`, `Shift`+`←` | Next and previous scene (at once, in any chapter) |
| `Shift`+`1`–`9` | Lock a scene (it lets go after 300 seconds; a locked scene whose story is told begins it again) |
| `Shift`+`0` or `Shift`+`L` | Back to automatic |
| `Shift`+`P` | Next palette |
| `Shift`+`B` | The room's lights: blackout on and off (this and the master level outlive a reload of the page) |
| `Shift`+`↑`, `Shift`+`↓` | Their master level, up and down by a tenth |
| `Shift`+`K` | Keep their look as it is, on and off |
| `Shift`+`Space` | All of them on, white, for as long as it is held down (not in a blackout) |

**The decks in the stats overlay** (`src/visualizer/deck-panel.ts`) stand along the upper edge, side by side in their order, each as its own player's display has it: the track and its artist, whether the deck plays, the time played and left, the tempo and the pitch, the bar and the beat, its key, whether it is on the air, tempo master, in sync and in a loop (and of how many beats); the one that the show follows is marked LEADS. The large waveform (the lows blue, the mids amber, the highs white) runs under a red playhead, about four seconds behind it and nine ahead, with a tick on every beat and a red one on every bar; the small one is the whole track. On both lies what only the show knows: the chapters of the track's map as coloured stretches, and a white line every 32 beats, where the music changes. The words beside them say the same: the chapter, in how many beats the next line falls, and which chapter comes after this one and when. The places marked in the track lie on both waveforms in their own colours: the hot cues with their letters, memory points as triangles, saved loops along the lower edge; so do the loop that plays (yellow) and the cue point, once the deck has stood at it (an orange triangle). They are told by the bridge as they were when the track was loaded: a cue set on the player after that shows with the next load. Bars are counted as in `corrections.json`: 1 is the first downbeat. A deck without a track is a small box (a track without a beat grid is not told by the bridge, and reads "no beat grid"), and one that the bridge has on the network but no longer hears is dimmed. A waveform is drawn when its track comes, and in pieces of 14 seconds shortly before they are seen, never in every frame: what moves is moved by the browser's compositor.

If the GPU resets, the picture comes back in the same page, with the sound and the show running on; while nothing can be drawn, and while every scene is made ready again after it, the screen shows the logo, still. Only if the picture has not come back after a while does the page reload (at most three times an hour, each after a longer wait), and then it goes straight to the show.

| URL option | Does |
| --- | --- |
| `?demo` | Feeds a silent built-in drum loop in place of the microphone, for a preview without music. The loop is one whole track of 64 bars (two minutes): 16 bars of groove, 8 of breakdown that build up, the drop and 40 bars after it, so a scene tells its whole story in it. It looks for no deck, but where the page has a bridge that it may reach ("The show at the decks"), **the room's real lights play to it**, on aphex.cx as on the bridge's own page. So does a rehearsal (`?rehearse`) |
| `?rehearse` | Plays a made-up track of 96 bars (under three minutes, with sound) as if a deck played it, with its map: every chapter of a story, with two breakdowns and two drops, round and round. `[` and `]` step back and on by a chapter |
| `?rehearse=<analysis>&audio=<sound>` | The same with a real track: its analysis as the bridge's `library` writes it, and its sound (anything Chrome plays, and AIFF), both by their path on the page's own server, and only on a page served by this Mac. Without `audio` it runs in silence |
| `&from=<chapter>` | Starts a rehearsal eight beats before that chapter first begins |
| `?scene=<name>` | Locks one scene for good (its name in lower case, without spaces), for a preview |
| `?look=<what>&scene=<a>,<b>` | Plays one kind of change again and again between scenes a and b (on a phrase line, 8 beats after the last one ends), in place of the automatic changes, for a preview: `<what>` is a moment (`phrase`, `manual`, or `drop`, `break`, `return`, for which the scenes still have moves though the page itself no longer changes the show there: the scenes' own exits and entrances play), a hand-over of the set by name (it alone), or `calloff` (a breakdown's change called off at 60%) |
| `?hud` | Begins with the stats overlay on: for a preview, and for the first visit at the decks ("The show at the decks") |
| `?q=<0.3 to 1>` | Fixes the render quality; without it the quality adjusts by itself to the display's own frame rate |

## Build

```sh
npm ci
npm run build   # type-checks, then bundles dist/particles.js (the landing page), dist/visualizer.js (/live/) and dist/rig.js (/live/rig/)
npm test        # bundles test/*.test.ts for node with esbuild and runs them with node --test; among them a table of the detector's decisions on named signals (printed, and in dist/test/)
npm run detect -- recording.wav   # what the detector decides on a recording
node tools/mic-check.mjs <recording>   # can the microphone be trusted where the laptop stands? One plain line, from 3 to 5 minutes recorded there with QuickTime (how: the head of the file); --room far tries a clean track in a made-up room
node tools/map-picture.mjs <analysis.json>... --out <folder outside the repo>   # pictures of the track maps (src/visualizer/story/map.ts); needs rsvg-convert
```

The deck bridge, a separate program that reads the DJ decks for `/live/` and sends its lights to the stage and the ceiling, is in `bridge/` with its own README and its own build.

## Hosting

The site is hosted on GitHub Pages. `.github/workflows/deploy.yml` builds and deploys on every push to `main`.

A GitHub Pages site serves exactly one custom domain. The primary domain is set in the repo's **Settings → Pages → Custom domain** (the `CNAME` file in the repo root mirrors it; with Actions-based deploys GitHub reads the setting, not the file).

| Domain | Role |
| --- | --- |
| `aphex.cx` | Primary custom domain on GitHub Pages |
| `www.aphex.cx` | GitHub Pages redirects it to the primary automatically |
| `aphex.dj`, `www.aphex.dj` | 301 redirect to `https://aphex.cx`, set up at the DNS provider |

### DNS for the primary domain

Claim the domain on GitHub before publishing any DNS records, so no other Pages site can grab it in between:

1. Verify the domain under your GitHub account's **Settings → Pages** (add the TXT record GitHub shows you and click Verify).
2. Enter the domain in the repo's **Settings → Pages → Custom domain** and save.

Then, at the DNS provider (apex records point at GitHub Pages):

| Name | Type | Value |
| --- | --- | --- |
| `@` | A | `185.199.108.153` |
| `@` | A | `185.199.109.153` |
| `@` | A | `185.199.110.153` |
| `@` | A | `185.199.111.153` |
| `@` | AAAA | `2606:50c0:8000::153` |
| `@` | AAAA | `2606:50c0:8001::153` |
| `@` | AAAA | `2606:50c0:8002::153` |
| `@` | AAAA | `2606:50c0:8003::153` |
| `www` | CNAME | `aphexcx.github.io` |

Remove any other A, AAAA or CNAME records on those names. Back in the repo's **Settings → Pages**, wait for the DNS check to pass, then tick **Enforce HTTPS**.

### Redirecting aphex.dj

Because Pages can't serve a second domain, `aphex.dj` forwards to `aphex.cx`. Paths and query strings are preserved, so `aphex.dj/?show` opens show mode.

**If aphex.dj's DNS is on Cloudflare** (recommended, since it handles HTTPS for the redirect):

1. Add records `@` A `192.0.2.1` and `www` A `192.0.2.1`, both **Proxied** (orange cloud). The address is a placeholder; Cloudflare answers before it is used.
2. Rules → Redirect Rules → create a rule: when hostname is `aphex.dj` or `www.aphex.dj`, dynamic redirect to `concat("https://aphex.cx", http.request.uri.path)`, status 301, preserve query string.

**Otherwise**, use the registrar's URL forwarding: forward `aphex.dj` and `www.aphex.dj` to `https://aphex.cx`, permanent (301), with path forwarding on. Check that `https://aphex.dj` works afterwards; some registrar forwarders only handle plain HTTP.

### Making aphex.dj the primary instead

Swap the roles, following the same order as above: verify `aphex.dj` in your account's Pages settings, change the repo's custom domain (and the `CNAME` file) to `aphex.dj`, then put the GitHub Pages records above on `aphex.dj` and re-enable **Enforce HTTPS**. Finally, redirect `aphex.cx` to `aphex.dj` the same way.

## Credits

- Black Hole (`src/visualizer/scenes/black-hole.ts`): ported from 'Kerr Newman Black Hole' by baopinsui, https://www.shadertoy.com/view/wXdfzj (its header names https://github.com/baopinshui/NPGS, which is GPL-3.0).
- Iso City (`src/visualizer/scenes/iso-city.ts`) began as a port of [Genuary 2025 day 5](https://www.shadertoy.com/view/X3KcWR) by Kali; his fractal is the plan its city stands on.
- Nixie (`src/visualizer/scenes/nixie.ts`): ported from 'NIXIE' by objreader, https://www.shadertoy.com/view/NfSyWz.
- Live visualizer scene **Chillwave Planet** (`src/visualizer/scenes/chillwave-planet.ts`) began as a port of [chillwave planet](https://www.shadertoy.com/view/ftV3zK) by z0rg (Shadertoy, CC BY-NC-SA 3.0); it is a world of its own code now, made after that picture: the river, the grid, the marbled planet and the light bars are his.
- Solines (`src/visualizer/scenes/solines.ts`) is ported from [Solines](https://www.shadertoy.com/view/MtBGRt) by poljere (Pol Jeremias).
- The live visualizer's Shaderlamp scene (`src/visualizer/scenes/shaderlamp.ts`) is ported from [Shaderlamp](https://www.shadertoy.com/view/MdjyRm) by lherm.
- Fractal Pyramid (`src/visualizer/scenes/fractal-pyramid.ts`) began as a port of ['fractal pyramid'](https://www.shadertoy.com/view/tsXBzS) by bradjamesgrant; its rule of turning and folding space still places the crystals.
- The live visualizer's Cyber Fuji scene (`src/visualizer/scenes/cyber-fuji.ts`) grew out of [Cyber Fuji 2020 audio reactive](https://www.shadertoy.com/view/fd2GRw) by Chaotnix, which is built on [Cyber Fuji 2020](https://www.shadertoy.com/view/Wt33Wf) by kaiware007: the striped sun, the pill clouds (their distance functions are theirs), the grid floor and Fuji's neon outline.
- Dancing Cubes (`src/visualizer/scenes/dancing-cubes.ts`): began as a port of 'dancing cubes' by sclavel, https://www.shadertoy.com/view/MsdBR8, which is built on 'Raymarched Reflections' by Shane, https://www.shadertoy.com/view/4dt3zn.
- Liquid Metal (`src/visualizer/scenes/liquid-metal.ts`): ported from 'Liquid metal pour' by JJCreate, https://www.shadertoy.com/view/sXy3Wd.
- Sign (`src/visualizer/scenes/sign.ts`): Afik's LED marquee totem. Its glyphs are the firmware's own, from `Fonts.h` in [arduino-led-marquee](https://github.com/aphexcx/arduino-led-marquee) (FontStd5x7, after the 5x7 GLCD font of sunge.awardspace.com/glcd-sd/node4.html, and FontChonk, an arcade font from jared.geek.nz/2014/jan/custom-fonts-for-microcontrollers), and its invaders are ENEMY1, ENEMY2 and EXPLOSION from that firmware's `Icons.h`.
- The fire on the words of Nixie and Particles: two flames out of the image sequences that [Unity Labs Paris](https://unity.com/blog/engine-platform/free-vfx-image-sequences-flipbooks) gives away (CC0): [live/fire/CREDITS.md](live/fire/CREDITS.md). The Milky Way at the end of Nixie: a photographed night from [Poly Haven](https://polyhaven.com/a/rogland_clear_night) (CC0): [live/night/CREDITS.md](live/night/CREDITS.md).
- Lattice (`src/visualizer/scenes/lattice.ts`): its own code, and under the station the real Earth from NASA: the lights of Europe at night (Black Marble 2016), its land in December (Blue Marble Next Generation) and the streets of Milan as an astronaut photographed them (ISS026-E-028829). Each file, its source and what was done to it: [live/lattice/CREDITS.md](live/lattice/CREDITS.md).
- Rain Window (`src/visualizer/scenes/rain-window.ts` and the folder beside it): its own code, and files from outside, all free to publish: photographed skies, a scanned tree, grass, flowers, stones, a pier, a frame, china, wood and cloth from [Poly Haven](https://polyhaven.com) (CC0), and mountains drawn from the elevation data of the U.S. Geological Survey. Each file, its source and what was done to it: [live/rain-window/CREDITS.md](live/rain-window/CREDITS.md). That drops on a glass can be drawn as small lenses over a misted view, and that the ones that run wipe the mist away, is known from [Heartfelt](https://www.shadertoy.com/view/ltffzl) by BigWings (Martijn Steinrucken) and from Lucas Bebber's [Rain & Water Effect Experiments](https://tympanus.net/codrops/2015/11/04/rain-water-effect-experiments/).
