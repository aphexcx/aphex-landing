# aphex-landing

The Aphex site. Three pages:

- `/` is the landing page: a single `index.html` plus a Three.js particle scene in `src/particles.ts`. Add `?show` or `#show` to the URL for kiosk mode (logo and Instagram QR) at live shows.
- `/live/` is the live visualizer for the screen behind the decks: `live/index.html` plus `src/visualizer/`. The microphone starts by itself as the page opens; click once for fullscreen (in a browser that holds sound back until a click, that click also starts the listening). From then on it runs by itself: it follows the kick, the tempo, breakdowns, builds and drops from the microphone and moves through a set of logo scenes.
- `/press/` is the press kit: the logos to download, white and black on a transparent background (SVG and PNG, made from `aphex-logo.svg`, in `press/`), white on black (`aphex-logo-black.png`), and all of them as one zip. `/logos/` opens it (`logos/index.html` sends the browser on).

### When the show changes, and how

A show stays at least 16 bars once it has come in; a real drop may cut it after 4 bars. A change the music takes back (a filter dip, a lone hit, a breakdown called off) runs backwards or goes back to the show it left, never on to a new one, and no rest show stays once the kick has been back two bars. Each change has a moment, which sets how hard and how long it is, and a hand-over between the two pictures: one a show asks for, or one of the shared set (`src/visualizer/transitions.ts`), never the same twice in a row. A show may also play its own exit and entrance (the contract: `Frame.exit`, `Frame.arrive` and `moves` in `src/visualizer/scene.ts`).

| Moment | When | Length | The shared set |
| --- | --- | --- | --- |
| drop | the kick slams back after a real breakdown | on the kick, done within 1 beat | `flash-cut`, `white-out`, `zoom-punch`, `shockwave`, `glitch-burst` |
| break | a breakdown has begun | 8 to 32 beats, at once | `luma-melt`, `defocus`, `sink`, `drift` |
| return | the kick is back with no drop, or a change is called off | 2 to 4 beats | `push`, `logo-iris`, `radial-wipe`, `zoom-through`, `glitch-slices`, `rgb-split` |
| phrase | nothing has changed for 200 seconds | 4 or 8 beats, bar line to bar line | as return |
| manual | a key or a lock | 1 beat | as return |

### Live visualizer keys and options

Until its first click or key the page is setting up. First it gets every scene ready, so that no scene's first frame, nor a part of a scene that first shows later (a burst, a dive), holds up the picture in the show (the intro counts them: getting scenes ready: 7 of 23; meanwhile the screen shows the logo, still). The intro stays up until 12 seconds after they are ready, and a line says so if the microphone is blocked or missing. The first click or key starts the show (one made before the scenes are ready starts it once they are), which is a performance mode until the page is closed: nothing but the picture is drawn (what the page has to say is in the stats overlay), the cursor stays hidden, a click or any key goes into fullscreen when the page is not in it, a double-click, a right-click, a pinch or a swipe does nothing, the browser's own shortcuts are held back (Esc still leaves fullscreen), and a key does something only with Shift held:

| Key (with Shift) | Does |
| --- | --- |
| `Shift`+`F` | Fullscreen on and off (the only way out besides the browser's Esc) |
| `Shift`+`H` | Stats overlay on and off (it hides itself after 60 seconds) |
| `Shift`+`→`, `Shift`+`←` | Next and previous scene (at once: never held back by the 16 bars) |
| `Shift`+`1`–`9` | Lock a scene (it lets go after 200 seconds, the longest a scene plays) |
| `Shift`+`0` or `Shift`+`L` | Back to automatic |
| `Shift`+`P` | Next palette |

If the GPU resets, the picture comes back in the same page, with the sound and the show running on; while nothing can be drawn, and while every scene is made ready again after it, the screen shows the logo, still. Only if the picture has not come back after a while does the page reload (at most three times an hour, each after a longer wait), and then it goes straight to the show.

| URL option | Does |
| --- | --- |
| `?demo` | Feeds a silent built-in drum loop (a groove, a breakdown, its build, a drop) in place of the microphone, for a preview without music |
| `?scene=<name>` | Locks one scene for good (its name in lower case, without spaces), for a preview |
| `?look=<what>&scene=<a>,<b>` | Plays one kind of change again and again between scenes a and b (on a phrase line, 8 beats after the last one ends), in place of the automatic changes, for a preview: `<what>` is a moment (`drop`, `break`, `return`, `phrase`, `manual`: the scenes' own exits and entrances play), a hand-over of the set by name (it alone), or `calloff` (a breakdown's change called off at 60%) |
| `?hud` | Keeps the stats overlay shown, for a preview |
| `?q=<0.3 to 1>` | Fixes the render quality; without it the quality adjusts by itself to the display's own frame rate |

## Build

```sh
npm ci
npm run build   # type-checks, then bundles dist/particles.js (the landing page) and dist/visualizer.js (/live/)
npm test        # bundles test/*.test.ts for node with esbuild and runs them with node --test; among them a table of the detector's decisions on named signals (printed, and in dist/test/)
npm run detect -- recording.wav   # what the detector decides on a recording
node tools/mic-check.mjs <recording>   # can the microphone be trusted where the laptop stands? One plain line, from 3 to 5 minutes recorded there with QuickTime (how: the head of the file); --room far tries a clean track in a made-up room
node tools/map-picture.mjs <analysis.json>... --out <folder outside the repo>   # pictures of the track maps (src/visualizer/story/map.ts); needs rsvg-convert
```

The deck bridge, a separate program that reads the DJ decks for `/live/`, is in `bridge/` with its own README and its own build.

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

- Horizon (`src/visualizer/scenes/horizon.ts`): the eclipse's lensed ring and disc band are after the look of 'Kerr Newman Black Hole' by baopinsui, https://www.shadertoy.com/view/wXdfzj (the look only; no code from it).
- Black Hole (`src/visualizer/scenes/black-hole.ts`): ported from 'Kerr Newman Black Hole' by baopinsui, https://www.shadertoy.com/view/wXdfzj (its header names https://github.com/baopinshui/NPGS, which is GPL-3.0).
- Iso City (`src/visualizer/scenes/iso-city.ts`) is ported from [Genuary 2025 day 5](https://www.shadertoy.com/view/X3KcWR) by Kali.
- Nixie (`src/visualizer/scenes/nixie.ts`): ported from 'NIXIE' by objreader, https://www.shadertoy.com/view/NfSyWz.
- Live visualizer scene **Chillwave Planet** (`src/visualizer/scenes/chillwave-planet.ts`) is ported from [chillwave planet](https://www.shadertoy.com/view/ftV3zK) by z0rg (Shadertoy).
- Solines (`src/visualizer/scenes/solines.ts`) is ported from [Solines](https://www.shadertoy.com/view/MtBGRt) by poljere (Pol Jeremias).
- The live visualizer's Shaderlamp scene (`src/visualizer/scenes/shaderlamp.ts`) is ported from [Shaderlamp](https://www.shadertoy.com/view/MdjyRm) by lherm.
- Fractal Pyramid (`src/visualizer/scenes/fractal-pyramid.ts`) is ported from ['fractal pyramid'](https://www.shadertoy.com/view/tsXBzS) by bradjamesgrant.
- The live visualizer's Cyber Fuji scene (`src/visualizer/scenes/cyber-fuji.ts`) is ported from [Cyber Fuji 2020 audio reactive](https://www.shadertoy.com/view/fd2GRw) by Chaotnix, which is built on [Cyber Fuji 2020](https://www.shadertoy.com/view/Wt33Wf) by kaiware007.
- Dancing Cubes (`src/visualizer/scenes/dancing-cubes.ts`): ported from 'dancing cubes' by sclavel, https://www.shadertoy.com/view/MsdBR8, which is built on 'Raymarched Reflections' by Shane, https://www.shadertoy.com/view/4dt3zn.
- Liquid Metal (`src/visualizer/scenes/liquid-metal.ts`): ported from 'Liquid metal pour' by JJCreate, https://www.shadertoy.com/view/sXy3Wd.
- Sign (`src/visualizer/scenes/sign.ts`): Afik's LED marquee totem. Its glyphs are the firmware's own, from `Fonts.h` in [arduino-led-marquee](https://github.com/aphexcx/arduino-led-marquee) (FontStd5x7, after the 5x7 GLCD font of sunge.awardspace.com/glcd-sd/node4.html, and FontChonk, an arcade font from jared.geek.nz/2014/jan/custom-fonts-for-microcontrollers), and its invaders are ENEMY1, ENEMY2 and EXPLOSION from that firmware's `Icons.h`.
