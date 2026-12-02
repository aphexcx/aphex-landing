// Sign: Afik's furry LED totem, seen from inside the crowd at a festival at night. The sign says APHEX in its
// own ways (the chonky slam, the stepped marquee, letters landing one by one, the colour cycle, typing with a
// block cursor, the flashy word, the logo in dots) and plays its three figures between (the marching invaders,
// the countdown to the phrase's one, the starfield of the breakdowns); the long white fur round the bar and the
// pole glows in the colour of the dots beside it, flaring with every kick. Every fourth phrase the camera rushes
// at the bar and into one dot, flies through the inside of the sign (rows of glowing orbs, the word as a pattern
// of lit orbs), and comes back out to the totem with APHEX in another of its ways and another colour.
//
// The sign is the real one, double sided: on each side a panel of 7 rows by 60 columns of full-colour LEDs (seven
// strips at 60 a metre, 10 mm wide with 10 mm between them, so the rows are 20 mm apart), the two panels back to
// back showing the same text, each readable from its own side. Its glyphs are the firmware's own: FontStd5x7 (the
// thin font; after the 5x7 GLCD font of
// sunge.awardspace.com/glcd-sd/node4.html) and FontChonk (the fat block letters; an arcade font from
// jared.geek.nz/2014/jan/custom-fonts-for-microcontrollers), byte for byte from Fonts.h in
// github.com/aphexcx/arduino-led-marquee (his own), and the invaders are ENEMY1, ENEMY2 and EXPLOSION from its
// Icons.h. Each byte is one column, bit 7 the top row; one blank column between characters, as the firmware
// sends it. The ways and the figures are the firmware's too (LED_Marquee.ino: marquee(),
// showChonkySlideStyleOnBothPanels, showCharsOneByOneOnBothPanels, showStringColorCycleOnBothPanels,
// showAsInputStyle, showAsFlashyStyle, showIconInvaders, showAsCountdownStyle, showstarfield), moved onto the
// music's clock.
//
// How it is drawn. The 420 dots of a side are computed on the CPU each frame into a 60x7 float texture (both
// faces show it, the back one with its columns running the other way); a
// second small texture holds each column's light, blurred along the bar (tight and wide), which is what the
// fur, the frame, the pole and the haze round the sign are lit by: so each stretch of fur takes the colour of
// the dots next to it. The fur is made of locks, as the real sign's long curly faux fur is: about 6,500 soft cards
// of fibres, each crimped along its length and fraying into fibres at its tip, over about 5,200 short wide locks (the
// undercoat), alpha-to-coverage on the page's multisampled target, and about 14,000 sub-pixel stray fibres round
// them drawn adding light (the pile's fuzzy edge). The pile is lit as a glowing volume: the nearest dots' light, the
// light the pile carries on through itself, the outside's light dimmed with depth in it. It moves as physics would:
// the totem's sway and bob are known functions of the page's clock and the beat, so each lock's answer to them (two
// damped springs, the tips later than the roots) is computed in closed form from the last 1.6 s of that motion,
// with nothing kept from frame to frame; and no lock goes through the bar, the faces of dots or the pole. The
// festival (a stage with the logo on its screen, beams, laser sheets, haze, a crowd's edge) is one shader on a
// dome round the camera, raycast against the real camera position. The inside of the sign is one more
// fullscreen shader, drawn over the totem through the dot the camera dives into and gone again through the
// glowing orb it comes out of.
//
// Its own exit and entrance (the page's change of show: transitions-interface.md). It leaves INTO a dot: from
// wherever the camera is, it rushes at the middle dot of the bar (the H's crossbar of the slammed word), which
// lights up in the sign's colour; the word grows past the frame, the dot's lens fills it, and its light settles
// into a calm field of the dot's colour, which the page then fades to the next show. It comes in OUT of one: the
// same move backwards, from that field back out through the dot to the totem in the crowd. One value drives it
// (how far into the dot), so a change that is called off runs it back exactly.

import * as THREE from 'three';
import { AudioFrame } from '../audio';
import { LETTERS } from '../logo';
import { Colors, Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { Base } from './kit';

/** What the sign says, in this order, one per phrase. Afik adds lines here when he wants more. */
export const WORDS: string[] = [
  'APHEX',
];

// ---------------------------------------------------------------------------------------------------------
// The firmware's fonts (Fonts.h), ASCII 0x20..0x7E. Glyph g of a font of width w is cols[g * w .. g * w + w].
// ---------------------------------------------------------------------------------------------------------

export interface Font { w: number; cols: number[] }

// FontStd5x7, 5 columns a glyph
const STD_COLS = [
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xfa, 0x00, 0x00, 0x00, 0xe0, 0x00, 0xe0, 0x00, 0x28, 0xfe, 0x28, 0xfe, 0x28, 0x24, 0x54, 0xfe, 0x54, 0x48, 0xc4, 0xc8, 0x10, 0x26, 0x46, 0x6c, 0x92, 0xaa, 0x44, 0x0a, 0x00, 0xa0, 0xc0, 0x00, 0x00,
  0x00, 0x38, 0x44, 0x82, 0x00, 0x00, 0x82, 0x44, 0x38, 0x00, 0x10, 0x54, 0x38, 0x54, 0x10, 0x10, 0x10, 0x7c, 0x10, 0x10, 0x00, 0x0a, 0x0c, 0x00, 0x00, 0x10, 0x10, 0x10, 0x10, 0x10, 0x00, 0x06, 0x06, 0x00, 0x00, 0x04, 0x08, 0x10, 0x20, 0x40,
  0x7c, 0x8a, 0x92, 0xa2, 0x7c, 0x00, 0x42, 0xfe, 0x02, 0x00, 0x42, 0x86, 0x8a, 0x92, 0x62, 0x84, 0x82, 0xa2, 0xd2, 0x8c, 0x18, 0x28, 0x48, 0xfe, 0x08, 0xe4, 0xa2, 0xa2, 0xa2, 0x9c, 0x3c, 0x52, 0x92, 0x92, 0x0c, 0x80, 0x8e, 0x90, 0xa0, 0xc0,
  0x6c, 0x92, 0x92, 0x92, 0x6c, 0x60, 0x92, 0x92, 0x94, 0x78, 0x00, 0x6c, 0x6c, 0x00, 0x00, 0x00, 0x6a, 0x6c, 0x00, 0x00, 0x00, 0x10, 0x28, 0x44, 0x82, 0x28, 0x28, 0x28, 0x28, 0x28, 0x82, 0x44, 0x28, 0x10, 0x00, 0x40, 0x80, 0x8a, 0x90, 0x60,
  0x4c, 0x92, 0x9e, 0x82, 0x7c, 0x7e, 0x88, 0x88, 0x88, 0x7e, 0xfe, 0x92, 0x92, 0x92, 0x6c, 0x7c, 0x82, 0x82, 0x82, 0x44, 0xfe, 0x82, 0x82, 0x44, 0x38, 0xfe, 0x92, 0x92, 0x92, 0x82, 0xfe, 0x90, 0x90, 0x80, 0x80, 0x7c, 0x82, 0x82, 0x8a, 0x4c,
  0xfe, 0x10, 0x10, 0x10, 0xfe, 0x00, 0x82, 0xfe, 0x82, 0x00, 0x04, 0x02, 0x82, 0xfc, 0x80, 0xfe, 0x10, 0x28, 0x44, 0x82, 0xfe, 0x02, 0x02, 0x02, 0x02, 0xfe, 0x40, 0x20, 0x40, 0xfe, 0xfe, 0x20, 0x10, 0x08, 0xfe, 0x7c, 0x82, 0x82, 0x82, 0x7c,
  0xfe, 0x90, 0x90, 0x90, 0x60, 0x7c, 0x82, 0x8a, 0x84, 0x7a, 0xfe, 0x90, 0x98, 0x94, 0x62, 0x62, 0x92, 0x92, 0x92, 0x8c, 0x80, 0x80, 0xfe, 0x80, 0x80, 0xfc, 0x02, 0x02, 0x02, 0xfc, 0xf8, 0x04, 0x02, 0x04, 0xf8, 0xfe, 0x04, 0x18, 0x04, 0xfe,
  0xc6, 0x28, 0x10, 0x28, 0xc6, 0xc0, 0x20, 0x1e, 0x20, 0xc0, 0x86, 0x8a, 0x92, 0xa2, 0xc2, 0x00, 0x00, 0xfe, 0x82, 0x82, 0x40, 0x20, 0x10, 0x08, 0x04, 0x82, 0x82, 0xfe, 0x00, 0x00, 0x20, 0x40, 0x80, 0x40, 0x20, 0x02, 0x02, 0x02, 0x02, 0x02,
  0x00, 0x80, 0x40, 0x20, 0x00, 0x04, 0x2a, 0x2a, 0x2a, 0x1e, 0xfe, 0x12, 0x22, 0x22, 0x1c, 0x1c, 0x22, 0x22, 0x22, 0x04, 0x1c, 0x22, 0x22, 0x12, 0xfe, 0x1c, 0x2a, 0x2a, 0x2a, 0x18, 0x10, 0x7e, 0x90, 0x80, 0x40, 0x10, 0x28, 0x2a, 0x2a, 0x3c,
  0xfe, 0x10, 0x20, 0x20, 0x1e, 0x00, 0x22, 0xbe, 0x02, 0x00, 0x04, 0x02, 0x22, 0xbc, 0x00, 0x00, 0xfe, 0x08, 0x14, 0x22, 0x00, 0x82, 0xfe, 0x02, 0x00, 0x3e, 0x20, 0x18, 0x20, 0x1e, 0x3e, 0x10, 0x20, 0x20, 0x1e, 0x1c, 0x22, 0x22, 0x22, 0x1c,
  0x3e, 0x28, 0x28, 0x28, 0x10, 0x10, 0x28, 0x28, 0x18, 0x3e, 0x3e, 0x10, 0x20, 0x20, 0x10, 0x12, 0x2a, 0x2a, 0x2a, 0x04, 0x20, 0xfc, 0x22, 0x02, 0x04, 0x3c, 0x02, 0x02, 0x04, 0x3e, 0x38, 0x04, 0x02, 0x04, 0x38, 0x3c, 0x02, 0x0c, 0x02, 0x3c,
  0x22, 0x14, 0x08, 0x14, 0x22, 0x30, 0x0a, 0x0a, 0x0a, 0x3c, 0x22, 0x26, 0x2a, 0x32, 0x22, 0x00, 0x10, 0x6c, 0x82, 0x00, 0x00, 0x00, 0xfe, 0x00, 0x00, 0x00, 0x82, 0x6c, 0x10, 0x00, 0x10, 0x10, 0x54, 0x38, 0x10,
];
// FontChonk, 8 columns a glyph (its last column is blank)
const CHONK_COLS = [
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x06, 0x06, 0x30, 0x30, 0x60, 0xc0, 0xc0, 0x00, 0xe0, 0xe0, 0x00, 0xe0, 0xe0, 0x00, 0x00, 0x00, 0x28, 0xfe, 0xfe, 0x28, 0xfe, 0xfe, 0x28, 0x00, 0xf6, 0xf6, 0xd6, 0xd6, 0xd6, 0xde, 0xde, 0x00, 0xc6, 0xce, 0x1c, 0x38, 0x70, 0xe6, 0xc6, 0x00, 0xfe, 0xfe, 0xd6, 0xc6, 0x16, 0x1e, 0x1e, 0x00, 0x00, 0x00, 0xe0, 0xe0, 0x00, 0x00, 0x00, 0x00,
  0xfe, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xfe, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x00, 0x6c, 0x10, 0xfe, 0xfe, 0xfe, 0x10, 0x6c, 0x00, 0x10, 0x10, 0x7c, 0x10, 0x10, 0x00, 0x00, 0x00, 0x0c, 0x0e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x10, 0x10, 0x10, 0x10, 0x00, 0x00, 0x00, 0x06, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0e, 0x38, 0xe0, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0xfe, 0xfe, 0x00, 0x06, 0x66, 0x66, 0xfe, 0xfe, 0x06, 0x06, 0x00, 0xde, 0xde, 0xd6, 0xd6, 0xd6, 0xf6, 0xf6, 0x00, 0xc6, 0xc6, 0xd6, 0xd6, 0xd6, 0xfe, 0xfe, 0x00, 0xf8, 0xf8, 0x18, 0x18, 0x18, 0x7e, 0x7e, 0x00, 0xf6, 0xf6, 0xd6, 0xd6, 0xd6, 0xde, 0xde, 0x00, 0xfe, 0xfe, 0x36, 0x36, 0x36, 0x3e, 0x3e, 0x00, 0xc2, 0xc6, 0xce, 0xdc, 0xf8, 0xf0, 0xe0, 0x00,
  0xfe, 0xfe, 0xd6, 0xd6, 0xd6, 0xfe, 0xfe, 0x00, 0xf8, 0xf8, 0xd8, 0xd8, 0xd8, 0xfe, 0xfe, 0x00, 0x36, 0x36, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x36, 0x36, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x28, 0x44, 0x44, 0x00, 0x00, 0x00, 0x00, 0x28, 0x28, 0x28, 0x28, 0x28, 0x00, 0x00, 0x00, 0x44, 0x44, 0x28, 0x10, 0x00, 0x00, 0x00, 0x00, 0xc0, 0xc0, 0xda, 0xda, 0xd0, 0xf0, 0xf0, 0x00,
  0xfe, 0xfe, 0xc6, 0xf6, 0xd6, 0xf6, 0xf6, 0x00, 0xfe, 0xfe, 0xd8, 0xd8, 0xd8, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0xd6, 0xd6, 0xf6, 0x7e, 0x3e, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0xc6, 0xc6, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xe6, 0x7e, 0x3e, 0x00, 0xfe, 0xfe, 0xd6, 0xd6, 0xd6, 0xd6, 0xd6, 0x00, 0xfe, 0xfe, 0xd0, 0xd0, 0xd0, 0xc0, 0xc0, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xd6, 0xde, 0xde, 0x00,
  0xfe, 0xfe, 0x18, 0x18, 0x18, 0xfe, 0xfe, 0x00, 0xc6, 0xc6, 0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0x00, 0x06, 0x06, 0x06, 0x06, 0x06, 0xfe, 0xfc, 0x00, 0xfe, 0xfe, 0x18, 0x18, 0x78, 0xfe, 0x9e, 0x00, 0xfe, 0xfe, 0x06, 0x06, 0x06, 0x06, 0x06, 0x00, 0xfe, 0xfe, 0xc0, 0x60, 0xc0, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0x70, 0x38, 0x1c, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0xfe, 0xfe, 0x00,
  0xfe, 0xfe, 0xd8, 0xd8, 0xd8, 0xf8, 0xf8, 0x00, 0xfe, 0xfe, 0xc6, 0xce, 0xce, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0xd8, 0xdc, 0xde, 0xfe, 0xfa, 0x00, 0xf6, 0xf6, 0xd6, 0xd6, 0xd6, 0xde, 0xde, 0x00, 0xc0, 0xc0, 0xfe, 0xfe, 0xc0, 0xc0, 0xc0, 0x00, 0xfe, 0xfe, 0x06, 0x06, 0x06, 0xfe, 0xfe, 0x00, 0xf8, 0xfc, 0x0e, 0x06, 0x0e, 0xfc, 0xf8, 0x00, 0xfc, 0xfe, 0x06, 0x0c, 0x06, 0xfe, 0xfc, 0x00,
  0xee, 0xfe, 0x38, 0x10, 0x38, 0xfe, 0xee, 0x00, 0xe0, 0xf0, 0x3e, 0x1e, 0x3e, 0xf0, 0xe0, 0x00, 0xce, 0xde, 0xd6, 0xd6, 0xd6, 0xf6, 0xe6, 0x00, 0xfe, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xe0, 0x38, 0x0e, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xfe, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xfe, 0x02, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x06, 0x06, 0x06, 0x06, 0x06, 0x06, 0x06, 0x06,
  0x00, 0xfe, 0x02, 0xfe, 0x00, 0x00, 0x00, 0x00, 0xfe, 0xfe, 0xd8, 0xd8, 0xd8, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0xd6, 0xd6, 0xf6, 0x7e, 0x3e, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0xc6, 0xc6, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xe6, 0x7e, 0x3e, 0x00, 0xfe, 0xfe, 0xd6, 0xd6, 0xd6, 0xd6, 0xd6, 0x00, 0xfe, 0xfe, 0xd0, 0xd0, 0xd0, 0xc0, 0xc0, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xd6, 0xde, 0xde, 0x00,
  0xfe, 0xfe, 0x18, 0x18, 0x18, 0xfe, 0xfe, 0x00, 0xc6, 0xc6, 0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0x00, 0x06, 0x06, 0x06, 0x06, 0x06, 0xfe, 0xfc, 0x00, 0xfe, 0xfe, 0x18, 0x18, 0x78, 0xfe, 0x9e, 0x00, 0xfe, 0xfe, 0x06, 0x06, 0x06, 0x06, 0x06, 0x00, 0xfe, 0xfe, 0xc0, 0x60, 0xc0, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0x70, 0x38, 0x1c, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0xc6, 0xc6, 0xc6, 0xfe, 0xfe, 0x00,
  0xfe, 0xfe, 0xd8, 0xd8, 0xd8, 0xf8, 0xf8, 0x00, 0xfe, 0xfe, 0xc6, 0xce, 0xce, 0xfe, 0xfe, 0x00, 0xfe, 0xfe, 0xd8, 0xdc, 0xde, 0xfe, 0xfa, 0x00, 0xf6, 0xf6, 0xd6, 0xd6, 0xd6, 0xde, 0xde, 0x00, 0xc0, 0xc0, 0xfe, 0xfe, 0xc0, 0xc0, 0xc0, 0x00, 0xfe, 0xfe, 0x06, 0x06, 0x06, 0xfe, 0xfe, 0x00, 0xf8, 0xfc, 0x0e, 0x06, 0x0e, 0xfc, 0xf8, 0x00, 0xfc, 0xfe, 0x06, 0x0c, 0x06, 0xfe, 0xfc, 0x00,
  0xee, 0xfe, 0x38, 0x10, 0x38, 0xfe, 0xee, 0x00, 0xe0, 0xf0, 0x3e, 0x1e, 0x3e, 0xf0, 0xe0, 0x00, 0xce, 0xde, 0xd6, 0xd6, 0xd6, 0xf6, 0xe6, 0x00, 0x38, 0xfe, 0xfe, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xfe, 0xfe, 0xfe, 0xfe, 0xfe, 0xfe, 0x00, 0x00, 0xfe, 0xfe, 0x38, 0x00, 0x00, 0x00, 0x00, 0x00, 0xfe, 0x02, 0xfe, 0x00, 0x00, 0x00, 0x00,
];

export const FONT_STD: Font = { w: 5, cols: STD_COLS };
export const FONT_CHONK: Font = { w: 8, cols: CHONK_COLS };

/** The firmware's invader icons (Icons.h): 12 columns, two frames (open, closed) one after the other. */
export const ICON_W = 12;
export const ENEMY1 = [0x70, 0xf4, 0xfe, 0xda, 0xd8, 0xf4, 0xf4, 0xd8, 0xda, 0xfe, 0xf4, 0x70, 0x72, 0xf2, 0xf4, 0xdc, 0xd8, 0xf4, 0xf4, 0xd8, 0xdc, 0xf4, 0xf2, 0x72];
export const ENEMY2 = [0x1c, 0x30, 0x7c, 0xda, 0x7a, 0x78, 0x7a, 0xda, 0x7c, 0x30, 0x1c, 0x00, 0xf0, 0x3a, 0x7c, 0xd8, 0x78, 0x78, 0x78, 0xd8, 0x7c, 0x3a, 0xf0, 0x00];
export const EXPLOSION = [0x92, 0x54, 0x10, 0x82, 0x44, 0x00, 0x00, 0x44, 0x82, 0x10, 0x54, 0x92, 0x92, 0x54, 0x10, 0x82, 0x44, 0x00, 0x00, 0x44, 0x82, 0x10, 0x54, 0x92];

/** Column i of the glyph for a character code (anything outside the firmware's table draws as '?'). */
export function glyphColumn(font: Font, code: number, i: number): number {
  const g = code >= 32 && code <= 126 ? code - 32 : 31;
  return font.cols[g * font.w + i] | 0;
}

/** Columns the text takes on the sign: each glyph and one blank column between glyphs. */
export function textWidth(text: string, font: Font): number {
  return text.length ? text.length * (font.w + 1) - 1 : 0;
}

export const COLS = 60;            // a side's panel (the sign is double sided: Afik, 2026-11-30)
export const ROWS = 7;

/** Is the dot at (column, row of the glyph's 7) lit? Row 0 is the top row: bit 7. */
export function glyphDot(font: Font, code: number, i: number, row: number): boolean {
  return ((glyphColumn(font, code, i) >> (7 - row)) & 1) === 1;
}

/** The logo (logo.ts's polygons) as a dot pattern 7 rows tall: coverage 0..1 per dot, columns x rows. */
export function logoDots(): { w: number; cov: Float32Array } {
  const rowH = 240 / ROWS;                  // the letters span y 30..270 of the 1200x300 artwork
  const colW = rowH * PITCH / ROW_PITCH;    // a column is narrower than a row is tall: the logo keeps its shape
  const w = Math.ceil(1200 / colW);
  const cov = new Float32Array(w * ROWS);
  const N = 5;
  for (let c = 0; c < w; c++) {
    for (let r = 0; r < ROWS; r++) {
      let hit = 0;
      for (let sy = 0; sy < N; sy++) {
        for (let sx = 0; sx < N; sx++) {
          const x = (c + (sx + 0.5) / N) * colW;
          const y = 30 + (r + (sy + 0.5) / N) * rowH;
          if (inLogo(x, y)) hit++;
        }
      }
      cov[c * ROWS + r] = hit / (N * N);
    }
  }
  return { w, cov };
}

function inLogo(x: number, y: number): boolean {
  for (const letter of LETTERS) {
    for (const p of letter) {
      let c = false;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
      }
      if (c) return true;
    }
  }
  return false;
}

/** The sign's own picture: linear RGB per dot (column 0 at the left end, row 0 at the top). */
export class SignPixels {
  readonly data = new Float32Array(COLS * ROWS * 4);

  clear(): void {
    const d = this.data;
    for (let i = 0; i < d.length; i += 4) { d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = 1; }
  }

  /** Lights one dot (adds to what is there, so two copies of a word that overlap stay lit). */
  dot(col: number, row: number, r: number, g: number, b: number): void {
    if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return;
    const o = (row * COLS + col) * 4;
    const d = this.data;
    d[o] = Math.min(1.5, d[o] + r); d[o + 1] = Math.min(1.5, d[o + 1] + g); d[o + 2] = Math.min(1.5, d[o + 2] + b);
  }

  /** Draws one character (a code) with its first column at x, as text() does. */
  char(code: number, font: Font, x: number, ci: number, paint: (ci: number, col: number, row: number) => void): void {
    for (let i = 0; i < font.w; i++) {
      const col = x + i;
      if (col < 0 || col >= COLS) continue;
      const bits = glyphColumn(font, code, i);
      for (let r = 0; r < ROWS; r++) if ((bits >> (7 - r)) & 1) paint(ci, col, r);
    }
  }

  /** Draws an icon frame (ICON_W columns) at x, shifted down by `shift` rows (negative: up, off the top). */
  icon(data: number[], frame: number, x: number, shift: number, paint: (ci: number, col: number, row: number) => void): void {
    for (let i = 0; i < ICON_W; i++) {
      const col = x + i;
      if (col < 0 || col >= COLS) continue;
      const bits = data[frame * ICON_W + i] | 0;
      for (let r = 0; r < ROWS; r++) {
        const src = r - shift;
        if (src >= 0 && src < ROWS && (bits >> (7 - src)) & 1) paint(i, col, r);
      }
    }
  }

  /**
   * Draws the first `chars` characters of text with its first column at x; for each lit dot paint(charIndex,
   * column, row) gives its colour by calling dot(). Any string, either font.
   */
  text(text: string, font: Font, x: number, chars: number, paint: (ci: number, col: number, row: number) => void): void {
    const n = Math.min(chars, text.length);
    for (let ci = 0; ci < n; ci++) {
      const x0 = x + ci * (font.w + 1);
      if (x0 >= COLS || x0 + font.w <= 0) continue;
      const code = text.charCodeAt(ci);
      for (let i = 0; i < font.w; i++) {
        const col = x0 + i;
        if (col < 0 || col >= COLS) continue;
        const bits = glyphColumn(font, code, i);
        if (!bits) continue;
        for (let r = 0; r < ROWS; r++) if ((bits >> (7 - r)) & 1) paint(ci, col, r);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// The totem's measures (metres, in the bar's own frame: x along the bar to the right as you face the dots,
// y up the bar, z out of the dots towards the viewer; the origin at the centre of the dots)
// ---------------------------------------------------------------------------------------------------------

const PITCH = 1 / 60;               // between dots along a strip (60 a metre)
// between the rows: each strip is 10 mm wide and there are 10 mm between strips (Afik, 2026-11-29: "10mm of
// space between the rows"), as his photos show it
export const ROW_PITCH = 0.02;
const RY = ROW_PITCH / PITCH;       // a row's height in dots along the strip (1.2)
const WIN_X = COLS * PITCH / 2;     // the dots span x -0.5..0.5
const WIN_Y = ROWS * ROW_PITCH / 2; // and y -0.07..0.07
const BAR_X = WIN_X + 0.03;         // the bar's body
const BAR_Y = WIN_Y + 0.02;
const BAR_BACK = -0.05;
const POLE_Z = BAR_BACK / 2;         // the pole runs into the bar between its two faces
const POLE_R = 0.026;
const FUR_POLE_LOW = -0.62;         // the pole's fur ends here; the bare pipe goes on down
const POLE_TOP = 0.17;              // the pole stands a little above the bar: the tuft
const PIPE_LEN = 3.6;               // below the fur the bare pipe runs on down, through the hand
const PIPE_TOP = FUR_POLE_LOW + 0.05;
const CABLE_R = 0.031;              // the cable wound round the pipe: its helix's radius, its tube's, where it starts
const CABLE_TUBE = 0.0042;
const CABLE_TOP = FUR_POLE_LOW + 0.02;
const GRIP_Y = -1.7;                // where the hand holds it: the totem swings about this point
const CORE_R = 0.26;                // a lit dot's lens, in dots
const FUR_GAP = 0.003;              // the fur keeps this far off the bar and the pole
const FACE_CLEAR = 0.03;            // and no fur in the 30 mm in front of a window of dots
const FUR_PILE = 0.09;              // the pile's depth: the outside's light is dimmed through it
const FUR_GLOW = 18;                // how fast the dots' light carried on through the pile fades (a metre)
export const FUR_SAG = 3.0;         // a lock's tilt towards the apparent gravity: a tangent per g per metre of length

/** The face's dot (column, row) at the bar's own coordinates (its centre). */
export function dotPosition(col: number, row: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(((col + 0.5) / COLS) * 2 * WIN_X - WIN_X, (ROWS / 2 - 0.5 - row) * ROW_PITCH, 0.0006);
}

// ---------------------------------------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------------------------------------

const SDOWN = /* glsl */ `
// 1 below lo, 0 above hi (smoothstep with edge0 >= edge1 is undefined in GLSL ES)
float sdown(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }
float sq(float x) { return x * x; }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

// The light along the bar: row 0 tight, row 1 wide; texel LIGHT_PAD + column holds a column's light
const LIGHT_PAD = 14;
const LIGHT_W = COLS + 2 * LIGHT_PAD;

/** The bar's measures, every one from the grid (a side's columns and rows and their pitches). */
export const GEOM = {
  PITCH, ROW_PITCH, WIN_X, WIN_Y, BAR_X, BAR_Y, BAR_BACK, POLE_Z, POLE_R, POLE_TOP, FUR_POLE_LOW, FUR_GAP, FACE_CLEAR, LIGHT_PAD, LIGHT_W,
  PIPE_BOTTOM: PIPE_TOP - PIPE_LEN, CABLE_TOP, CABLE_OUT: CABLE_R + CABLE_TUBE,
} as const;

const LIGHT_GLSL = /* glsl */ `
uniform sampler2D uLight;
// the sign's light at bar x (metres), wide 0 = the light of the nearest few dots, 1 = of a long stretch
vec3 barLight(float x, float wide) {
  float u = clamp((x + ${WIN_X.toFixed(4)}) * ${(1 / PITCH).toFixed(4)} + ${LIGHT_PAD}.0 - 0.5, 0.0, ${LIGHT_W - 2}.0);
  float i0 = floor(u);
  float fu = u - i0;
  ivec2 t0 = ivec2(int(i0), 0), t1 = ivec2(int(i0) + 1, 0);
  vec3 a = mix(texelFetch(uLight, t0, 0).rgb, texelFetch(uLight, t1, 0).rgb, fu);
  vec3 b = mix(texelFetch(uLight, t0 + ivec2(0, 1), 0).rgb, texelFetch(uLight, t1 + ivec2(0, 1), 0).rgb, fu);
  return mix(a, b, wide);
}
`;

// ---- the dots ----
const FACE_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

const FACE_FS = /* glsl */ `
uniform sampler2D uLed;
uniform vec3 uAmbF;      // what the unlit parts pick up from the stage
uniform float uDotGain;
varying vec2 vUv;
${SDOWN}
void main() {
  vec2 g = vec2(vUv.x * ${COLS}.0, (1.0 - vUv.y) * ${ROWS}.0);   // in dots: column, row (row 0 at the top)
  vec2 cell = clamp(floor(g), vec2(0.0), vec2(${COLS - 1}.0, ${ROWS - 1}.0));
  // from the dot's centre, in dots along the strip (a row is ${RY.toFixed(2)} of them tall): the dots stay round
  vec2 f = (g - cell - 0.5) * vec2(1.0, ${RY.toFixed(4)});
  vec3 c = texelFetch(uLed, ivec2(cell), 0).rgb;
  vec2 fw = fwidth(g) * vec2(1.0, ${RY.toFixed(4)});
  float px = max(max(fw.x, fw.y), 1e-5);         // dots a pixel
  float r = length(f);
  float coreR = ${CORE_R.toFixed(3)};
  float corePx = coreR / px;                     // the core's radius in pixels
  // hot when small (a camera overexposes a far LED), a calm glowing dome close up
  float gain = uDotGain * mix(4.2, 1.3, smoothstep(2.0, 30.0, corePx));
  float aa = max(px, 0.012);
  float core = sdown(coreR - aa, coreR + aa, r);
  float lens = sqrt(max(0.0, 1.0 - sq(r / coreR)));   // a dome: hotter in the middle
  vec3 hot = mix(c, vec3(max(c.r, max(c.g, c.b))), 0.35 * smoothstep(0.3, 1.0, max(c.r, max(c.g, c.b))) * sdown(2.0, 14.0, corePx));
  vec3 lit = hot * gain * core * (0.3 + 0.7 * lens * lens) + c * mix(1.1, 0.35, smoothstep(2.0, 30.0, corePx)) * exp(-r * r * 12.0);
  // unlit: the LED's small white package, the dark strip (10 mm wide), the darker 10 mm between strips
  float pk = sdown(0.15, 0.17 + aa, max(abs(f.x), abs(f.y)));
  float strip = sdown(0.28, 0.31 + aa, abs(f.y));
  vec3 base = uAmbF * (0.25 + 0.55 * strip) + (vec3(0.09, 0.09, 0.1) + uAmbF * 3.0) * pk * (1.0 - core) + c * 0.05 * pk;
  vec3 near = base + lit;
  // far: what a dot averages to over its cell (a row tall)
  vec3 far = uAmbF * 0.45 + c * (gain * 3.14159 * coreR * coreR * 0.65 + 1.1 * 3.14159 / 12.0) / ${RY.toFixed(4)} + 0.012;
  vec3 col = mix(near, far, smoothstep(0.32, 0.75, px));
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- the bar's body and the frame round the dots ----
const BODY_VS = /* glsl */ `
varying vec3 vL;
varying vec3 vN;
void main() { vL = position; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const BODY_FS = /* glsl */ `
uniform vec3 uAmbF;
uniform float uLedGain;
varying vec3 vL;
varying vec3 vN;
${LIGHT_GLSL}
void main() {
  // the light of the face on each side (the back's columns run the other way)
  vec3 spill = (barLight(vL.x, 0.3) * max(vN.z, 0.0) + barLight(-vL.x, 0.3) * max(-vN.z, 0.0)) * 0.12 * uLedGain;
  gl_FragColor = vec4(uAmbF * 0.3 + vec3(0.012) + spill * 2.0, 1.0);
}
`;

// ---- the fur ----
// Locks of white fur, as on the real sign: each lock a soft card of fibres that waves along its length (a crimped
// lock), thinning and fraying into separate fibres at its tip; short wide locks under them fill the pile, and fine
// stray fibres round them (drawn adding light) give the pile its fuzzy edge. Each point of a lock answers the
// totem's motion as a damped spring would (the apparent gravity in the bar's frame: gravity, the bar's acceleration
// and turn, the air's drag), its tip later than its root, and is kept out of the bar, the faces of dots and the pole.
// The springs' answers are computed on the CPU each frame from the totem's motion over the last second and a half (a
// known function of the page's clock and the beat): a pure function of the frame, no state.
const FUR_GLSL = /* glsl */ `
attribute vec3 aRoot;     // the lock's root (the bar's frame)
attribute vec3 aDir;      // its direction of growth at rest (unit)
attribute vec4 aP;        // length, seed, crimp (a share of the length), width at the root
attribute vec4 aQ;        // crimp waves along it, its springs (0: the bar's fur, 1: the long locks), stiffness, kind
uniform vec3 uB1[2];      // the apparent gravity (in g, the bar's frame) as each spring answers it at the root half
uniform vec3 uB2[2];      // ... and at the tip half (later)
uniform vec3 uW1[2];      // the bar's turn (angular acceleration, in g a metre) as each spring answers it
uniform vec3 uW2[2];
uniform float uSag;       // how far a lock tilts towards the apparent gravity: a tangent per g per metre of length
uniform vec3 uCamL;       // the camera, in the bar's frame
uniform vec3 uStageL;     // towards the stage's light, in the bar's frame
uniform vec3 uFillL;      // towards the fill light from below, in the bar's frame
uniform vec3 uStageCol, uFillCol, uAmbF, uTint;
uniform float uLedGain;   // the dots' light on the fur: flares with the kick, breathes with the bass
uniform float uPx;        // pixels a metre at a metre's distance
uniform float uKeep;      // the share of locks drawn: fewer as the camera comes close (each one is then huge)
${SDOWN}
${LIGHT_GLSL}

// a point of fur is kept out of the bar, out of the ${(FACE_CLEAR * 1000).toFixed(0)} mm in front of each window of dots
// (held at the window's frame) and out of the pole, the pipe below it and the cable wound round that
vec3 keepOut(vec3 P) {
  vec3 c = vec3(0.0, 0.0, ${(BAR_BACK / 2).toFixed(4)});
  vec3 h = vec3(${(BAR_X + FUR_GAP).toFixed(4)}, ${(BAR_Y + FUR_GAP).toFixed(4)}, ${(-BAR_BACK / 2 + FUR_GAP).toFixed(4)});
  vec3 q = P - c;
  vec3 pen = h - abs(q);
  if (pen.x > 0.0 && pen.y > 0.0 && pen.z > 0.0) {
    if (pen.x < pen.y && pen.x < pen.z) q.x = q.x < 0.0 ? -h.x : h.x;
    else if (pen.y < pen.z) q.y = q.y < 0.0 ? -h.y : h.y;
    else q.z = q.z < 0.0 ? -h.z : h.z;
    P = q + c;
  }
  bool inWin = abs(P.x) < ${WIN_X.toFixed(4)} && abs(P.y) < ${WIN_Y.toFixed(4)};
  if (inWin && ((P.z > 0.0 && P.z < ${FACE_CLEAR.toFixed(4)}) || (P.z < ${BAR_BACK.toFixed(4)} && P.z > ${(BAR_BACK - FACE_CLEAR).toFixed(4)}))) {
    P.y = P.y < 0.0 ? -${WIN_Y.toFixed(4)} : ${WIN_Y.toFixed(4)};
  }
  // the pole, and below the fur the bare pipe it runs on as, to its end far below anything the fur reaches; from the
  // cable's top down the fur keeps out of the cable's whole round (wound round the pipe)
  vec2 rp = P.xz - vec2(0.0, ${POLE_Z.toFixed(4)});
  float rl = length(rp);
  float rk = P.y < ${CABLE_TOP.toFixed(4)} ? ${(CABLE_R + CABLE_TUBE + FUR_GAP).toFixed(4)} : ${(POLE_R + FUR_GAP).toFixed(4)};
  if ((P.y < -${BAR_Y.toFixed(4)} || P.y > ${BAR_Y.toFixed(4)}) && P.y < ${POLE_TOP.toFixed(4)} && rl < rk) {
    P.xz = vec2(0.0, ${POLE_Z.toFixed(4)}) + rp / max(rl, 1e-5) * rk;
  }
  return P;
}

// a lock's point at s (0 root .. 1 tip), in the bar's frame
vec3 lockAt(float s, vec3 t1, vec3 t2, vec3 lean) {
  float L = aP.x, ph = aP.y * 6.2831853;
  int c = aQ.y > 0.5 ? 1 : 0;
  // the apparent gravity this lock feels as its springs answer it: the root half sooner, the tip half later
  vec3 G = mix(uB1[c] - cross(uW1[c], aRoot), uB2[c] - cross(uW2[c], aRoot), s);
  float along = dot(G, aDir);
  // it tilts towards the apparent gravity across it, and splays (bends on along its lean) when pushed down onto its
  // root; longer and softer locks more
  vec3 tilt = (G - aDir * along + lean * max(-along, 0.0) * 0.5) * (uSag * L * aQ.z);
  // a slow stir of the air
  tilt += (t1 * sin(uTime * 0.7 + ph) + t2 * cos(uTime * 0.53 + ph * 1.3)) * 0.05;
  vec3 dir = normalize(aDir + tilt * s);
  // the crimp: a lock waves along its length, more towards its tip
  float cw = aQ.x * 6.2831853 * s + ph * 3.0;
  vec3 cr = (t1 * sin(cw) + t2 * (0.6 * cos(cw * 1.13 + ph))) * (aP.z * L * pow(s, 0.7));
  return keepOut(aRoot + dir * (L * s) + cr);
}

float sdPile(vec3 P) {
  vec3 q = abs(P - vec3(0.0, 0.0, ${(BAR_BACK / 2).toFixed(4)})) - vec3(${BAR_X.toFixed(4)}, ${BAR_Y.toFixed(4)}, ${(-BAR_BACK / 2).toFixed(4)});
  float box = length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  float pole = length(P.xz - vec2(0.0, ${POLE_Z.toFixed(4)})) - ${POLE_R.toFixed(4)};
  pole = max(pole, max(${(FUR_POLE_LOW - 0.02).toFixed(4)} - P.y, P.y - ${POLE_TOP.toFixed(4)}));
  return min(box, pole);
}

// the light a point of fur sends towards the camera: the dots' light, scattered on through the pile; the stage and the
// fill from outside, dimmer deep in the pile, glowing through its fringe when it is between the camera and the light
vec3 furLight(vec3 P, vec3 T, float s) {
  // the face of dots on the strand's side, the front (z 0) or the back (z ${BAR_BACK}, its columns running the other
  // way); a strand over the bar's edge between them takes both
  float wb = sdown(${(BAR_BACK / 2 - 0.012).toFixed(4)}, ${(BAR_BACK / 2 + 0.012).toFixed(4)}, P.z);
  vec2 q = vec2(clamp(P.x, -${WIN_X.toFixed(3)}, ${WIN_X.toFixed(3)}), clamp(P.y, -${WIN_Y.toFixed(4)}, ${WIN_Y.toFixed(4)}));
  float out1 = mix(P.z, ${BAR_BACK.toFixed(3)} - P.z, wb);    // out of that face
  vec3 dv = vec3(P.x - q.x, P.y - q.y, P.z - wb * ${BAR_BACK.toFixed(3)});
  float dl = length(dv);
  vec3 ldir = -dv / max(dl, 1e-4);
  float hairL = sqrt(max(0.0, 1.0 - sq(dot(T, ldir))));
  float behind = clamp(1.0 + out1 / 0.08, 0.1, 1.0);         // behind a face its light comes only through the fur
  float fall = 1.0 / (1.0 + dl * dl * 380.0);                  // the nearest dots' own light
  float glow = exp(-dl * ${FUR_GLOW.toFixed(1)});             // and the light the pile carries on, deep and soft
  float wide = smoothstep(0.0, 0.14, dl);
  vec3 face = wb > 0.999 ? barLight(-P.x, wide) : wb < 0.001 ? barLight(P.x, wide) : mix(barLight(P.x, wide), barLight(-P.x, wide), wb);
  vec3 led = face * (fall * (0.4 + 0.6 * hairL) + 0.14 * glow) * behind * uLedGain;

  // how deep in the pile (0 at its outside, 1 at the bar or the pole), and the pile's outward direction
  float dp = sdPile(P);
  float depth = 1.0 - clamp(dp / ${FUR_PILE.toFixed(3)}, 0.0, 1.0);
  vec2 e = vec2(0.004, 0.0);
  vec3 nP = vec3(sdPile(P + e.xyy) - sdPile(P - e.xyy), sdPile(P + e.yxy) - sdPile(P - e.yxy), sdPile(P + e.yyx) - sdPile(P - e.yyx));
  nP = nP / max(length(nP), 1e-5);
  vec3 V = uCamL - P;
  V = V / max(length(V), 1e-4);
  float shade = exp(-2.2 * depth);                             // the outside's light, dimmed on its way into the pile
  float through = max(dot(-V, uStageL), 0.0);                  // looking through the fringe towards the stage
  float hairS = sqrt(max(0.0, 1.0 - sq(dot(T, uStageL))));
  // a soft sheen along the fibres (synthetic fur shines a little where the stage's light glances off it)
  vec3 H = uStageL + V;
  H = H / max(length(H), 1e-4);
  float sheen = pow(max(1.0 - sq(dot(T, H)), 0.0), 12.0) * 0.35;
  vec3 stage = uStageCol * (shade * ((0.24 + 0.56 * max(dot(nP, uStageL) * 0.6 + 0.4, 0.0)) * (0.6 + 0.4 * hairS) + sheen)
    + through * through * (1.0 - depth) * 0.55);
  float hairF = sqrt(max(0.0, 1.0 - sq(dot(T, uFillL))));
  vec3 fill = uFillCol * shade * (0.28 + 0.52 * max(dot(nP, uFillL) * 0.6 + 0.4, 0.0)) * (0.55 + 0.45 * hairF);
  // each lock a little lighter or darker than the next, and dimmer down among the others towards its root (the
  // locks shade each other: the pile shows its locks)
  // (the short locks of the undercoat lie deepest: darker)
  float alb = (0.55 + 0.45 * fract(aP.y * 7.13)) * (aQ.w > 0.5 && aQ.w < 1.5 ? 0.7 : 1.0);
  float occ = mix(0.3, 1.0, smoothstep(0.0, 0.8, s));
  return min(uTint * alb * occ * (led + stage + fill + uAmbF * mix(0.75, 0.3, depth)), vec3(6.0));
}

// centroid: a ribbon seen end-on is a sliver of a pixel, and a varying extrapolated to the pixel's centre from it
// runs far past its range (one such strand bloomed into a white disc)
centroid varying vec3 vCol;
centroid varying float vA;
centroid varying float vSide;
centroid varying float vS;
centroid varying float vSeed;
centroid varying float vWpx;
`;

const FUR_VS = /* glsl */ `
${FUR_GLSL}
void main() {
  float s = position.x;
  float side = position.y;
  vec3 d = aDir;
  vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(d, t1);
  float la = aP.y * 23.0;
  vec3 lean = t1 * cos(la) + t2 * sin(la);
  vec3 P = lockAt(s, t1, t2, lean);
  float e = s < 0.96 ? 0.04 : -0.04;
  vec3 T = (lockAt(s + e, t1, t2, lean) - P) * sign(e);
  T = T / max(length(T), 1e-5);
  vCol = furLight(P, T, s);

  // ---- a ribbon facing the camera, never thinner than a pixel (a thinner one is drawn fainter) ----
  vec4 mv = modelViewMatrix * vec4(P, 1.0);
  vec3 Tv = mat3(modelViewMatrix) * T;
  vec3 sd = cross(Tv, mv.xyz);
  sd = sd / max(length(sd), 1e-6);
  // a lock left out (close up), or one right at the lens, has no width and so draws nothing
  float keep = step(fract(aP.y * 13.71 + 0.37), uKeep) * smoothstep(0.03, 0.09, length(mv.xyz));
#ifdef FUZZ
  float taper = 1.0 - 0.5 * s;
#else
  float taper = aQ.w > 0.5 ? 1.0 - 0.45 * s : 1.0 - 0.6 * s * s;
#endif
  float wid = aP.w * taper * keep;
  float ppm = uPx / max(-mv.z, 1e-3);                         // pixels a metre at this depth
  float wpx = wid * ppm;
  float wpxC = keep > 0.0 ? max(wpx, 1.1) : 0.0;
  vA = keep > 0.0 ? wpx / wpxC : 0.0;
  vWpx = wpxC;
  mv.xyz += sd * (side * 0.5 * wpxC / ppm);
  vSide = side;
  vS = s;
  vSeed = aP.y;
  gl_Position = projectionMatrix * mv;
}
`;

// a lock: a soft card, fullest along its middle, its tip opening into fibres that end at different lengths (only
// where the lock is wide enough on screen to show them; else what they average to)
const FUR_FS = /* glsl */ `
centroid varying vec3 vCol;
centroid varying float vA;
centroid varying float vSide;
centroid varying float vS;
centroid varying float vSeed;
centroid varying float vWpx;
void main() {
  float u = clamp(vSide, -1.0, 1.0);
  float s = clamp(vS, 0.0, 1.0);
  float body = 1.0 - u * u;
  float x = (u * 0.5 + 0.5) * 5.0;
  float fi = floor(min(x, 4.999));
  float h = fract(sin(fi * 12.9898 + vSeed * 78.233) * 43758.5453);
  float fibre = (1.0 - smoothstep(0.18, 0.46, abs(fract(x) - 0.5))) * step(s, 0.68 + 0.32 * h);
  float ends = clamp((1.0 - s) / 0.32, 0.0, 1.0);
  float tip = mix(0.62 * ends, fibre, smoothstep(3.0, 9.0, vWpx));
  float a = clamp(vA, 0.0, 1.0) * mix(body, tip * (0.55 + 0.45 * body), smoothstep(0.42, 0.9, s));
  gl_FragColor = vec4(clamp(vCol, 0.0, 6.0) * (0.55 + 0.45 * body), a);
}
`;

// a stray fibre, adding its light (as much as it covers of the pixel)
const FUZZ_FS = /* glsl */ `
uniform float uFuzz;
centroid varying vec3 vCol;
centroid varying float vA;
centroid varying float vSide;
centroid varying float vS;
float sdown(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }
void main() {
  float u = clamp(vSide, -1.0, 1.0);
  float s = clamp(vS, 0.0, 1.0);
  float a = clamp(vA, 0.0, 1.0) * (1.0 - u * u) * sdown(0.55, 1.0, s) * smoothstep(0.0, 0.2, s);
  gl_FragColor = vec4(clamp(vCol, 0.0, 6.0) * uFuzz, a);
}
`;

// ---- the bare pipe below the fur, and the cable wound round it (world space) ----
const PIPE_VS = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const PIPE_FS = /* glsl */ `
uniform vec3 uStageW, uStageCol, uSignAvg, uBarW, uBarUp;
uniform float uAlbedo, uLedGain;
varying vec3 vW;
varying vec3 vN;
${SDOWN}
void main() {
  vec3 V = cameraPosition - vW;
  V = V / max(length(V), 1e-4);
  vec3 N = vN / max(length(vN), 1e-4);
  vec3 R = reflect(-V, N);
  float fres = 0.55 + 0.45 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
  // a dark sky with the stage's band of light on the horizon, the sign's light from above
  float band = exp(-sq((R.y + 0.02) * 9.0)) * (0.6 + 0.4 * max(dot(normalize(vec3(R.x, 0.0, R.z) + 1e-4), normalize(vec3(uStageW.x, 0.0, uStageW.z) + 1e-4)), 0.0));
  float below = max(dot(vW - uBarW, -uBarUp), 0.0);
  vec3 env = uStageCol * (band * 1.1 + 0.18) + uSignAvg * uLedGain * smoothstep(-0.2, 0.9, R.y) * 0.9 / (1.0 + below * below * 2.0) + vec3(0.09, 0.095, 0.11) * (0.7 + 0.3 * R.y);
  float spec = pow(max(dot(R, uStageW), 0.0), 40.0) * 0.8;
  vec3 col = (env * fres + uStageCol * spec) * uAlbedo + vec3(0.003) * (1.0 - uAlbedo);
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- the festival: one shader on a dome round the camera ----
const N_BEAMS = 10;
/** The stage's centre across the field (world x): left of the totem, so the pole never crosses its logo. */
export const STAGE_X = -18;
const N_LASER = 7;    // lines a laser sheet; two sheets
const DOME_VS = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const DOME_FS = /* glsl */ `
uniform vec3 uBeamO[${N_BEAMS}];
uniform vec3 uBeamD[${N_BEAMS}];
uniform vec3 uBeamC[${N_BEAMS}];     // colour times gain
uniform vec3 uLaserO[2];
uniform vec3 uLaserD[${2 * N_LASER}];
uniform vec3 uLaserCol;
uniform vec3 uHazeCol, uWashCol, uWallCol, uLogoCol, uStripCol;
uniform vec3 uBarA, uBarB;           // the bar's two ends, world
uniform vec4 uStage;                 // logo gain, wall pattern phase, strip chase phase, haze drift
uniform vec4 uMisc;                  // radians a pixel, sign haze gain, crowd jump, calm
varying vec3 vW;
${SDOWN}
${LIGHT_GLSL}

float hash31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x);
  float b = mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x);
  float c = mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x);
  float d = mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
float haze(vec3 p) {
  vec3 q = p * 0.07 + vec3(uStage.w * 0.08, 0.0, uStage.w * 0.03);
  return 0.35 + 0.65 * (vnoise(q) * 0.65 + vnoise(q * 2.3 + 7.1) * 0.35);
}
// closest approach of the view ray (ro, rd) to the line (o, d): x = along the ray, y = along the line, z = distance
vec3 closest(vec3 ro, vec3 rd, vec3 o, vec3 d) {
  vec3 w0 = ro - o;
  float b = dot(rd, d), dd = dot(rd, w0), e = dot(d, w0);
  float den = max(1.0 - b * b, 1e-5);
  float sc = (b * e - dd) / den;
  float tc = max((e - b * dd) / den, 0.0);
  sc = max(dot(o + d * tc - ro, rd), 0.0);
  return vec3(sc, tc, length(ro + rd * sc - o - d * tc));
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = vW - ro;
  rd = rd / max(length(rd), 1e-4);

  // ---- sky and the haze over the field, lit from the stage ----
  float el = rd.y;
  vec3 col = mix(uHazeCol * 0.05, vec3(0.0015, 0.002, 0.005), smoothstep(-0.05, 0.75, el));
  float wash = exp(-max(el, 0.0) * 5.5) * (0.5 + 0.5 * haze(rd * 60.0));
  col += uWashCol * wash * 0.09;
  float sheets = haze(rd * 140.0 + vec3(0.0, 0.0, uStage.w * 0.6));
  col += uHazeCol * smoothstep(0.45, 0.95, sheets) * exp(-max(el, 0.0) * 2.2) * 0.07;

  // ---- the stage, 70 m off: its screen with the logo, light towers, the deck ----
  float crowdT = 1e9;
  if (rd.z < -0.05) {
    float t = (-70.0 - ro.z) / rd.z;
    vec3 h = ro + rd * t;
    vec2 pw = vec2(h.x - (${STAGE_X.toFixed(1)}), h.y - 12.0);
    // the screen: 21 x 8 m, a fine grid of pixels, the logo in light on a slow pattern
    vec2 box = abs(pw) - vec2(10.5, 4.0);
    float inWall = sdown(-0.05, 0.25, max(box.x, box.y));
    float pxw = uMisc.x * t;                                   // metres a pixel there
    vec2 g = fract(pw / 0.22) - 0.5;
    float grid = mix(sdown(0.3, 0.46, max(abs(g.x), abs(g.y))) * 0.8 + 0.2, 0.75, smoothstep(0.05, 0.16, pxw));
    float bars = 0.5 + 0.5 * sin(pw.x * 0.35 + uStage.y * 6.2831853);
    vec3 wall = uWallCol * (0.05 + 0.1 * bars * bars) * grid;
    vec2 lg = logo(pw / 8.8);
    vec3 logoC = uLogoCol * uStage.x * (lg.x * grid * 1.0 + lg.y * 0.25);
    col += (wall + logoC) * inWall;
    // the frame round the screen
    float frame = sdown(0.0, 0.35, abs(max(box.x, box.y) - 0.3));
    col = mix(col, vec3(0.002), frame * 0.8);
    // two towers of three light strips each side, chasing
    for (int s = 0; s < 6; s++) {
      float sx = (s < 3 ? ${(STAGE_X - 14.5).toFixed(1)} : ${(STAGE_X + 14.5).toFixed(1)}) + float(s - (s < 3 ? 1 : 4)) * 1.4;
      float dx = abs(h.x - sx);
      float on = sdown(2.0, 2.3, abs(h.y - 10.5) - 7.0);
      float dots = fract(h.y / 0.5) - 0.5;
      float lit = 0.35 + 0.65 * smoothstep(0.6, 1.0, sin((h.y * 0.25 - uStage.z * 2.0 + float(s) * 0.13) * 6.2831853) * 0.5 + 0.5);
      float w = max(0.12, pxw * 0.8);
      float d = exp(-sq(dx / w)) * (0.25 + 0.75 * sdown(0.15, 0.32 + pxw, abs(dots)));
      col += uStripCol * d * on * lit * 1.6 * (0.12 / w);
    }
    // the deck: a band of light under the screen
    float deck = sdown(0.0, 1.2, abs(h.y - 2.2) - 1.0) * sdown(0.0, 4.0, abs(h.x - (${STAGE_X.toFixed(1)})) - 22.0);
    if (deck > 0.0) col += uWashCol * deck * 0.25 * (0.6 + 0.4 * haze(h));
  }

  // ---- the haze over the stage, lit by its lights: a glowing cloud low behind the totem and the crowd ----
  vec3 toStage = vec3(${STAGE_X.toFixed(1)}, 9.0, -70.0) - ro;
  toStage = toStage / max(length(toStage), 1e-4);
  float sa = max(dot(rd, toStage), 0.0);
  float cloud = exp(-(1.0 - sa) * 9.0) * (0.35 + 0.65 * haze(rd * 90.0 + vec3(uStage.w * 0.4, 0.0, 0.0)));
  col += uWashCol * cloud * 0.55 * (0.75 + 0.25 * uStage.x) * sdown(0.12, 0.55, rd.y);

  // ---- the crowd's edge: rings of heads round the field (13, 24 and 38 m), seen against the stage's light ----
  for (int k = 0; k < 3; k++) {
    float R = k == 0 ? 13.0 : (k == 1 ? 24.0 : 38.0);
    float N = k == 0 ? 148.0 : (k == 1 ? 274.0 : 434.0);       // heads round the ring: a whole number, so the ring closes
    vec2 o = ro.xz - vec2(0.0, 1.0);
    vec2 d = rd.xz;
    float qa = dot(d, d);
    if (qa < 1e-6) continue;
    float qb = dot(o, d), qc = dot(o, o) - R * R;
    float tc = (-qb + sqrt(max(qb * qb - qa * qc, 0.0))) / qa;
    vec3 c = ro + rd * tc;
    float az = atan(c.x, -(c.z - 1.0)) / 6.2831853 * N;         // in heads; the cut is behind the camera, at a cell's edge
    float cell = floor(az);
    float hh = hash11(cell * 1.7 + float(k) * 13.1 + 5.0);
    float jump = uMisc.z * 0.07 * sq(sin(3.14159265 * fract(uPhase + hh * 0.25)));   // on the beat (period 1: uPhase's wrap)
    float x = (az - cell - 0.5) * 6.2831853 * R / N + (hh - 0.5) * 0.2;
    float top = 1.5 + hh * 0.28 + jump;
    float head = length(vec2(x * 1.15, c.y - top)) - 0.13;
    float body = c.y - (top - 0.22);
    float arm = hh > 0.86 ? max(abs(x - 0.16) - 0.035, abs(c.y - top - 0.25) - 0.33) : 1.0;
    float other = fract(hh * 91.7);
    float pole = other > 0.93 ? max(abs(x + 0.1) - 0.018, c.y - top - 1.6) : 1.0;
    float flag = other > 0.93 ? max(abs(x + 0.1 - 0.35) - 0.35, abs(c.y - top - 1.35) - 0.22) : 1.0;
    float sdf = min(min(min(head, body), arm), min(pole, flag));
    float edge = max(uMisc.x * tc, 0.01);
    float cov = sdown(-edge, edge, sdf);
    if (cov > 0.0 && tc < crowdT) {
      vec3 rim = uWashCol * 0.07 * sdown(0.0, 0.06, abs(sdf + 0.03)) * (1.0 - float(k) * 0.25);
      col = mix(col, vec3(0.0015, 0.0015, 0.002) + rim, cov);
      if (cov > 0.5) crowdT = tc;
    }
  }

  // ---- beams from the stage's fixtures through the haze ----
  for (int i = 0; i < ${N_BEAMS}; i++) {
    vec3 c = closest(ro, rd, uBeamO[i], uBeamD[i]);
    float r = 0.09 + c.y * 0.02;
    float I = (exp(-sq(c.z / r)) + 0.1 * exp(-sq(c.z / (r * 6.0)))) * (0.16 / max(r, 0.09)) * exp(-c.y * 0.014);
    if (I < 0.0015 || c.x > crowdT) continue;           // the haze's noise only where the beam shows
    col += uBeamC[i] * I * haze(uBeamO[i] + uBeamD[i] * c.y);
  }
  // ---- two laser sheets over the crowd ----
  float pa = uMisc.x;
  for (int i = 0; i < ${2 * N_LASER}; i++) {
    if (dot(uLaserCol, uLaserCol) < 1e-8) break;        // the lasers are off in this phrase
    vec3 o = uLaserO[i < ${N_LASER} ? 0 : 1];
    vec3 c = closest(ro, rd, o, uLaserD[i]);
    float w = max(0.02, c.x * pa * 0.9);
    float I = (0.006 / w) * exp(-sq(c.z / w)) * exp(-c.y * 0.012);
    if (I < 0.001) continue;
    col += uLaserCol * I * (0.55 + 0.45 * haze(o + uLaserD[i] * c.y));
  }

  // ---- the haze round the sign, lit by it (closest point of the view ray to the bar) ----
  vec3 ba = uBarB - uBarA;
  float bl = max(length(ba), 1e-4);
  vec3 bd = ba / bl;
  vec3 cb = closest(ro, rd, uBarA, bd);
  float sx = clamp(cb.y / bl, 0.0, 1.0);
  vec3 pb = uBarA + bd * (sx * bl);
  float db = length(cross(rd, pb - ro));
  float aroundBar = exp(-sq(db / 0.32)) * 0.45 + exp(-sq(db / 0.9)) * 0.1;
  col += barLight((sx * 2.0 - 1.0) * ${WIN_X.toFixed(4)}, 1.0) * aroundBar * uMisc.y * haze(pb * 4.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- people near the camera: heads and shoulders as dark shapes with a rim of stage light ----
const CROWD_VS = /* glsl */ `
attribute vec4 aSeed;
uniform float uJump;
varying vec3 vN;
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  float ph = fract(uPhase + aSeed.x * 0.25);
  w.y += uJump * aSeed.y * sin(3.14159265 * ph) * sin(3.14159265 * ph);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const CROWD_FS = /* glsl */ `
uniform vec3 uStageW, uStageCol, uSignAvg, uBarW;
varying vec3 vN;
varying vec3 vW;
void main() {
  vec3 V = cameraPosition - vW;
  V = V / max(length(V), 1e-4);
  vec3 N = vN / max(length(vN), 1e-4);
  float rim = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 4.0) * smoothstep(0.0, 0.7, dot(N, uStageW));
  vec3 toBar = uBarW - vW;
  float db = length(toBar);
  float up = max(dot(N, toBar / max(db, 1e-4)), 0.0);
  vec3 col = vec3(0.0008) + uStageCol * rim * 0.35 + uSignAvg * up * up * 0.9 / (1.0 + db * db * 0.5);
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- soap bubbles drifting round the totem, and motes of dust in the light ----
const BUBBLE_VS = /* glsl */ `
attribute vec4 aSeed;     // home x, y, z in the box (0..1), size
uniform vec3 uBoxO, uBoxS;
uniform vec3 uDrift;
varying vec2 vQ;
varying float vFade;
varying float vSeed;
void main() {
  vec3 h = aSeed.xyz + uDrift * (0.6 + 0.4 * aSeed.w) + vec3(sin(uTime * 0.7 + aSeed.x * 40.0), sin(uTime * 0.5 + aSeed.y * 30.0), cos(uTime * 0.6 + aSeed.z * 20.0)) * 0.01;
  vec3 f = fract(h);
  // a bubble crossing the box's wrap is invisible there
  vFade = smoothstep(0.0, 0.1, f.x) * smoothstep(0.0, 0.1, 1.0 - f.x) * smoothstep(0.0, 0.1, f.y) * smoothstep(0.0, 0.1, 1.0 - f.y) * smoothstep(0.0, 0.1, f.z) * smoothstep(0.0, 0.1, 1.0 - f.z);
  vec3 wp = uBoxO + f * uBoxS;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float size = 0.035 + aSeed.w * 0.09;
  mv.xy += position.xy * size * 2.0;
  vQ = position.xy * 2.0;
  vSeed = aSeed.w;
  // nearer than 30 cm: fade (a bubble on the lens would fill the frame)
  vFade *= smoothstep(0.7, 1.6, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;
const BUBBLE_FS = /* glsl */ `
uniform vec3 uStageCol, uSignAvg;
uniform float uGain;
varying vec2 vQ;
varying float vFade;
varying float vSeed;
float sdown(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float film = smoothstep(0.62, 0.97, r) * sdown(0.97, 1.0, r);
  vec3 irid = 0.5 + 0.5 * cos(6.2831853 * (r * 1.6 + vSeed * 3.0 + vec3(0.0, 0.33, 0.67)));
  float hl1 = exp(-dot(vQ - vec2(-0.38, 0.42), vQ - vec2(-0.38, 0.42)) * 60.0);
  float hl2 = exp(-dot(vQ - vec2(0.33, -0.36), vQ - vec2(0.33, -0.36)) * 120.0);
  vec3 col = (irid * 0.5 + 0.5) * film * (uStageCol * 0.12 + uSignAvg * 0.3 + 0.006) + uSignAvg * hl1 * 1.4 + uStageCol * hl2 * 0.6;
  gl_FragColor = vec4(col * vFade * uGain, 1.0);
}
`;

const DUST_VS = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uBoxO, uBoxS, uDrift;
uniform mat4 uToBar;      // world -> the bar's frame
uniform float uPx;
varying vec3 vCol;
varying float vFade;
${LIGHT_GLSL}
void main() {
  vec3 f = fract(aSeed.xyz + uDrift * (0.5 + aSeed.w));
  vFade = smoothstep(0.0, 0.1, f.x) * smoothstep(0.0, 0.1, 1.0 - f.x) * smoothstep(0.0, 0.1, f.y) * smoothstep(0.0, 0.1, 1.0 - f.y) * smoothstep(0.0, 0.1, f.z) * smoothstep(0.0, 0.1, 1.0 - f.z);
  vec3 wp = uBoxO + f * uBoxS;
  vec3 lp = (uToBar * vec4(wp, 1.0)).xyz;
  vec2 q = vec2(clamp(lp.x, -${WIN_X.toFixed(3)}, ${WIN_X.toFixed(3)}), clamp(lp.y, -${WIN_Y.toFixed(4)}, ${WIN_Y.toFixed(4)}));
  float d = length(vec3(lp.xy - q, lp.z));
  vCol = barLight(lp.x, 0.6) * (1.2 / (1.0 + d * d * 6.0)) + 0.01;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float dist = max(-mv.z, 0.05);
  gl_PointSize = clamp(uPx * (0.004 + aSeed.w * 0.004) / dist, 1.0, 6.0);
  vFade *= smoothstep(0.25, 0.6, dist) * min(1.0, (uPx * (0.004 + aSeed.w * 0.004) / dist) / gl_PointSize);
  gl_Position = projectionMatrix * mv;
}
`;
const DUST_FS = /* glsl */ `
varying vec3 vCol;
varying float vFade;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vCol * vFade * (1.0 - r * 4.0), 1.0);
}
`;

// ---- the inside of the sign (the dive), drawn over everything ----
// Its own space: dots one unit apart along a row, the rows RY apart (as on the sign), the camera flying down
// -z. Every bar a "gate" (the sign's whole face as a wall of glass orbs, lit as the sign is lit) passes the
// camera, which flies through between the dots of the H; rows of bulbs line the floor and the ceiling. At the end a big glowing orb: inside it, the festival again.
const TUN_VS = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const TUN_FS = /* glsl */ `
uniform sampler2D uLed;
uniform vec3 uTP;          // the camera, tunnel space
uniform mat3 uTR;          // its axes: right, up, back
uniform vec4 uTC;          // tan(half fov), radians a pixel, chase phase, the whole overlay's fade (out at the exit)
uniform vec4 uPortal;      // the dot the camera dives into: centre (pixels), radius (pixels), on
uniform vec4 uExit;        // the orb it leaves by: z, radius, on, the glow of the dot it is in
uniform vec3 uSignCol;     // the colour of the dot the camera dives into
uniform vec3 uSignCol2;    // and a second colour of the palette, for every other row of bulbs
uniform vec3 uSignHot;     // the dot's own colour (not held down in luminance): the disc the dive opens
uniform float uOpen;       // how far the dot may have opened by the dive's own clock (a move's camera never runs it ahead)
uniform vec4 uField;       // my own exit and entrance: the dot's light (held down), how much of the frame it covers
uniform vec3 uFieldHot;    // and its heart, the dot's own colour
${SDOWN}

// inside the dot: a calm field of its colour, brighter towards the middle (the camera looks into its lens)
vec3 field() {
  vec2 q = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float r2 = dot(q, q);
  return uField.rgb * (0.5 + 0.3 * exp(-r2 * 2.5)) + uFieldHot * 0.22 * exp(-r2 * 6.0);
}

// one orb of radius rad at c: its emission seen along the ray (lit = its colour)
vec3 orb(vec3 ro, vec3 rd, vec3 c, float rad, vec3 lit, float pxw) {
  vec3 oc = c - ro;
  float t = dot(oc, rd);
  if (t < 0.05) return vec3(0.0);
  float d = length(oc - rd * t);
  float fw = max(pxw * t, 1e-4);
  float x = d / rad;
  float body = sdown(1.0 - fw / rad, 1.0 + fw / rad, x);
  float z = sqrt(max(0.0, 1.0 - x * x));
  float on = max(lit.r, max(lit.g, lit.b));
  vec3 glass = vec3(0.012, 0.014, 0.02) + uSignCol * 0.03;
  vec3 hot = lit * (0.45 + 0.85 * z * z) + vec3(on) * 0.35 * pow(z, 12.0);
  vec3 rim = (lit * 0.6 + uSignCol * 0.05 + 0.02) * pow(max(1.0 - z, 0.0), 3.0);
  float spec = exp(-dot(vec2(x * 0.7 + 0.35, z - 0.75), vec2(x * 0.7 + 0.35, z - 0.75)) * 30.0);
  vec3 inside = mix(glass, hot, step(0.02, on)) + rim + vec3(spec) * (0.08 + on * 0.25);
  vec3 halo = lit * 0.9 * exp(-sq(max(x - 1.0, 0.0) * 2.2)) * (1.0 - body);
  return inside * body + halo;
}

void main() {
  // no inside of the sign is drawn (only my own move's light): the field alone, over the totem
  if (uTC.w <= 0.0) { gl_FragColor = vec4(field(), 1.0) * uField.w; return; }
  vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 rd = uTR * vec3(ndc.x * uTC.x * uRes.x / uRes.y, ndc.y * uTC.x, -1.0);
  rd = rd / max(length(rd), 1e-4);
  vec3 ro = uTP;
  float pxw = uTC.y;
  vec3 col = vec3(0.0);     // what covers the festival (where alpha is 1)
  vec3 add = vec3(0.0);     // light that covers nothing: the glow round the exit orb and round the dot
  float alpha = 1.0;

  // the far glow down the tunnel and a faint haze in the sign's colour
  float ax = length(rd.xy);
  col += uSignCol * (0.015 + 0.3 * exp(-ax * ax * 60.0)) * 0.25;

  // ---- the exit orb ----
  float exitT = 1e9;
  if (uExit.x < 0.0) {
    vec3 ce = vec3(0.0, ${(-0.5 * RY).toFixed(4)}, uExit.x);
    vec3 oc = ce - ro;
    float tca = dot(oc, rd);
    float d2 = dot(oc, oc) - tca * tca;
    float R = uExit.y;
    if (dot(oc, oc) < R * R) { alpha = 1.0 - uExit.z; exitT = 0.0; }
    else if (tca > 0.0) {
      float d = sqrt(max(d2, 0.0));
      float x = d / R;
      float fw = pxw * tca / R;
      float disc = sdown(1.0 - fw, 1.0 + fw, x);
      float z = sqrt(max(0.0, 1.0 - x * x));
      // its middle shows through to the festival; its rim burns in the sign's colour
      alpha = 1.0 - disc * smoothstep(0.15, 0.85, z) * uExit.z;
      col += uSignCol * 1.1 * pow(max(1.0 - z, 0.0), 2.0) * disc;
      add += uSignCol * 0.35 * exp(-sq(max(x - 1.0, 0.0) * 4.0)) * (1.0 - disc);
      if (disc > 0.5) exitT = tca - R * z;
    }
  }

  // ---- gates: the sign's face as orbs, every 32 units ----
  float k0 = floor(-ro.z / 32.0) + 1.0;
  for (int k = 0; k < 4; k++) {
    float gz = -(k0 + float(k)) * 32.0;
    if (gz < -100.0) break;
    float t = (gz - ro.z) / min(rd.z, -1e-4);
    if (t <= 0.0 || t > exitT) continue;
    vec3 h = ro + rd * t;
    float fog = exp(-t * 0.012);
    float c0 = floor(h.x + ${((COLS - 1) / 2).toFixed(1)}), r0 = floor(3.0 - h.y / ${RY.toFixed(4)});
    for (int j = 0; j < 4; j++) {
      float c = c0 + float(j / 2), r = r0 + float(j - (j / 2) * 2);
      if (c < 0.0 || c > ${COLS - 1}.0 || r < 0.0 || r > ${ROWS - 1}.0) continue;
      vec3 lit = texelFetch(uLed, ivec2(int(c), int(r)), 0).rgb;
      lit *= min(1.0, 0.42 / max(luma(lit), 1e-3));     // a white orb no brighter than a coloured one: no wash of white
      col += orb(ro, rd, vec3(c - ${((COLS - 1) / 2).toFixed(1)}, (3.0 - r) * ${RY.toFixed(4)}, gz), 0.32, lit, pxw) * fog;
    }
  }

  // ---- rows of bulbs on the floor and the ceiling, a chase running down them on the beat ----
  float ys = rd.y < 0.0 ? ${(-3 * RY - 1.5).toFixed(3)} : ${(3 * RY + 1.0).toFixed(3)};
  float tp = (ys - ro.y) / (abs(rd.y) > 1e-4 ? rd.y : 1e-4);
  if (tp > 0.0 && tp < exitT) {
    vec3 h = ro + rd * tp;
    float si = clamp(floor(h.x / 2.0 + 0.5), -12.0, 12.0);
    float qi = floor(h.z / 1.5 + 0.5);
    float fog = exp(-tp * 0.016) * sdown(96.0, 110.0, -h.z);
    for (int j = -1; j <= 1; j++) {
      float q = qi + float(j);
      vec3 c = vec3(si * 2.0, ys, q * 1.5);
      float chase = fract(q / 8.0 + uTC.z);                    // period 8 bulbs: divides the beat's wrap
      float on = 0.08 + 0.62 * sdown(0.0, 0.25, chase) + 0.2 * sdown(0.0, 0.5, abs(si) / 12.0);
      vec3 lit = (mod(si, 2.0) < 0.5 ? uSignCol : uSignCol2) * on;
      col += orb(ro, rd, c, 0.34, lit, pxw) * fog;
    }
  }

  // ---- the dot the camera dives into: a disc of light opening into all this ----
  if (uPortal.w > 0.5) {
    float R = max(uPortal.z, 1.0);                       // a pixel at least: the edges below must rise
    float dpx = length(gl_FragCoord.xy - uPortal.xy);
    float m = sdown(R * 0.9, R, dpx);
    // small, the disc is the dot's own hot core (as the face draws it); bigger, it opens into the inside
    float mx = max(uSignHot.r, max(uSignHot.g, uSignHot.b));
    vec3 hot = mix(uSignHot, vec3(mx), 0.35 * smoothstep(0.3, 1.0, mx) * sdown(2.0, 14.0, R)) * mix(4.2, 1.3, smoothstep(2.0, 30.0, R)) * uExit.w;
    // lit as the face lights a dot: a dome, hotter in the middle, and its halo
    float lensP = sqrt(max(0.0, 1.0 - sq(dpx / R)));
    hot = hot * (0.3 + 0.7 * lensP * lensP) + uSignHot * mix(1.1, 0.35, smoothstep(2.0, 30.0, R)) * exp(-sq(dpx / R * ${CORE_R.toFixed(3)}) * 12.0);
    float open = min(smoothstep(14.0, 260.0, R), uOpen);
    vec3 inner = uSignCol * 1.2 * sdown(0.0, min(R * 0.3, 90.0), R - dpx) * (1.0 - smoothstep(300.0, 1400.0, R));
    col = mix(hot, col + inner, open);
    add = add * m + uSignCol * exp(-sq((dpx - R) / (R * 0.07 + 3.0))) * (1.0 - m) * 0.8 * open;
    alpha *= m;
  }
  vec4 o = vec4(col * alpha + add, alpha) * uTC.w;
  // my own move's light over the inside too (a change that came in the middle of a dive)
  if (uField.w > 0.0) o = mix(o, vec4(field(), 1.0), uField.w);
  gl_FragColor = o;
}
`;

// ---------------------------------------------------------------------------------------------------------
// Building the fur (once, from a fixed seed)
// ---------------------------------------------------------------------------------------------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface FurData { root: number[]; dir: number[]; p: number[]; q: number[] }
/** A kind of lock: its width at the root (m), crimp (a share of its length), crimp waves, length (times the place's). */
interface LockKind { kind: number; width: [number, number]; crimp: [number, number]; waves: [number, number]; len: [number, number]; spread: number }
const LOCK: LockKind = { kind: 0, width: [0.0075, 0.012], crimp: [0.05, 0.1], waves: [2.2, 3.6], len: [0.8, 1.05], spread: 0.75 };
const UNDER: LockKind = { kind: 1, width: [0.009, 0.014], crimp: [0.08, 0.15], waves: [2.5, 4.0], len: [0.35, 0.55], spread: 0.9 };
const STRAY: LockKind = { kind: 2, width: [0.0005, 0.0009], crimp: [0.07, 0.16], waves: [2.5, 4.0], len: [0.75, 1.3], spread: 1.1 };
// segments a ribbon: the locks', the stray fibres'
const LOCK_SEG = 16;
const STRAY_SEG = 12;

/** n locks of a kind rooted by `where` (a root and a normal), growing along normal + lean; spring class cls. */
function addLocks(fd: FurData, R: () => number, n: number, k: LockKind, cls: number, where: (p: THREE.Vector3, nrm: THREE.Vector3) => void,
  lean: (p: THREE.Vector3, out: THREE.Vector3) => void, len: [number, number]): void {
  const p = new THREE.Vector3(), nrm = new THREE.Vector3(), d = new THREE.Vector3(), b = new THREE.Vector3();
  const U = function (r: [number, number]): number { return r[0] + (r[1] - r[0]) * R(); };
  for (let i = 0; i < n; i++) {
    where(p, nrm);
    lean(p, b);
    d.set(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(k.spread).add(nrm).add(b).normalize();
    let L = (len[0] + (len[1] - len[0]) * Math.pow(R(), 0.8)) * U(k.len);
    if (k.kind === 0 && R() < 0.06) L *= 1.35;   // a few long locks
    fd.root.push(p.x, p.y, p.z);
    fd.dir.push(d.x, d.y, d.z);
    fd.p.push(L, R(), U(k.crimp), U(k.width));
    fd.q.push(U(k.waves), cls, 0.75 + 0.5 * R(), k.kind);
  }
}

/** The fur as three sets of the same places: the locks, the short locks under them, the stray fibres. */
function furData(k: LockKind, scale: number): FurData {
  const R = rng(20261121 + k.kind * 7919);
  const fd: FurData = { root: [], dir: [], p: [], q: [] };
  const U01 = function (a: number, b: number): number { return a + (b - a) * R(); };
  const n = function (x: number): number { return Math.round(x * scale); };
  // the fur round the bar, as long against it as in his photos (about a tenth of a side's length); shorter on the
  // frame round the dots
  const L: [number, number] = [0.055, 0.13];
  const LF: [number, number] = [0.036, 0.09];
  // the bar's coat: every face of it outside the dots (the top, the bottom, the two ends, and on each side the frame
  // round the dots, started 11 mm out from them so that none of it grows out of the window of dots), as thick on each
  // as on the top (the frame thicker, as on the real sign). Every root leans out over each edge of the bar it is near
  // (as faux fur lies where it is wrapped round a bar), the more the nearer: right at an edge half way round it. So
  // where two faces meet the fur fans round the edge, where three meet it stands out in every direction of the
  // corner, and the frame's fur (all of it near an edge of the bar) is combed away from the dots.
  const MARGIN_FUR = 0.011;
  const FRAME_X = WIN_X + MARGIN_FUR, FRAME_Y = WIN_Y + MARGIN_FUR;
  const COAT = 1000 / (2 * BAR_X * -BAR_BACK);                       // locks a square metre of the coat
  const FRAME = 560 / (2 * BAR_X * (BAR_Y - FRAME_Y));                // ... and of the frame round the dots
  // an edge's pull on a root (a tangent of lean) by its distance from it: 1 at the edge, COMB from COMB_NEAR in, none
  // past COMB_FAR. A root leans by the near edge's pull less the opposite one's, so where the two are as near (the
  // middle of the bar's depth) it stands straight, and the pile never parts there in a bald line
  const COMB = 0.55, COMB_NEAR = 0.025, COMB_FAR = 0.06;
  const half = [BAR_X, BAR_Y, -BAR_BACK / 2], mid = [0, 0, BAR_BACK / 2];
  const ss = THREE.MathUtils.smoothstep;
  const pull = function (e: number): number { return COMB * (1 - ss(e, COMB_NEAR, COMB_FAR)) + (1 - COMB) * (1 - ss(e, 0, COMB_NEAR)); };
  const comb = function (axis: number) {
    return function (p: THREE.Vector3, o: THREE.Vector3): void {
      o.set(0, 0, 0);
      for (let a = 0; a < 3; a++) {
        if (a === axis) continue;
        const r = p.getComponent(a) - mid[a];
        o.setComponent(a, Math.sign(r) * (pull(half[a] - Math.abs(r)) - pull(half[a] + Math.abs(r))));
      }
    };
  };
  // the cover is gathered where it is sewn shut round the bar's ends, so it is thicker there (his photos: the ends
  // are round puffs): GATHER times the coat at an end, easing to the coat's own GATHER_W in. A root's place along the
  // bar is drawn by that density (by rejection, a fixed sequence from the seed); a stretch has its mean of it.
  const GATHER = 1.5, GATHER_W = 0.06;
  const gather = function (x: number): number { return 1 + (GATHER - 1) * (1 - ss(BAR_X - Math.abs(x), 0, GATHER_W)); };
  const along = function (lo: number, hi: number): number {
    for (;;) { const x = U01(lo, hi); if (R() * GATHER <= gather(x)) return x; }
  };
  const gathered = function (lo: number, hi: number): number {
    let m = 0;
    for (let i = 0; i < 256; i++) m += gather(lo + (hi - lo) * (i + 0.5) / 256) / 256;
    return m * (hi - lo);
  };
  for (const sy of [1, -1]) {
    addLocks(fd, R, n(COAT * gathered(-BAR_X, BAR_X) * -BAR_BACK), k, 0, function (p, q) { p.set(along(-BAR_X, BAR_X), sy * BAR_Y, U01(BAR_BACK, 0)); q.set(0, sy, 0); }, comb(1), L);
  }
  for (const sx of [1, -1]) {
    addLocks(fd, R, n(COAT * GATHER * 2 * BAR_Y * -BAR_BACK), k, 0, function (p, q) { p.set(sx * BAR_X, U01(-BAR_Y, BAR_Y), U01(BAR_BACK, 0)); q.set(sx, 0, 0); }, comb(0), L);
  }
  for (const [z, sz] of [[0.002, 1], [BAR_BACK - 0.002, -1]]) {
    for (const sy of [1, -1]) {
      addLocks(fd, R, n(FRAME * gathered(-BAR_X, BAR_X) * (BAR_Y - FRAME_Y)), k, 0, function (p, q) { p.set(along(-BAR_X, BAR_X), sy * U01(FRAME_Y, BAR_Y), z); q.set(0, 0, sz); }, comb(2), LF);
    }
    for (const sx of [1, -1]) {
      addLocks(fd, R, n(FRAME * gathered(FRAME_X, BAR_X) * 2 * FRAME_Y), k, 0, function (p, q) { p.set(sx * along(FRAME_X, BAR_X), U01(-FRAME_Y, FRAME_Y), z); q.set(0, 0, sz); }, comb(2), LF);
    }
  }
  // the pole's fur, hanging down from under the bar (the pole runs on up between the two faces: no fur there)
  addLocks(fd, R, n(1500), k, 1, function (p, q) {
    const a = R() * Math.PI * 2;
    const y = U01(FUR_POLE_LOW, -BAR_Y);
    q.set(Math.cos(a), 0, Math.sin(a));
    p.set(q.x * POLE_R, y, POLE_Z + q.z * POLE_R);
  }, function (p, o) { o.set(0, -0.9 - 0.4 * Math.max(0, -p.y - 0.4), 0); }, [0.1, 0.2]);
  // the tuft on top
  addLocks(fd, R, n(380), k, 1, function (p, q) {
    const a = R() * Math.PI * 2;
    q.set(Math.cos(a), 0, Math.sin(a));
    p.set(q.x * POLE_R * 0.9, U01(BAR_Y, POLE_TOP), POLE_Z + q.z * POLE_R * 0.9);
  }, function (_p, o) { o.set(0, 1.8, 0); }, [0.1, 0.2]);
  return fd;
}

/** One instanced ribbon a lock: SEG segments, s 0..1 along, side -1 / +1. */
function furGeometry(fds: FurData[], seg: number): THREE.InstancedBufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) { const s = i / seg; pos.push(s, -1, 0, s, 1, 0); }
  for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const cat = function (key: keyof FurData): Float32Array {
    const out: number[] = [];
    for (const fd of fds) for (const x of fd[key]) out.push(x);
    return new Float32Array(out);
  };
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.setAttribute('aRoot', new THREE.InstancedBufferAttribute(cat('root'), 3));
  g.setAttribute('aDir', new THREE.InstancedBufferAttribute(cat('dir'), 3));
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(cat('p'), 4));
  g.setAttribute('aQ', new THREE.InstancedBufferAttribute(cat('q'), 4));
  g.instanceCount = g.getAttribute('aP').count;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.2, 0), 2.0);
  return g;
}

// ---------------------------------------------------------------------------------------------------------
// The fur's motion: two damped springs (the bar's fur; the long locks of the pole and the tuft), each answering the
// apparent gravity in the bar's frame. The answer is the response of the spring to the bar's motion over the last
// RESP_N steps (its impulse response, a known kernel, against the motion's samples): a pure function of the frame.
// A second stage (the first's answer driving the same spring again) is the tips' half: later than the roots'.
// ---------------------------------------------------------------------------------------------------------

export const FUR_SPRINGS = [{ hz: 5.0, zeta: 0.45 }, { hz: 2.6, zeta: 0.35 }];
export const RESP_DT = 1 / 120;          // the motion's samples, seconds apart
export const RESP_N = 192;               // 1.6 s of them: past that every spring's answer to a jolt is under 1% of it
const GRAV = 9.81;
const DRAG = 10;                        // the air's drag on the fur: m/s² for each m/s of the bar's speed (a fluffy lock falls at about 1 m/s)

/** The share of the motion i steps ago in each spring's answer now: stage 1 (the roots' half) and 2 (the tips'). */
export function springKernels(hz: number, zeta: number): [Float64Array, Float64Array] {
  const w = 2 * Math.PI * hz, wd = w * Math.sqrt(1 - zeta * zeta);
  const k1 = new Float64Array(RESP_N), k2 = new Float64Array(RESP_N);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < RESP_N; i++) { const t = i * RESP_DT; k1[i] = Math.exp(-zeta * w * t) * Math.sin(wd * t); s1 += k1[i]; }
  for (let i = 0; i < RESP_N; i++) k1[i] /= s1;
  for (let i = 0; i < RESP_N; i++) { let a = 0; for (let j = 0; j <= i; j++) a += k1[j] * k1[i - j]; k2[i] = a; s2 += a; }
  for (let i = 0; i < RESP_N; i++) k2[i] /= s2;
  return [k1, k2];
}
const KERNELS = FUR_SPRINGS.map(function (sp) { return springKernels(sp.hz, sp.zeta); });

/** The totem in the hand at the page's time t and the music's beat: sways slowly, rocks two beats a swing and bobs on
 *  the beat as hard as the music goes (a pure function: the fur's springs read its past from it). */
export function totemPose(t: number, beat: number, calm: number, inten: number, e: THREE.Euler, q: THREE.Quaternion, p: THREE.Vector3): void {
  const peak = 1 - calm;
  const phase = beat - Math.floor(beat);
  const sway = 0.065 + 0.05 * calm;
  const roll = sway * (Math.sin(t * 0.83) * 0.65 + Math.sin(t * 2.03 + 1.3) * 0.35)
    + 0.045 * peak * inten * Math.cos(Math.PI * beat);                       // rocks side to side, two beats a swing
  const yaw = BASE_YAW + 0.09 * Math.sin(t * 0.37 + 0.4) + 0.04 * Math.sin(t * 1.1);
  const pitch = BASE_PITCH + 0.035 * Math.sin(t * 0.61 + 2.0) + 0.03 * peak * inten * bobShape(phase);
  const bob = 0.045 * peak * Math.min(1, inten) * bobShape(phase);
  e.set(pitch, yaw, roll, 'YXZ');
  q.setFromEuler(e);
  p.set(0, GRIP_Y, POLE_Z).applyQuaternion(q);
  p.set(PIVOT.x - p.x, PIVOT.y - p.y + bob, PIVOT.z - p.z);
}

/** What the totem's motion was at the samples of the last RESP_N steps; out: the springs' answers (see FUR_GLSL). */
export class FurMotion {
  readonly b1 = [new THREE.Vector3(), new THREE.Vector3()];
  readonly b2 = [new THREE.Vector3(), new THREE.Vector3()];
  readonly w1 = [new THREE.Vector3(), new THREE.Vector3()];
  readonly w2 = [new THREE.Vector3(), new THREE.Vector3()];
  private hp = new Float64Array((RESP_N + 2) * 3);
  private hq = new Float64Array((RESP_N + 2) * 4);
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private qc = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private v = new THREE.Vector3();
  private acc = new Float64Array(24);

  /** pose(t, beat, out q, out p): the totem's pose; sampled at now and every RESP_DT back (beats at the tempo). */
  answer(t: number, beat: number, bpm: number, pose: (t: number, beat: number, e: THREE.Euler, q: THREE.Quaternion, p: THREE.Vector3) => void): void {
    const N = RESP_N, D = RESP_DT, hp = this.hp, hq = this.hq, acc = this.acc;
    const bps = bpm / 60;
    for (let i = 0; i < N + 2; i++) {
      const back = (i - 1) * D;
      pose(t - back, beat - back * bps, this.e, this.q, this.p);
      hp[i * 3] = this.p.x; hp[i * 3 + 1] = this.p.y; hp[i * 3 + 2] = this.p.z;
      hq[i * 4] = this.q.x; hq[i * 4 + 1] = this.q.y; hq[i * 4 + 2] = this.q.z; hq[i * 4 + 3] = this.q.w;
    }
    acc.fill(0);
    let wlx = 0, wly = 0, wlz = 0;
    for (let i = 0; i <= N; i++) {
      // the turn over the half step after moment i (i + 1 is earlier): the body's angular velocity
      const a = (i + 1) * 4, b = i * 4;
      // dq = conj(q[i+1]) * q[i]
      const ax = -hq[a], ay = -hq[a + 1], az = -hq[a + 2], aw = hq[a + 3];
      const bx = hq[b], by = hq[b + 1], bz = hq[b + 2], bw = hq[b + 3];
      let dx = aw * bx + ax * bw + ay * bz - az * by;
      let dy = aw * by - ax * bz + ay * bw + az * bx;
      let dz = aw * bz + ax * by - ay * bx + az * bw;
      const dw = aw * bw - ax * bx - ay * by - az * bz;
      if (dw < 0) { dx = -dx; dy = -dy; dz = -dz; }
      const wex = 2 * dx / D, wey = 2 * dy / D, wez = 2 * dz / D;
      if (i >= 1) {
        // moment i (i - 1 steps back): the bar's acceleration and speed (central differences), the apparent gravity
        // in its own frame, in g; and its angular acceleration (later half step less earlier), in g a metre
        const j = i * 3, jn = (i - 1) * 3, jp = (i + 1) * 3;
        const accX = (hp[jn] + hp[jp] - 2 * hp[j]) / (D * D), accY = (hp[jn + 1] + hp[jp + 1] - 2 * hp[j + 1]) / (D * D), accZ = (hp[jn + 2] + hp[jp + 2] - 2 * hp[j + 2]) / (D * D);
        const velX = (hp[jn] - hp[jp]) / (2 * D), velY = (hp[jn + 1] - hp[jp + 1]) / (2 * D), velZ = (hp[jn + 2] - hp[jp + 2]) / (2 * D);
        this.qc.set(-hq[b], -hq[b + 1], -hq[b + 2], hq[b + 3]);
        this.v.set(-accX - DRAG * velX, -GRAV - accY - DRAG * velY, -accZ - DRAG * velZ).applyQuaternion(this.qc).multiplyScalar(1 / GRAV);
        const alx = (wlx - wex) / D / GRAV, aly = (wly - wey) / D / GRAV, alz = (wlz - wez) / D / GRAV;
        for (let c = 0; c < 2; c++) {
          const k1 = KERNELS[c][0][i - 1], k2 = KERNELS[c][1][i - 1], o = c * 12;
          acc[o] += k1 * this.v.x; acc[o + 1] += k1 * this.v.y; acc[o + 2] += k1 * this.v.z;
          acc[o + 3] += k2 * this.v.x; acc[o + 4] += k2 * this.v.y; acc[o + 5] += k2 * this.v.z;
          acc[o + 6] += k1 * alx; acc[o + 7] += k1 * aly; acc[o + 8] += k1 * alz;
          acc[o + 9] += k2 * alx; acc[o + 10] += k2 * aly; acc[o + 11] += k2 * alz;
        }
      }
      wlx = wex; wly = wey; wlz = wez;
    }
    for (let c = 0; c < 2; c++) {
      const o = c * 12;
      this.b1[c].set(acc[o], acc[o + 1], acc[o + 2]);
      this.b2[c].set(acc[o + 3], acc[o + 4], acc[o + 5]);
      this.w1[c].set(acc[o + 6], acc[o + 7], acc[o + 8]);
      this.w2[c].set(acc[o + 9], acc[o + 10], acc[o + 11]);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// The ways the sign says it
// ---------------------------------------------------------------------------------------------------------

export const WAY = {
  SLAM: 0, SCROLL: 1, ONE_BY_ONE: 2, CYCLE: 3, TYPE: 4, FLASHY: 5, LOGO: 6,
  SCROLL_SLOW: 7, BREATHE: 8, CYCLE_SLOW: 9, TYPE_SLOW: 10, DIVE: 11,
} as const;
export const WAY_NAMES = ['slam', 'scroll', 'one by one', 'colour cycle', 'typing', 'flashy', 'logo in dots',
  'slow scroll', 'breathe', 'slow cycle', 'slow typing', 'dive'];
const PEAK_WAYS = [WAY.SLAM, WAY.SCROLL, WAY.CYCLE, WAY.ONE_BY_ONE, WAY.LOGO, WAY.TYPE, WAY.FLASHY];
const BREAK_WAYS = [WAY.SCROLL_SLOW, WAY.BREATHE, WAY.CYCLE_SLOW, WAY.TYPE_SLOW];


/** The figures the sign plays without a word, in a phrase's last bar. */
export const FIG = { NONE: 0, INVADERS: 1, CRABS: 2, COUNTDOWN: 3, STARS: 4 } as const;
export const FIG_NAMES = ['none', 'invaders', 'invaders (crabs)', 'countdown', 'starfield'];
const FIG_FROM = 12;   // the figure's bar: the phrase's last
export const COUNT_X = Math.floor((COLS - 8) / 2);   // the countdown's number, between the two counters (x 1 and COLS - 24)

function loopPhrase(variant: number): number { return ((Math.floor(variant) % 4) + 4) % 4; }

/**
 * The way the sign says APHEX in a phrase (variant), in the peak or in a breakdown. A loop is four phrases:
 * three ways in turn (each ending in a figure), then the slam after the countdown, which is the dive's phrase.
 */
export function wayFor(variant: number, calm: boolean): number {
  const v = Math.floor(variant);
  if (calm) return BREAK_WAYS[((v % BREAK_WAYS.length) + BREAK_WAYS.length) % BREAK_WAYS.length];
  const lp = loopPhrase(v);
  if (lp === 3) return WAY.SLAM;
  const i = Math.floor(v / 4) * 3 + lp;
  return PEAK_WAYS[((i % PEAK_WAYS.length) + PEAK_WAYS.length) % PEAK_WAYS.length];
}

/** The figure in the phrase's last bar: the invaders twice, then the countdown to the next phrase's one. */
export function figureFor(variant: number, calm: boolean): number {
  const v = Math.floor(variant);
  if (calm) return v % 2 ? FIG.STARS : FIG.NONE;
  return LOOP_FIGS[loopPhrase(v)];
}
const LOOP_FIGS = [FIG.INVADERS, FIG.CRABS, FIG.COUNTDOWN, FIG.NONE];

/** The sign's colour in a phrase: a point on the palette's loop, kept off its palest colour (A). */
export function signHue(variant: number): number {
  const x = Math.floor(variant) * 0.382 + 0.07;
  return 0.25 + 0.6 * (x - Math.floor(x));
}

function hashN(i: number): number { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); }

// ---------------------------------------------------------------------------------------------------------
// Camera poses: where a fan stands, looking up at the totem (world: y up, the stage towards -z)
// ---------------------------------------------------------------------------------------------------------

interface Pose { eye: [number, number, number]; look: [number, number, number]; fov: number; roll: number; reveal: number }
// eye and look in the bar's own frame at rest (x along the bar, y up its face, z out of the dots; metres from the
// centre of the dots); reveal: metres the look drops while a figure plays and the word is off the bar, to bring
// the stage's logo into the picture
// (nearer than for a 2 m sign: a side is 1 m long, and fills as much of the picture as in his photos)
export const POSES: Pose[] = [
  { eye: [0.18, -0.58, 0.94], look: [0.0, -0.36, 0.0], fov: 72, roll: -8, reveal: 0.25 },     // close, from below (the photos)
  { eye: [0.65, -0.36, 2.16], look: [0.14, -0.54, -0.22], fov: 58, roll: 3, reveal: 0.0 },    // further back (the video)
  { eye: [-0.61, -0.4, 1.44], look: [-0.32, -0.47, -0.65], fov: 68, roll: 4, reveal: 0.22 },  // from the left
  { eye: [0.09, -0.68, 0.68], look: [0.0, -0.32, -0.07], fov: 72, roll: -5, reveal: 0.43 },   // right under it
];
const PIVOT = new THREE.Vector3(0, 2.05, 0);   // the hand that holds it (world)
const BASE_PITCH = 0.45;                       // the face is tipped down towards the crowd, as he holds it
const BASE_YAW = -0.25;                        // and turned a little, its right end nearer
const REST_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(BASE_PITCH, BASE_YAW, 0, 'YXZ'));
const REST_BAR = PIVOT.clone().sub(new THREE.Vector3(0, GRIP_Y, POLE_Z).applyQuaternion(REST_Q));

interface RigPose { eye: THREE.Vector3; look: THREE.Vector3; fov: number; roll: number; reveal: number }

/** Where the camera stands in a phrase: the three crowd views in turn (shifting each loop), right under it in the
 *  dive's phrase when there is no dive; near it in a breakdown. */
export function poseFor(variant: number, calm = false): Pose {
  const v = Math.floor(variant);
  if (calm) return POSES[((v % 2) + 2) % 2 === 0 ? 0 : 2];
  const lp = loopPhrase(v);
  if (lp === 3) return POSES[3];
  return POSES[(((lp + Math.floor(v / 4)) % 3) + 3) % 3];
}

const DIVE_EVERY = 4;       // phrases a loop: the last of them is the dive
const DIVE_BEATS = 16;

/** A dive starts on a phrase whose variant is the loop's last, when the kick is in. */
export function divesOn(variant: number): boolean {
  return ((Math.floor(variant) % DIVE_EVERY) + DIVE_EVERY) % DIVE_EVERY === DIVE_EVERY - 1;
}

// the dot a dive (the show's own, and its own exit and entrance) goes into: the H's crossbar of the slammed word,
// in the bar's middle
export const DOT_COL = 29;
export const DOT_ROW = 3;

// tunnel: dots a beat, where it starts, its gates and its exit orb
const TUN_SPEED = 8;
const EXIT_Z = -TUN_SPEED * 15;
const EXIT_R = 6;

/**
 * My own exit and entrance, as a share `m` (0..1) of the way into the dot: where its parts happen.
 * NEAR: metres from the face at m = 1 (the dot's lens then fills the frame from every pose: test);
 * TURN: the camera has turned square to the face by here; THIN: the fur is thinned by here (close up each strand
 * is huge); LIT: the dot is lit in the sign's colour by here; FIELD: the dot's light covers the frame over this span.
 */
export const INTO = { NEAR: 0.0012, TURN: 0.6, THIN: 0.2, LIT: 0.3, FIELD: [0.8, 0.98] } as const;

/** How far into the dot from an own move's fields: my exit, or my entrance played backwards; 0 when none plays. */
export function intoDot(f: Pick<Frame, 'own' | 'exit' | 'arrive'>): number {
  if (!f.own) return 0;
  const ex = fin(f.exit), x = clamp(ex > 0 ? ex : 1 - fin(f.arrive, 1), 0, 1);
  return x * x * (3 - 2 * x);
}

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
function smooth(a: number, b: number, x: number): number { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function fin(x: number, d = 0): number { return typeof x === 'number' && isFinite(x) ? x : d; }

// ---------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------

export class Sign extends Base {
  name = 'Sign';
  kind: Kind = 'both';
  bloom = 1.0;
  camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 420);
  // It leaves into a dot and comes out of one (the dive's two ends) at every moment it can: slowly at a breakdown,
  // in three beats at a return or a phrase, in the drop's one beat after the cut. The page fades between its
  // dot's calm field and the other show.
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };

  readonly pixels = new SignPixels();
  private ledTex: THREE.DataTexture;
  private lightData = new Float32Array(LIGHT_W * 2 * 4);
  private lightTex: THREE.DataTexture;
  private colLight = new Float32Array(COLS * 3);
  private kTight: Float32Array;
  private kWide: Float32Array;
  private logo = logoDots();

  // the world's parts
  private world = new THREE.Group();
  private totem = new THREE.Group();
  private dome: THREE.Mesh;
  private tunnel: THREE.Mesh;
  private furMat: THREE.ShaderMaterial;
  private fuzzMat: THREE.ShaderMaterial;
  private faceMat: THREE.ShaderMaterial;
  private bodyMat: THREE.ShaderMaterial;
  private pipeMat: THREE.ShaderMaterial;
  private cableMat: THREE.ShaderMaterial;
  private domeMat: THREE.ShaderMaterial;
  private crowdMat: THREE.ShaderMaterial;
  private bubbleMat: THREE.ShaderMaterial;
  private dustMat: THREE.ShaderMaterial;
  private tunMat: THREE.ShaderMaterial;

  // the fur's springs, answering the totem's motion (see FurMotion)
  private furMotion = new FurMotion();

  // uniforms of our own
  private u = {
    uLed: { value: null as THREE.Texture | null },
    uLight: { value: null as THREE.Texture | null },
    uDotGain: { value: 1 },
    uAmbF: { value: new THREE.Color() },
    uLedGain: { value: 1 },
    uB1: { value: this.furMotion.b1 },
    uB2: { value: this.furMotion.b2 },
    uW1: { value: this.furMotion.w1 },
    uW2: { value: this.furMotion.w2 },
    uSag: { value: FUR_SAG },
    uFuzz: { value: 0.25 },
    uCamL: { value: new THREE.Vector3() },
    uStageL: { value: new THREE.Vector3() },
    uFillL: { value: new THREE.Vector3() },
    uStageCol: { value: new THREE.Color() },
    uFillCol: { value: new THREE.Color() },
    uTint: { value: new THREE.Color(0.93, 0.9, 1.0) },
    uPx: { value: 1000 },
    uKeep: { value: 1 },
    uStageW: { value: new THREE.Vector3() },
    uSignAvg: { value: new THREE.Color() },
    uBarW: { value: new THREE.Vector3() },
    uBarUp: { value: new THREE.Vector3() },
    uBeamO: { value: [] as THREE.Vector3[] },
    uBeamD: { value: [] as THREE.Vector3[] },
    uBeamC: { value: [] as THREE.Color[] },
    uLaserO: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uLaserD: { value: [] as THREE.Vector3[] },
    uLaserCol: { value: new THREE.Color() },
    uHazeCol: { value: new THREE.Color() },
    uWashCol: { value: new THREE.Color() },
    uWallCol: { value: new THREE.Color() },
    uLogoCol: { value: new THREE.Color() },
    uStripCol: { value: new THREE.Color() },
    uBarA: { value: new THREE.Vector3() },
    uBarB: { value: new THREE.Vector3() },
    uStage: { value: new THREE.Vector4() },
    uMisc: { value: new THREE.Vector4() },
    uJump: { value: 0 },
    uBoxO: { value: new THREE.Vector3(-4.5, 1.6, -4.0) },
    uBoxS: { value: new THREE.Vector3(9.0, 5.0, 7.5) },
    uDrift: { value: new THREE.Vector3() },
    uGain: { value: 1 },
    uToBar: { value: new THREE.Matrix4() },
    uTP: { value: new THREE.Vector3() },
    uTR: { value: new THREE.Matrix3() },
    uTC: { value: new THREE.Vector4() },
    uPortal: { value: new THREE.Vector4() },
    uExit: { value: new THREE.Vector4() },
    uSignCol: { value: new THREE.Color() },
    uSignCol2: { value: new THREE.Color() },
    uSignHot: { value: new THREE.Color() },
    uOpen: { value: 0 },
    uField: { value: new THREE.Vector4() },
    uFieldHot: { value: new THREE.Color() },
  };
  private dustU = { uDrift: { value: new THREE.Vector3() } };

  // state
  private calm = 0;
  private flare = 0;
  private hue = 0;
  private diving = false;
  private diveStart = 0;      // the music's beat the dive began on
  private diveB = 0;          // beats into the dive, on the music's clock (glides over any step of the clock)
  private diveVariant = 0;
  private lastPhraseVar = -1;
  private from: RigPose = { eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60, roll: 0, reveal: 0 };
  private to: RigPose = { eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60, roll: 0, reveal: 0 };
  private cur: RigPose = { eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60, roll: 0, reveal: 0 };
  private dtC = 0;           // this frame's dt, clamped (for the glides outside update())
  private phraseNo = 0;      // phrases since the music's phrase origin
  private figWin = 0;         // 0..1: a figure plays and the word is off the bar (the camera shows the stage's logo)
  private transStart = -1e9;
  private entered = false;
  private enterBeat = 0;
  private lookS = new THREE.Vector3();
  private haveLook = false;
  // the dive's latched start, in the bar's frame
  private diveAlong = 2;
  private diveLat = new THREE.Vector3();
  private diveQ0 = new THREE.Quaternion();
  private diveFov0 = 60;
  private targetCol = DOT_COL;
  private targetRow = DOT_ROW;
  private diveHue = 0;
  // the usual camera (before my own move takes it into the dot): what a dive starts from
  private usualPos = new THREE.Vector3();
  private usualQ = new THREE.Quaternion();
  private usualFov = 60;
  private intoCol = new THREE.Color();      // the colour of the dot my own move goes into (this frame's)
  private signHot = new THREE.Color();      // the dive's dot colour, gliding with the palette (uSignHot unless a move)

  // temporaries
  private tq = new THREE.Quaternion();
  private te = new THREE.Euler();
  private tv = new THREE.Vector3();
  private tv2 = new THREE.Vector3();
  private tv3 = new THREE.Vector3();
  private tm = new THREE.Matrix4();
  private tm2 = new THREE.Matrix4();
  private tc = new THREE.Color();
  private tc2 = new THREE.Color();
  private tc3 = new THREE.Color();
  private paintCol = new THREE.Color();
  private gradBase = 0;
  private gradStep = 0;
  private flashW = 0;
  private bright = 1;
  private colors: Colors | null = null;
  private charFlash: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  private figureOn = false;
  private logoBoost = 0;

  constructor() {
    super();
    this.pixels.clear();
    this.ledTex = new THREE.DataTexture(this.pixels.data, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.ledTex.minFilter = THREE.NearestFilter;
    this.ledTex.magFilter = THREE.NearestFilter;
    this.ledTex.generateMipmaps = false;
    this.ledTex.needsUpdate = true;
    this.lightTex = new THREE.DataTexture(this.lightData, LIGHT_W, 2, THREE.RGBAFormat, THREE.FloatType);
    this.lightTex.minFilter = THREE.NearestFilter;
    this.lightTex.magFilter = THREE.NearestFilter;
    this.lightTex.generateMipmaps = false;
    this.lightTex.needsUpdate = true;
    this.u.uLed.value = this.ledTex;
    this.u.uLight.value = this.lightTex;
    this.kTight = gauss(2.2, 8);
    this.kWide = gauss(9, 30);
    for (let i = 0; i < N_BEAMS; i++) {
      this.u.uBeamO.value.push(new THREE.Vector3());
      this.u.uBeamD.value.push(new THREE.Vector3(0, 1, 0));
      this.u.uBeamC.value.push(new THREE.Color());
    }
    for (let i = 0; i < 2 * N_LASER; i++) this.u.uLaserD.value.push(new THREE.Vector3(0, 0, 1));

    const u = this.u;
    const mat = (vs: string, fs: string, extra: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial(Object.assign({ uniforms: Object.assign({}, U, u), vertexShader: GLSL_COMMON + vs, fragmentShader: GLSL_COMMON + fs }, extra));

    // ---- the festival ----
    this.domeMat = mat(DOME_VS, DOME_FS, { side: THREE.BackSide, depthWrite: false, depthTest: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), this.domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.world.add(this.dome);

    // ---- the totem ----
    this.faceMat = mat(FACE_VS, FACE_FS);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2 * WIN_X, 2 * WIN_Y), this.faceMat);
    face.position.z = 0.0006;
    this.totem.add(face);
    // the other side: the same panel turned round, so its text reads left to right from behind
    const back = new THREE.Mesh(face.geometry, this.faceMat);
    back.rotation.y = Math.PI;
    back.position.z = BAR_BACK - 0.0006;
    this.totem.add(back);
    this.bodyMat = mat(BODY_VS, BODY_FS);
    const body = new THREE.Mesh(new THREE.BoxGeometry(2 * BAR_X, 2 * BAR_Y, -BAR_BACK), this.bodyMat);
    body.position.z = BAR_BACK / 2;
    this.totem.add(body);
    this.furMat = mat(FUR_VS, FUR_FS, { alphaToCoverage: true, side: THREE.DoubleSide });
    const fur = new THREE.Mesh(furGeometry([furData(LOCK, 1), furData(UNDER, 0.8)], LOCK_SEG), this.furMat);
    fur.frustumCulled = false;
    this.totem.add(fur);
    // the stray fibres, after the locks, adding the light they cover
    this.fuzzMat = mat(FUR_VS, FUZZ_FS, { defines: { FUZZ: '' }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const fuzz = new THREE.Mesh(furGeometry([furData(STRAY, 2.2)], STRAY_SEG), this.fuzzMat);
    fuzz.frustumCulled = false;
    fuzz.renderOrder = 2;
    this.totem.add(fuzz);
    const poleCore = new THREE.Mesh(new THREE.CylinderGeometry(POLE_R * 0.9, POLE_R * 0.9, POLE_TOP - FUR_POLE_LOW, 10, 1, true), this.bodyMat);
    poleCore.position.set(0, (POLE_TOP + FUR_POLE_LOW) / 2, POLE_Z);
    this.totem.add(poleCore);
    this.pipeMat = mat(PIPE_VS, PIPE_FS, {});
    this.pipeMat.uniforms = Object.assign({}, this.pipeMat.uniforms, { uAlbedo: { value: 1 } });
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(POLE_R, POLE_R, PIPE_LEN, 24, 1, true), this.pipeMat);
    pipe.position.set(0, PIPE_TOP - PIPE_LEN / 2, POLE_Z);
    this.totem.add(pipe);
    this.cableMat = mat(PIPE_VS, PIPE_FS, {});
    this.cableMat.uniforms = Object.assign({}, this.cableMat.uniforms, { uAlbedo: { value: 0.35 } });
    const helix: THREE.Vector3[] = [];
    for (let i = 0; i <= 160; i++) {
      const y = CABLE_TOP - i * 0.02;
      const a = i * 0.02 / 0.42 * Math.PI * 2;
      helix.push(new THREE.Vector3(Math.cos(a) * CABLE_R, y, POLE_Z + Math.sin(a) * CABLE_R));
    }
    const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 320, CABLE_TUBE, 6, false), this.cableMat);
    this.totem.add(cable);
    this.world.add(this.totem);

    // ---- people near the camera ----
    this.crowdMat = mat(CROWD_VS, CROWD_FS, {});
    const headG = mergeHeads();
    const R = rng(7);
    const heads: THREE.Matrix4[] = [];
    for (let i = 0; i < 400 && heads.length < 140; i++) {
      const x = (R() - 0.5) * 22, z = 4.5 - R() * 24;
      if (Math.abs(x) < 0.9 && z > -1.2) continue;       // not where the camera and the totem's holder stand
      if (Math.hypot(x - 0.6, z - 2.6) < 1.0) continue;
      const s = 0.92 + R() * 0.16;
      heads.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 1.5 + R() * 0.25, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (R() - 0.5) * 1.2, 0)), new THREE.Vector3(s, s, s)));
    }
    const crowd = new THREE.InstancedMesh(headG, this.crowdMat, heads.length);
    const seeds = new Float32Array(heads.length * 4);
    heads.forEach(function (m, i) { crowd.setMatrixAt(i, m); seeds[i * 4] = R(); seeds[i * 4 + 1] = R() < 0.5 ? R() : 0; seeds[i * 4 + 2] = R(); seeds[i * 4 + 3] = R(); });
    headG.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    crowd.frustumCulled = false;
    this.world.add(crowd);

    // ---- bubbles and dust ----
    this.bubbleMat = mat(BUBBLE_VS, BUBBLE_FS, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const bq = new THREE.InstancedBufferGeometry();
    bq.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    bq.setIndex([0, 1, 2, 0, 2, 3]);
    const NB = 18;
    const bs = new Float32Array(NB * 4);
    for (let i = 0; i < NB * 4; i++) bs[i] = R();
    bq.setAttribute('aSeed', new THREE.InstancedBufferAttribute(bs, 4));
    bq.instanceCount = NB;
    const bubbles = new THREE.Mesh(bq, this.bubbleMat);
    bubbles.frustumCulled = false;
    bubbles.renderOrder = 5;
    this.world.add(bubbles);
    this.dustMat = mat(DUST_VS, DUST_FS, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.dustMat.uniforms = Object.assign({}, this.dustMat.uniforms, this.dustU, {
      uBoxO: { value: new THREE.Vector3(-2.2, 2.4, -1.6) }, uBoxS: { value: new THREE.Vector3(4.4, 2.6, 3.4) },
    });
    const ND = 700;
    const dg = new THREE.BufferGeometry();
    const dpos = new Float32Array(ND * 3);
    const ds = new Float32Array(ND * 4);
    for (let i = 0; i < ND * 4; i++) ds[i] = R();
    dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    dg.setAttribute('aSeed', new THREE.BufferAttribute(ds, 4));
    const dust = new THREE.Points(dg, this.dustMat);
    dust.frustumCulled = false;
    dust.renderOrder = 6;
    this.world.add(dust);
    this.scene.add(this.world);

    // ---- the inside of the sign ----
    this.tunMat = mat(TUN_VS, TUN_FS, {
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.tunnel = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.tunMat);
    this.tunnel.frustumCulled = false;
    this.tunnel.renderOrder = 100;
    this.tunnelOn(false);
    this.scene.add(this.tunnel);
  }

  enter(): void {
    this.entered = false;
    this.diving = false;
    this.tunnelOn(false);
    this.world.visible = true;
    this.haveLook = false;
    this.calm = 0;
    this.flare = 0;
    this.lastPhraseVar = -1;
    this.logoBoost = 0;
    this.figWin = 0;
  }

  resize(w: number, h: number): void {
    if (w > 0 && h > 0 && isFinite(w) && isFinite(h)) super.resize(w, h);
  }

  /** The inside of the sign is drawn (a dive) or not. The mesh stays in the scene with nothing to draw, so its
   *  program is built with the scene's first frame and not in the middle of the first dive. */
  tunnelOn(on: boolean): void {
    this.tunnel.geometry.setDrawRange(0, on ? Infinity : 0);
    this.tunnelShown = on;
  }
  tunnelShown = false;

  // ---------------------------------------------------------------------------------------------------
  update(f: Frame): void {
    const a = f.audio;
    const dt = clamp(fin(f.dt), 0, 0.1);
    this.dtC = dt;
    const bpm = fin(a.bpm) > 0 ? a.bpm : 0;
    const beatPos = fin(a.beatPos);
    const phase = clamp(fin(a.beatPhase), 0, 1);
    const inten = clamp(fin(a.intensity, 0.6), 0, 1.2);
    const kick = clamp(fin(a.kick), 0, 1.5);
    const bass = clamp(fin(a.bass), 0, 2);
    const time = fin(a.time, fin(f.t));   // the page's clock: slow sways look the same whenever the scene began
    this.colors = f.colors;
    const variant = Math.floor(fin(f.variant));
    const relInt = Math.floor(fin(a.beatIndex));
    const pb = (((relInt % 16) + 16) % 16) + phase;   // beat in the phrase, on the music's clock
    this.phraseNo = Math.floor(relInt / 16);
    // my own exit or entrance: how far into the dot (0 while none plays: then nothing below differs)
    const m = intoDot(f);

    if (!this.entered) {
      this.entered = true;
      this.enterBeat = beatPos;
      this.calm = a.breakdown ? 1 : 0;
      this.setPose(this.from, poseFor(variant, a.breakdown));
      this.setPose(this.to, poseFor(variant, a.breakdown));
      this.copyPose(this.cur, this.to);
      this.transStart = -1e9;
      this.lastPhraseVar = variant;
    }
    this.calm += ((a.breakdown ? 1 : 0) - this.calm) * (1 - Math.exp(-dt * 1.1));
    const calm = this.calm;
    const peak = 1 - calm;

    // ---- the phrase: a new look, or the dive ----
    if (a.onPhrase && !this.diving && variant !== this.lastPhraseVar) {
      this.lastPhraseVar = variant;
      if (divesOn(variant) && !a.breakdown && inten > 0.3 && beatPos - this.enterBeat >= 8) this.startDive(beatPos - phase, variant);
      else {
        this.copyPose(this.from, this.cur);
        this.setPose(this.to, poseFor(variant, a.breakdown));
        this.transStart = beatPos - phase;
      }
    }

    // ---- the dive's clock: the music's, gliding over any step of it, never backwards ----
    let b = 0;
    if (this.diving) {
      const target = beatPos - this.diveStart;
      let nb = this.diveB + dt * bpm / 60;
      nb += (target - nb) * (1 - Math.exp(-dt * 4));
      this.diveB = Math.min(DIVE_BEATS, Math.max(this.diveB, nb));   // it rests at its end...
      b = this.diveB;
      // ...until the MUSIC's phrase has turned (the variant has moved on); a stall that skipped the phrase: a beat later
      if ((b >= DIVE_BEATS && variant !== this.diveVariant) || target >= DIVE_BEATS + 1) this.endDive(beatPos, variant, a.breakdown);
    }

    // ---- what the sign says ----
    const wayVariant = this.diving ? (b < 12 ? this.diveVariant : this.diveVariant + 1) : variant;
    const way = this.diving && b < 12 ? WAY.DIVE : wayFor(wayVariant, a.breakdown);
    const fig = this.diving ? FIG.NONE : figureFor(variant, a.breakdown);
    // the figure's bar: the look eases down to the stage over the beat before it and back up over its last beat
    this.figWin = fig !== FIG.NONE ? smooth(FIG_FROM - 1, FIG_FROM, pb) * (1 - smooth(15, 16, pb)) : 0;
    this.hue = signHue(wayVariant);
    // coming out of the dive the next way is drawn whole (at its phrase's beat 6): typing must not be deleting
    const pbDraw = this.diving && b >= 12 ? 6 + phase : pb;
    this.drawSign(way, fig, a, WORDS[((wayVariant % WORDS.length) + WORDS.length) % WORDS.length], pbDraw, beatPos, phase, kick, inten, bass);
    // the colour my own move dives into: the phrase's own colour, crossfaded from the last phrase's over the first
    // beat of each (a function of the frame alone; no breakdown flag or dive step moves it)
    this.ledColor(signHue(variant - 1), this.tc);
    this.ledColor(signHue(variant), this.intoCol).lerp(this.tc, 1 - smooth(0, 1, pb));
    if (m > 0) {
      // the dot it goes into lights up in the sign's colour as the camera comes for it, whatever the way showed
      // there, and settles to the field's brightness as its lens fills the frame
      const k = smooth(0, INTO.LIT, m), g = 1 - 0.45 * smooth(0.5, INTO.FIELD[0], m);   // (as the portal's disc, below)
      const d = this.pixels.data, o = (DOT_ROW * COLS + DOT_COL) * 4, c = this.intoCol;
      d[o] += (c.r * g - d[o]) * k; d[o + 1] += (c.g * g - d[o + 1]) * k; d[o + 2] += (c.b * g - d[o + 2]) * k;
    }
    this.ledTex.needsUpdate = true;
    this.computeLight();

    // ---- the totem in the hand, and the fur's springs answering its motion: both functions of the frame ----
    this.poseCalm = calm;
    this.poseInten = inten;
    this.totemAt(time, beatPos, this.te, this.totem.quaternion, this.totem.position);
    this.totem.updateMatrixWorld(true);
    this.invQ.copy(this.totem.quaternion).invert();
    this.furMotion.answer(time, beatPos, bpm, this.totemAt);

    // ---- the camera ----
    this.placeCamera(b, beatPos, phase, inten, calm, time, m);

    // ---- light and colour ----
    this.flare = Math.max(this.flare * Math.exp(-dt * 7), kick * inten, clamp(fin(a.dropFlash), 0, 1));
    this.u.uLedGain.value = (4.4 + 3.6 * this.flare * peak + 0.8 * bass * peak) * (0.75 + 0.25 * peak) + 0.6 * calm * (0.5 + 0.5 * Math.sin(time * 0.9));
    this.u.uDotGain.value = 1.0 + 0.25 * this.flare * peak;
    this.festival(a, beatPos, pb, phase, inten, kick, calm, time, f);
    this.u.uCamL.value.copy(this.camera.position);
    this.tm.copy(this.totem.matrixWorld).invert();
    this.u.uCamL.value.applyMatrix4(this.tm);
    this.u.uToBar.value.copy(this.tm);
    this.u.uStageL.value.copy(this.u.uStageW.value).applyQuaternion(this.invQ);
    this.u.uFillL.value.set(0, -0.8, 0.6).normalize().applyQuaternion(this.invQ);
    this.u.uPx.value = U.uRes.value.y / (2 * Math.tan(this.camera.fov * Math.PI / 360));
    this.u.uBarW.value.setFromMatrixPosition(this.totem.matrixWorld);
    this.u.uBarUp.value.set(0, 1, 0).applyQuaternion(this.totem.quaternion);
    this.tv.set(-WIN_X, 0, 0).applyMatrix4(this.totem.matrixWorld);
    this.u.uBarA.value.copy(this.tv);
    this.tv.set(WIN_X, 0, 0).applyMatrix4(this.totem.matrixWorld);
    this.u.uBarB.value.copy(this.tv);
    this.dome.position.copy(this.camera.position);
    // rushing at the bar (the dive) a strand covers hundreds of pixels: draw a third of them from its first beat
    this.u.uKeep.value = this.diving && b < 12 ? 1 - 0.7 * smooth(0.05, 0.9, b) : 1;
    if (m > 0) this.u.uKeep.value = Math.min(this.u.uKeep.value, 1 - 0.7 * smooth(0.02, INTO.THIN, m));
    this.dome.updateMatrixWorld(true);

    // ---- the inside of the sign, and my own move's light ----
    this.u.uField.value.set(0, 0, 0, smooth(INTO.FIELD[0], INTO.FIELD[1], m));
    capLum(this.tc.copy(this.intoCol), 0.3);
    this.u.uField.value.x = this.tc.r; this.u.uField.value.y = this.tc.g; this.u.uField.value.z = this.tc.b;
    this.u.uFieldHot.value.copy(this.intoCol);
    this.updateTunnel(b, beatPos, this.u.uField.value.w);
    // the dive's dot, its portal's disc: as the face shows that dot, under my own move too (no step where it opens)
    this.u.uSignHot.value.copy(this.signHot);
    if (m > 0) this.u.uSignHot.value.lerp(this.tc.copy(this.intoCol).multiplyScalar(1 - 0.45 * smooth(0.5, INTO.FIELD[0], m)), smooth(0, INTO.LIT, m));
  }

  private poseCalm = 0;
  private poseInten = 0;
  /** The totem's pose at a moment (the page's time, the music's beat) at this frame's levels. */
  totemAt = (t: number, beat: number, e: THREE.Euler, q: THREE.Quaternion, p: THREE.Vector3): void => {
    totemPose(t, beat, this.poseCalm, this.poseInten, e, q, p);
  };

  // ---------------------------------------------------------------------------------------------------
  private startDive(beat: number, variant: number): void {
    this.diving = true;
    this.diveStart = beat;
    this.diveB = 0;
    this.diveVariant = variant;
    // the dot it dives into: the H's crossbar of the word, nearest the bar's middle
    this.targetCol = DOT_COL;
    this.targetRow = DOT_ROW;
    // where the camera is now, in the bar's frame (the usual camera: not where an own move of mine has taken it)
    this.tm.copy(this.totem.matrixWorld).invert();
    const e = this.tv.copy(this.usualPos).applyMatrix4(this.tm);
    const d = dotPosition(this.targetCol, this.targetRow, this.tv2);
    this.diveAlong = Math.max(0.3, e.z - d.z);
    this.diveLat.set(e.x - d.x, e.y - d.y, 0);
    this.diveQ0.copy(this.usualQ);
    this.diveFov0 = this.usualFov;
    this.diveHue = signHue(variant);
    // its colours from its first frame, whatever the frame rate (they glide after it, with the palette)
    this.u.uSignCol.value.copy(capLum(this.ledColor(this.diveHue, this.tc), 0.5));
    this.u.uSignCol2.value.copy(capLum(this.ledColor(this.diveHue + 0.4, this.tc2), 0.5));
    this.ledColor(this.diveHue, this.signHot);
    this.u.uSignHot.value.copy(this.signHot);
    // it comes out to the next phrase's look
    this.setPose(this.from, poseFor(variant + 1));
    this.setPose(this.to, poseFor(variant + 1));
    this.transStart = -1e9;
  }

  private endDive(beatPos: number, variant: number, calm: boolean): void {
    this.diving = false;
    this.tunnelOn(false);
    this.world.visible = true;
    this.copyPose(this.from, this.cur);
    this.setPose(this.to, poseFor(variant, calm));
    this.transStart = beatPos;
    this.lastPhraseVar = variant;
  }

  /** A pose in world: its eye from the bar's resting place, its look as an offset from the bar's centre. */
  private setPose(out: RigPose, p: Pose): void {
    out.eye.set(p.eye[0], p.eye[1], p.eye[2]).applyQuaternion(REST_Q).add(REST_BAR);
    out.look.set(p.look[0], p.look[1], p.look[2]).applyQuaternion(REST_Q);
    out.fov = p.fov;
    out.roll = p.roll * Math.PI / 180;
    out.reveal = p.reveal;
  }
  private copyPose(out: RigPose, p: RigPose): void {
    out.eye.copy(p.eye); out.look.copy(p.look); out.fov = p.fov; out.roll = p.roll; out.reveal = p.reveal;
  }

  /** Points the camera from eye at target with a roll; fov in degrees. */
  private aim(eye: THREE.Vector3, target: THREE.Vector3, roll: number, fov: number): void {
    const cam = this.camera;
    cam.position.copy(eye);
    const fwd = this.tv.copy(target).sub(eye);
    if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = this.tv2.set(0, 1, 0).cross(fwd).multiplyScalar(-1);   // fwd x up
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    const up = this.tv3.copy(right).cross(fwd);
    const c = Math.cos(roll), s = Math.sin(roll);
    // roll about the view direction
    const rx = right.x * c + up.x * s, ry = right.y * c + up.y * s, rz = right.z * c + up.z * s;
    const ux = up.x * c - right.x * s, uy = up.y * c - right.y * s, uz = up.z * c - right.z * s;
    this.tm2.set(rx, ux, -fwd.x, 0, ry, uy, -fwd.y, 0, rz, uz, -fwd.z, 0, 0, 0, 0, 1);
    cam.quaternion.setFromRotationMatrix(this.tm2);
    cam.fov = fov;
  }

  private placeCamera(b: number, beatPos: number, phase: number, inten: number, calm: number, time: number, m: number): void {
    const cam = this.camera;
    const barC = this.tmpBar.setFromMatrixPosition(this.totem.matrixWorld);
    // the pose the rig is in (eased over four beats from the phrase's start)
    const u = smooth(0, 4, beatPos - this.transStart);
    const P = this.cur;
    P.eye.lerpVectors(this.from.eye, this.to.eye, u);
    P.look.lerpVectors(this.from.look, this.to.look, u);
    P.fov = this.from.fov + (this.to.fov - this.from.fov) * u;
    P.roll = this.from.roll + (this.to.roll - this.from.roll) * u;
    P.reveal = this.from.reveal + (this.to.reveal - this.from.reveal) * u;
    // a hand-held camera: drift, a little shake, a dip on the beat
    const peak = 1 - calm;
    const sx = 0.035 * Math.sin(time * 0.71) + 0.012 * Math.sin(time * 2.3 + 1.0);
    const sy = 0.03 * Math.sin(time * 0.53 + 2.0) + 0.01 * Math.sin(time * 2.9) - 0.03 * peak * Math.min(1, inten) * bobShape((phase + 0.85) % 1);
    const sz = 0.03 * Math.sin(time * 0.43 + 0.7);
    const eye = this.tmpEye.copy(P.eye).add(this.tmpShake.set(sx, sy, sz));
    const look = this.tmpLook.copy(barC).add(P.look);
    look.y -= this.figWin * P.reveal;
    if (!this.haveLook) { this.lookS.copy(look); this.haveLook = true; }
    this.lookS.lerp(look, 1 - Math.exp(-this.dtC * 3.5));
    const roll = P.roll + 0.018 * Math.sin(time * 0.9 + 0.3);
    if (!this.diving) this.aim(eye, this.lookS, roll, P.fov);
    if (this.diving && b < 12) {
      // ---- into the dot: the distance to it shrinks by the same factor every beat ----
      const d = dotPosition(this.targetCol, this.targetRow, this.tmpDot);
      const ease = b - (1 - Math.exp(-2.5 * b)) / 2.5;               // the rush builds over the first beat
      const along = this.diveAlong * Math.exp(-1.9 * ease) + 0.0;
      const lat = Math.exp(-2.6 * ease);
      const pl = this.tmpEye.set(d.x + this.diveLat.x * lat, d.y + this.diveLat.y * lat, d.z + along);
      pl.applyMatrix4(this.totem.matrixWorld);
      cam.position.copy(pl);
      const w = smooth(0, 2.6, b);
      this.tq.copy(this.totem.quaternion);
      cam.quaternion.copy(this.diveQ0).slerp(this.tq, w);
      cam.fov = this.diveFov0 + (58 - this.diveFov0) * w;
      this.distToDot = along;
    } else if (this.diving) {
      // ---- out: flying in over the crowd to the next look ----
      const v = clamp((b - 12) / 4, 0, 1);
      const e = 1 - Math.pow(1 - v, 3);
      const away = this.tmpDot.copy(eye).sub(barC);
      away.y = 0;
      if (away.lengthSq() < 1e-6) away.set(0, 0, 1);
      away.normalize();
      const start = this.tmpLook.copy(eye).addScaledVector(away, 4.2);
      start.y += 1.3;
      const pos = start.lerp(eye, e);
      const tgt = this.tmpShake.copy(barC).lerp(this.lookS, e);
      this.aim(pos, tgt, roll * e, 50 + (P.fov - 50) * e);
      this.distToDot = 10;
    } else this.distToDot = 10;
    this.usualPos.copy(cam.position);
    this.usualQ.copy(cam.quaternion);
    this.usualFov = cam.fov;
    cam.near = clamp((m > 0 ? Math.min(this.distToDot, this.rushIn(m)) : this.distToDot) * 0.2, 0.0004, 0.05);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }

  /**
   * My own move: from wherever the usual camera is (a crowd view, or a dive of the show's own), the camera rushes
   * into the dot, `m` of the way (0..1). The distance to it shrinks geometrically (the dot grows on screen at an
   * even rate), the camera comes onto the dot's axis a little faster and turns square to the face. A pure function
   * of m and the usual camera: at m = 0 nothing moves. Returns the distance to the face.
   */
  private rushIn(m: number): number {
    const cam = this.camera;
    this.tm.copy(this.totem.matrixWorld).invert();
    const e = this.tmpEye.copy(cam.position).applyMatrix4(this.tm);
    const d = dotPosition(DOT_COL, DOT_ROW, this.tmpDot);
    const along0 = e.z - d.z;
    let along = along0;
    if (along0 > INTO.NEAR) {
      along = along0 * Math.pow(INTO.NEAR / along0, m);
      const lat = Math.pow(along / along0, 1.37);
      e.set(d.x + (e.x - d.x) * lat, d.y + (e.y - d.y) * lat, d.z + along).applyMatrix4(this.totem.matrixWorld);
      cam.position.copy(e);
    }
    const w = smooth(0, INTO.TURN, m);
    cam.quaternion.slerp(this.totem.quaternion, w);
    cam.fov += (58 - cam.fov) * w;
    return Math.max(along, 0);
  }
  private distToDot = 10;
  private tmpEye = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private tmpShake = new THREE.Vector3();
  private tmpDot = new THREE.Vector3();
  private tmpBar = new THREE.Vector3();
  private invQ = new THREE.Quaternion();

  // ---------------------------------------------------------------------------------------------------
  private updateTunnel(b: number, beatPos: number, field: number): void {
    const u = this.u;
    if (!this.diving || b < 1.0) {
      // no inside of the sign; my own move's light over the totem while it shows, and the totem not drawn at all
      // once that light covers the frame. The dive's portal is off (and holds nothing of a camera a move moved)
      u.uPortal.value.set(0, 0, 1e5, 0);
      this.tunnelOn(field > 0);
      if (field > 0) u.uTC.value.w = 0;
      this.world.visible = field < 1;
      return;
    }
    this.tunnelOn(true);
    const cam = this.camera;
    // the dot's disc on the screen
    const d = dotPosition(this.targetCol, this.targetRow, this.tmpDot).applyMatrix4(this.totem.matrixWorld);
    const W = U.uRes.value.x, H = U.uRes.value.y;
    const c = this.tv.copy(d).project(cam);
    const edge = this.tv2.set(1, 0, 0).applyQuaternion(this.totem.quaternion).multiplyScalar(CORE_R * PITCH).add(d).project(cam);
    const px = (c.x * 0.5 + 0.5) * W, py = (c.y * 0.5 + 0.5) * H;
    const rad = Math.hypot((edge.x - c.x) * 0.5 * W, (edge.y - c.y) * 0.5 * H);
    const inFront = c.z < 1 && c.z > -1;
    const portalOn = b < 6 && inFront;
    u.uPortal.value.set(px, py, portalOn ? rad : 1e5, b < 6 ? 1 : 0);
    // the whole screen is inside: the festival need not be drawn
    const cover = !portalOn || rad > Math.hypot(W, H) * 1.05 ? 1 : 0;
    // the exit orb
    const tz = -TUN_SPEED * (b + shove(b % 1));
    const ez = EXIT_Z;
    const inside = tz < ez + EXIT_R;              // through the orb's near side: the festival from here on
    const exitOpen = b > 12.0;
    u.uExit.value.set(ez, EXIT_R, smooth(12.0, 12.5, b), u.uDotGain.value);
    this.world.visible = (!(cover && !exitOpen) || inside) && field < 1;
    if (inside && !(field > 0)) this.tunnelOn(false);
    u.uTP.value.set(0.06 * Math.sin(b * 0.9), (-0.5 + 0.08 * Math.sin(b * 1.3 + 1.0)) * RY, tz);
    // its axes: a slow roll
    const rl = 0.12 * Math.sin(b * 0.55) * smooth(3, 6, b);
    const cr = Math.cos(rl), sr = Math.sin(rl);
    u.uTR.value.set(cr, -sr, 0, sr, cr, 0, 0, 0, 1);
    // the whole inside fades over the half beat before the camera reaches the orb's near side (no rim left in a corner)
    const fadeOut = smooth(ez + EXIT_R, ez + EXIT_R + TUN_SPEED * 0.5, tz);
    u.uTC.value.set(Math.tan(58 * Math.PI / 360), 2 * Math.tan(58 * Math.PI / 360) / Math.max(1, H), -beatPos * 0.5 % 1, fadeOut);
    // the colour of the dot dived into
    capLum(this.ledColor(this.diveHue, this.tc), 0.5);
    u.uSignCol.value.lerp(this.tc, 1 - Math.exp(-this.dtC * 5));
    capLum(this.ledColor(this.diveHue + 0.4, this.tc2), 0.5);
    u.uSignCol2.value.lerp(this.tc2, 1 - Math.exp(-this.dtC * 5));
    this.ledColor(this.diveHue, this.tc3);
    this.signHot.lerp(this.tc3, 1 - Math.exp(-this.dtC * 5));
    // (uSignHot is set from signHot by update() right after this)
    // the dot opens into the inside on the dive's own clock (b 1 to 2.3, as a crowd view's camera sees it open)
    u.uOpen.value = smooth(1.0, 2.3, b);
  }

  // ---------------------------------------------------------------------------------------------------
  /** The palette at t (0..1 round A -> B -> C -> A), as a dot's colour: the hue at full brightness. */
  private ledColor(t: number, out: THREE.Color): THREE.Color {
    const c = this.colors;
    if (!c) return out.setRGB(1, 1, 1);
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 3) out.copy(c.a).lerp(c.b, x * 3);
    else if (x < 2 / 3) out.copy(c.b).lerp(c.c, (x - 1 / 3) * 3);
    else out.copy(c.c).lerp(c.a, (x - 2 / 3) * 3);
    const m = Math.max(out.r, out.g, out.b, 1e-4);
    return out.multiplyScalar(1 / m);
  }

  private paintGrad = (_ci: number, col: number, row: number): void => {
    const c = this.ledColor(this.gradBase + col * this.gradStep, this.paintCol);
    const w = this.flashW, k = this.bright;
    this.pixels.dot(col, row, (c.r + (1 - c.r) * w) * k, (c.g + (1 - c.g) * w) * k, (c.b + (1 - c.b) * w) * k);
  };
  private paintChar = (ci: number, col: number, row: number): void => {
    const c = this.ledColor(this.gradBase + col * this.gradStep, this.paintCol);
    const w = Math.min(1, this.flashW + this.charFlash[ci & 15]), k = this.bright;
    this.pixels.dot(col, row, (c.r + (1 - c.r) * w) * k, (c.g + (1 - c.g) * w) * k, (c.b + (1 - c.b) * w) * k);
  };

  /** Stars: one column every two beats to the left, each twinkling on its own (the firmware's starlight blue,
   *  taken from the palette). */
  private drawStars(n: number, k: number, beatPos: number): void {
    const c = this.ledColor(this.hue + 0.6, this.tc3);
    const r0 = 0.35 + 0.65 * c.r, g0 = 0.35 + 0.65 * c.g, b0 = 0.35 + 0.65 * c.b;
    for (let i = 0; i < n; i++) {
      const col = Math.floor((((hashN(i) * COLS - beatPos * 0.5) % COLS) + COLS) % COLS);
      const row = Math.floor(hashN(i + 101) * ROWS);
      const tw = 0.5 + 0.5 * Math.sin(Math.PI * 2 * (beatPos / (3 + 5 * hashN(i + 57)) + hashN(i + 33)));
      const v = tw * tw * tw * k;
      this.pixels.dot(col, row, r0 * v, g0 * v, b0 * v);
    }
  }

  private paintFig = (_ci: number, col: number, row: number): void => {
    const c = this.paintCol, w = this.flashW, k = this.bright;
    this.pixels.dot(col, row, (c.r + (1 - c.r) * w) * k, (c.g + (1 - c.g) * w) * k, (c.b + (1 - c.b) * w) * k);
  };

  /** The figures: the invaders (a step on every beat, the rank dropping in on the bar line, shot on the last
   *  half beat), the countdown to the phrase's one, the starfield. */
  private drawFigure(fig: number, word: string, pb: number, beatPos: number, phase: number, kf: number): void {
    const px = this.pixels;
    const t = pb - FIG_FROM;            // beats into the figure's bar, 0..4
    if (fig === FIG.INVADERS || fig === FIG.CRABS) {
      const data = fig === FIG.INVADERS ? ENEMY1 : ENEMY2;
      const step = Math.floor(t);
      const dir = ((this.phraseNo % 2) + 2) % 2 ? 1 : -1;     // the phrase's own count (a drop moves the origin)
      // a rank of as many as the panel holds with room to march three columns either way, centred
      const n = Math.floor((COLS - ICON_W - 6) / 16) + 1;
      const x0 = Math.floor((COLS - ((n - 1) * 16 + ICON_W)) / 2) + dir * (step * 2 - 3);
      const shift = Math.min(0, -7 + Math.floor(t * 28));        // drops in a row at a time in the first sixteenth
      this.ledColor(this.hue + 0.45, this.paintCol);
      this.flashW = kf * 0.5;
      this.bright = 1;
      const shot = t >= 3.5;
      for (let i = 0; i < n; i++) px.icon(shot ? EXPLOSION : data, step & 1, x0 + i * 16, shift, this.paintFig);
    } else if (fig === FIG.COUNTDOWN) {
      if (t < 3.75) {
        // a number on each beat, flashing and fading (the flashy style), the beats left counting down in red each side
        const n = 4 - Math.floor(t);
        this.ledColor(this.hue, this.paintCol);
        this.flashW = Math.exp(-phase * 5);
        this.bright = 0.2 + 0.8 * Math.pow(1 - phase, 2);
        px.char(48 + n, FONT_CHONK, COUNT_X, 0, this.paintFig);
        const left = Math.max(0, 16 - pb);
        const d1 = Math.floor(left), d2 = Math.floor(left * 10) % 10, d3 = Math.floor(left * 100) % 10;
        this.ledColor(this.hue + 0.66, this.paintCol);
        this.flashW = 0;
        this.bright = 0.85;
        for (let p = 0; p < 2; p++) {
          const x = p === 0 ? 1 : COLS - 24;
          px.char(48 + d1, FONT_STD, x, 0, this.paintFig);
          px.char(46, FONT_STD, x + 6, 0, this.paintFig);
          px.char(48 + d2, FONT_STD, x + 12, 0, this.paintFig);
          px.char(48 + d3, FONT_STD, x + 18, 0, this.paintFig);
        }
      } else {
        // and the word slammed in for the one
        const s = (t - 3.75) * 4;
        const wC = textWidth(word, FONT_CHONK), home = Math.floor((COLS - wC) / 2);
        this.gradBase = this.hue - beatPos * 0.03;
        this.gradStep = 0.009;
        this.flashW = 0.3;
        this.bright = 1;
        px.text(word, FONT_CHONK, Math.round(home + (1 - s) * (COLS - home)), 99, this.paintGrad);
      }
    } else if (fig === FIG.STARS) {
      this.drawStars(46, 0.9, beatPos);
    }
  }

  private drawSign(way: number, fig: number, a: AudioFrame, word: string, pb: number, beatPos: number, phase: number, kick: number, inten: number, bass: number): void {
    const px = this.pixels;
    px.clear();
    const hue = this.hue;
    const kf = Math.min(1, Math.pow(Math.max(kick, 0), 0.45) * Math.min(1, inten) * 0.6);   // the firmware's white flash on the beat, fading
    this.flashW = 0;
    this.bright = 1;
    this.gradBase = hue;
    this.gradStep = 0;
    for (let i = 0; i < 16; i++) this.charFlash[i] = 0;
    this.figureOn = fig !== FIG.NONE && pb >= FIG_FROM;
    if (this.figureOn) { this.drawFigure(fig, word, pb, beatPos, phase, kf); return; }
    // the starfield as a quiet ground behind a held or slow word
    if (way === WAY.BREATHE || way === WAY.SCROLL_SLOW || way === WAY.CYCLE_SLOW) this.drawStars(26, 0.45, beatPos);
    const std = FONT_STD, chonk = FONT_CHONK;
    const wS = textWidth(word, std), wC = textWidth(word, chonk);
    const landing = way === WAY.SLAM || way === WAY.DIVE ? Math.exp(-pb * 6) : 0;   // slammed in on the phrase's one
    switch (way) {
      case WAY.SLAM: {
        // the fat word slammed in from the right in the last sixteenth of each bar, the old one thrown out left
        const bar = (((pb % 4) + 4) % 4) / 4;
        const home = Math.floor((COLS - wC) / 2);
        this.gradStep = 0.009;
        this.gradBase = hue - beatPos * 0.03;
        this.flashW = Math.max(kf, landing);
        if (bar < 15 / 16) px.text(word, chonk, home, 99, this.paintGrad);
        else {
          const s = (bar - 15 / 16) * 16;
          px.text(word, chonk, Math.round(home - s * (home + wC)), 99, this.paintGrad);
          px.text(word, chonk, Math.round(home + (1 - s) * (COLS - home)), 99, this.paintGrad);
        }
        break;
      }
      case WAY.SCROLL:
      case WAY.SCROLL_SLOW: {
        // the marquee: right to left one column a step, the steps on the beat's 32nds (slow: its 8ths)
        const speed = way === WAY.SCROLL ? 8 : 2;
        const period = Math.max(64, wS + 18);
        const off = ((Math.floor(beatPos * speed) % period) + period) % period;
        this.gradBase = hue + beatPos * 0.004;
        this.flashW = way === WAY.SCROLL ? kf : 0;
        this.bright = way === WAY.SCROLL ? 1 : 0.78;
        for (let k = -1; k <= Math.ceil(COLS / period) + 1; k++) px.text(word, std, COLS - off + k * period, 99, this.paintGrad);
        break;
      }
      case WAY.ONE_BY_ONE: {
        // a letter lands on each beat (the firmware's 'both panels' are the two sides); blank for the last half beat of eight
        const cyc = ((pb % 8) + 8) % 8;
        if (cyc < 7.5) {
          const n = Math.min(word.length, Math.floor(cyc) + 1);
          for (let i = 0; i < n; i++) this.charFlash[i & 15] = Math.exp(-(cyc - i) * 5);
          this.flashW = kf * 0.3;
          px.text(word, std, Math.floor((COLS - wS) / 2), n, this.paintChar);
        }
        break;
      }
      case WAY.CYCLE:
      case WAY.CYCLE_SLOW:
      case WAY.DIVE: {
        // the colour cycle running through the letters (the firmware steps its colour each column)
        const slow = way === WAY.CYCLE_SLOW;
        // the dive's word is the dive's one colour: the dot it opens into is the colour of the portal
        this.gradStep = way === WAY.DIVE ? 0 : 0.018;
        this.gradBase = way === WAY.DIVE ? hue : hue - beatPos * (slow ? 0.03 : 0.125);
        this.bright = slow ? 0.78 : 0.8 + 0.2 * Math.exp(-phase * 4);
        this.flashW = slow ? 0 : Math.max(kf * 0.6, landing);
        px.text(word, chonk, Math.floor((COLS - wC) / 2), 99, this.paintGrad);
        break;
      }
      case WAY.TYPE:
      case WAY.TYPE_SLOW: {
        // typed, a block cursor blinking after it; deleted again at the phrase's end
        const slow = way === WAY.TYPE_SLOW;
        let n = slow ? Math.min(word.length, Math.floor(pb / 2) + 1) : Math.min(word.length, Math.floor(pb) + 1);
        if (!slow && pb >= 12) n = Math.max(0, word.length - Math.floor((pb - 12) * 2));
        if (slow && pb >= 14) n = 0;
        const x0 = Math.floor((COLS - (word.length * 6 + 5)) / 2);
        this.bright = slow ? 0.8 : 1;
        this.flashW = slow ? 0 : kf * 0.4;
        px.text(word, std, x0, n, this.paintGrad);
        if (phase < 0.5) {
          const cx = x0 + n * 6;
          const k = this.bright;
          for (let i = 0; i < 5; i++) for (let r = 0; r < ROWS; r++) px.dot(cx + i, r, 0.9 * k, 0.9 * k, 0.95 * k);
        }
        break;
      }
      case WAY.FLASHY: {
        // the word, flashing white on every beat and fading
        this.bright = 0.12 + 0.88 * Math.pow(1 - phase, 2.2);
        this.flashW = 0.55;
        px.text(word, std, Math.floor((COLS - wS) / 2), 99, this.paintGrad);
        break;
      }
      case WAY.LOGO: {
        const L = this.logo;
        const x0 = Math.floor((COLS - L.w) / 2);
        const k = 0.85 + 0.15 * Math.exp(-phase * 4);
        for (let c = 0; c < L.w; c++) {
          const col = this.ledColor(hue + c * 0.012 - beatPos * 0.06, this.paintCol);
          for (let r = 0; r < ROWS; r++) {
            const v = L.cov[c * ROWS + r];
            if (v <= 0.02) continue;
            const w = kf * 0.6;
            px.dot(x0 + c, r, (col.r + (1 - col.r) * w) * v * k, (col.g + (1 - col.g) * w) * v * k, (col.b + (1 - col.b) * w) * v * k);
          }
        }
        break;
      }
      case WAY.BREATHE: {
        // held dim, breathing over eight beats and with the bass
        this.bright = 0.42 + 0.3 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 8)) + 0.12 * Math.min(1, bass);
        this.gradStep = 0.006;
        px.text(word, chonk, Math.floor((COLS - wC) / 2), 99, this.paintGrad);
        break;
      }
    }
    void a;
  }

  /** Each column's light, blurred along the bar; what the fur, the frame and the haze are lit by. */
  private computeLight(): void {
    const d = this.pixels.data, cl = this.colLight;
    cl.fill(0);
    let sr = 0, sg = 0, sb = 0;
    for (let c = 0; c < COLS; c++) {
      for (let r = 0; r < ROWS; r++) {
        const o = (r * COLS + c) * 4;
        const R = d[o], G = d[o + 1], B = d[o + 2];
        const m = Math.max(R, G, B);
        if (m < 1e-4) continue;
        // a dot lights by its hue at an even brightness (a pale dot is not four times a saturated one)
        const lum = (0.2126 * R + 0.7152 * G + 0.0722 * B) / m;
        const k = 0.55 / Math.max(lum, 0.2);
        cl[c * 3] += R * k; cl[c * 3 + 1] += G * k; cl[c * 3 + 2] += B * k;
      }
      cl[c * 3] /= ROWS; cl[c * 3 + 1] /= ROWS; cl[c * 3 + 2] /= ROWS;
      sr += cl[c * 3]; sg += cl[c * 3 + 1]; sb += cl[c * 3 + 2];
    }
    this.u.uSignAvg.value.setRGB(sr / COLS, sg / COLS, sb / COLS);
    const L = this.lightData;
    blur(cl, this.kTight, L, 0);
    blur(cl, this.kWide, L, LIGHT_W * 4);
    this.lightTex.needsUpdate = true;
  }

  // ---------------------------------------------------------------------------------------------------
  private festival(a: AudioFrame, beatPos: number, pb: number, phase: number, inten: number, kick: number, calm: number, time: number, f: Frame): void {
    const u = this.u, C = f.colors;
    const peak = 1 - calm;
    const v = Math.floor(fin(f.variant));
    // colours: the stage's light is B, the logo A, the haze C; each held to an even brightness
    lumCap(this.tc.copy(C.b).lerp(C.a, 0.3), 0.5, u.uStageCol.value);
    u.uStageCol.value.multiplyScalar(0.5 + 0.25 * peak);
    lumCap(this.tc.setRGB(1, 1, 1).lerp(C.b, 0.3), 0.11, u.uFillCol.value);
    u.uFillCol.value.multiplyScalar(0.75 + 0.25 * peak);
    lumCap(this.tc.copy(C.c), 0.3, u.uAmbF.value);
    u.uAmbF.value.multiplyScalar(0.05);
    lumCap(this.tc.copy(C.c).lerp(C.b, 0.3), 0.14, u.uHazeCol.value);
    lumCap(this.tc.copy(C.b).lerp(C.c, 0.4), 0.11, u.uWashCol.value);
    u.uWashCol.value.multiplyScalar(0.7 + 0.3 * peak + 0.25 * kick * peak);
    lumCap(this.tc.copy(C.c), 0.12, u.uWallCol.value);
    lumCap(this.tc.copy(C.a), 0.85, u.uLogoCol.value);
    lumCap(this.tc.copy(C.b), 0.6, u.uStripCol.value);
    lumCap(this.tc.copy(C.b).lerp(C.a, 0.3), 0.7, u.uLaserCol.value);
    u.uStageW.value.set(STAGE_X / 70, 0.18, -1).normalize();
    // the stage
    // while a figure plays and the word is off the bar, the stage's logo carries the name
    this.logoBoost += ((this.figureOn ? 1 : 0) - this.logoBoost) * (1 - Math.exp(-this.dtC * 6));
    u.uStage.value.set((1.0 + 0.35 * Math.exp(-phase * 5) * peak * inten) * (0.8 + 0.2 * peak) * (1 + 0.45 * this.logoBoost), (beatPos / 8) % 1, (beatPos / 4) % 1, fin(f.travel));
    u.uMisc.value.set(2 * Math.tan(this.camera.fov * Math.PI / 360) / Math.max(1, U.uRes.value.y), 0.55 + 0.6 * this.flare * peak, peak * Math.min(1, inten), calm);
    u.uJump.value = 0.09 * peak * Math.min(1, inten);
    // beams: six on the top truss, four on the deck; the program changes with the phrase
    const prog = ((v % 4) + 4) % 4;
    const open = 0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 8);
    for (let i = 0; i < N_BEAMS; i++) {
      const top = i < 6;
      const n = top ? i / 5 : (i - 6) / 3;
      const o = u.uBeamO.value[i].set(STAGE_X + (top ? -22 + n * 48 : -16 + n * 36), top ? 21 : 3.2, -68);
      let ax = 0, tilt = 0.06;
      if (calm > 0.5 || prog === 0) ax = (n - 0.5) * (0.6 + 0.9 * open * peak) + 0.15 * Math.sin(time * 0.2);
      else if (prog === 1) ax = (i % 2 ? 1 : -1) * (0.25 + 0.4 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 4)));
      else if (prog === 2) ax = 0.65 * Math.sin(Math.PI * 2 * pb / 8) + (n - 0.5) * 0.3;
      else { ax = (n - 0.5) * 0.7; tilt = 0.05 + 0.16 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 16)); }
      if (!top) tilt += 0.05;
      u.uBeamD.value[i].set(Math.sin(ax), Math.cos(ax), 0).multiplyScalar(Math.cos(tilt)).add(this.tv.set(0, 0, Math.sin(tilt))).normalize();
      void o;
      const g = (top ? 0.55 : 0.4) * (0.35 + 0.65 * peak) * (0.8 + 0.5 * kick * peak) * (calm > 0.5 && i % 2 ? 0.3 : 1);
      lumCap(this.tc.copy(i % 3 === 2 ? C.a : C.b), 0.6, u.uBeamC.value[i]).multiplyScalar(g);
    }
    // lasers: two fans over the crowd, scanning up and down over the phrase; off in a breakdown
    const lg = (prog === 1 || prog === 3 ? 1 : 0) * peak * peak * (0.6 + 0.4 * (Math.floor(beatPos * 2) % 2 === 0 ? 1 : 0.5)) * Math.min(1, inten + 0.2);
    u.uLaserCol.value.multiplyScalar(lg);
    for (let s = 0; s < 2; s++) {
      const o = u.uLaserO.value[s].set(STAGE_X + (s === 0 ? -14 : 18), 19.5, -62);
      void o;
      const tiltL = -0.2 + 0.16 * Math.sin(Math.PI * 2 * pb / 16 + s * 1.7);
      const yawL = (s === 0 ? 0.1 : -0.25) + 0.25 * Math.sin(Math.PI * 2 * pb / 8 + s);
      for (let j = 0; j < N_LASER; j++) {
        const th = (j / (N_LASER - 1) - 0.5) * 1.1 + yawL + 0.02 * Math.sin(time * 3 + j);
        u.uLaserD.value[s * N_LASER + j].set(Math.sin(th) * Math.cos(tiltL), Math.sin(-tiltL) * -1, Math.cos(th) * Math.cos(tiltL)).normalize();
      }
    }
    // bubbles and dust drift slowly on the journey
    const tr = fin(f.travel);
    const st = fin(f.t);   // the scene's own time (it stays small) for what goes to the shaders
    u.uDrift.value.set(tr * 0.004 + st * 0.003, tr * 0.006 + st * 0.004, -tr * 0.003);
    this.dustU.uDrift.value.set(st * 0.006, st * 0.01, st * 0.004);
    u.uGain.value = 0.55 + 0.4 * calm;
    void a;
  }
}

/** The shape of the bob on the beat: up fast on the beat, back down by the next (0 at both ends, flat there). */
function bobShape(phase: number): number {
  const p = 1 - (1 - phase) * (1 - phase);
  const s = Math.sin(Math.PI * p);
  return s * s;
}

/** The journey's shove on the beat: 0 on the beat, ahead in between. */
function shove(f: number): number { return (1 - Math.pow(1 - f, 3) - f) * 0.6; }

function gauss(sigma: number, rad: number): Float32Array {
  const k = new Float32Array(2 * rad + 1);
  let s = 0;
  for (let i = -rad; i <= rad; i++) { k[i + rad] = Math.exp(-(i * i) / (2 * sigma * sigma)); s += k[i + rad]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  return k;
}

/** Blurs the columns' light (COLS x rgb) along the bar into one row of the light texture (LIGHT_W texels). */
function blur(src: Float32Array, k: Float32Array, out: Float32Array, base: number): void {
  const rad = (k.length - 1) / 2;
  for (let t = 0; t < LIGHT_W; t++) {
    const c = t - LIGHT_PAD;
    let r = 0, g = 0, b = 0;
    for (let i = -rad; i <= rad; i++) {
      const j = c + i;
      if (j < 0 || j >= COLS) continue;
      const w = k[i + rad];
      r += src[j * 3] * w; g += src[j * 3 + 1] * w; b += src[j * 3 + 2] * w;
    }
    const o = base + t * 4;
    out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 1;
  }
}

/** A colour no brighter (by luminance) than lum; a darker one is left as it is. */
function capLum(c: THREE.Color, lum: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return l > lum ? c.multiplyScalar(lum / l) : c;
}

/** The colour's hue held to a luminance (pale and saturated palettes light the scene alike). */
function lumCap(c: THREE.Color, lum: number, out: THREE.Color): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  const k = lum / Math.max(l, 0.05);
  out.setRGB(c.r * k, c.g * k, c.b * k);
  const m = Math.max(out.r, out.g, out.b);
  if (m > 3) out.multiplyScalar(3 / m);
  return out;
}

/** A head and shoulders, one geometry. */
function mergeHeads(): THREE.BufferGeometry {
  const h = new THREE.SphereGeometry(1, 12, 8);
  h.scale(0.1, 0.125, 0.11);
  const s = new THREE.SphereGeometry(1, 12, 8);
  s.scale(0.23, 0.1, 0.13);
  s.translate(0, -0.23, 0);
  const g = new THREE.BufferGeometry();
  const hp = h.getAttribute('position').array as Float32Array, sp = s.getAttribute('position').array as Float32Array;
  const hn = h.getAttribute('normal').array as Float32Array, sn = s.getAttribute('normal').array as Float32Array;
  const pos = new Float32Array(hp.length + sp.length);
  pos.set(hp, 0); pos.set(sp, hp.length);
  const nor = new Float32Array(hn.length + sn.length);
  nor.set(hn, 0); nor.set(sn, hn.length);
  const hi = h.getIndex()!.array, si = s.getIndex()!.array;
  const idx: number[] = [];
  for (let i = 0; i < hi.length; i++) idx.push(hi[i]);
  for (let i = 0; i < si.length; i++) idx.push(si[i] + hp.length / 3);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  h.dispose(); s.dispose();
  return g;
}
