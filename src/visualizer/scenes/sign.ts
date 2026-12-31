// Sign: Afik's furry LED totem and its crowd, at a festival at night, telling one story a track (Frame.story):
//
//   intro      a dark field full of people. Down among them the sign switches on, a handful of dots on every beat,
//              until APHEX stands alone; and it is lifted over their heads
//   groove     it bounces in the crowd and we dance a few rows back: APHEX in its own ways (the chonky slam, waves of
//              colour, the stepped marquee, letters landing one by one, the logo in dots, the colour cycle, typing with a
//              block cursor, the flashy word), its figures between (the marching invaders, the levels of the music). Once in
//              two phrases a beach ball flies across before it
//   breakdown  the stage goes dark and the sign sways, its fur glowing, soap bubbles round it. A few phone lights come on
//              round us, and with the chapter's progress they spread out over the whole field, the camera going up over
//              them, slow waves of light running through. Half way through a long one the carrier lets the sign down among
//              the people, we go down with it, and only its light is left between them; then it is lifted again (grown, it
//              sinks behind the field like a sun, and rises)
//   build      we push through the crowd towards it and hands go up. With the drop's beat known the sign counts down to
//              it from ten, two beats a number, and holds its breath for the last half beat; unknown, light fills it
//              from both ends, the word dark in it
//   drop       APHEX in white, edge to edge, as wide as the screen; and the sign grows out of the hand until it stands
//              over the whole field as wide as a stage, confetti and cold smoke at its foot, a ring of light running out
//              through the crowd
//   peak       the whole field jumps under the grown sign, lights on every wrist running in waves. The camera flies out
//              over the hands and back in, rushes into one dot and through the inside of the sign (rows of glowing orbs,
//              the word as a wall of lit orbs), comes out over the crowd, goes down among the hands, and up over it all
//   outro      the sign is back in the hand, carried slowly through the crowd: THANK YOU, then the year (both within
//              its first four bars: from the microphone it is no longer); in a long one it goes down among them once more
//
// A second breakdown and drop have the grown sign from the start, more lights, and a bigger sign after it. Every chapter
// is a state: what the camera, the crowd and the sign do in it is a function of the beat in it, for as long as it is
// held; what changes with a chapter glides there, and at the drop is there at once.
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
// with nothing kept from frame to frame; and no lock goes through the bar, the faces of dots or the pole.
//
// The field is in metres of its own (FIELD_GLSL): the totem is always drawn at its own size, and to make it grow the
// field shrinks round it, so everything drawn close to the sign is the same in the hand and over the field. Its people
// stand on one endless grid of places, who they are coming from the place alone, in three sets by distance (modelled
// finely, plainly, barely) that follow the camera; their arms are bent in the vertex shader (up, pumping on the beat,
// swaying, a phone held up). The rest of the festival (a stage with the logo on its screen, beams, laser sheets, haze, a
// big wheel, the lights of the crowd out to the horizon) is one shader on a dome round the camera, raycast against the
// camera's place in the field. The inside of the sign is one more fullscreen shader, drawn over the totem through the
// dot the camera dives into and gone again through the glowing orb it comes out of.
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
import { Chapter, falls, Story } from '../story';
import { Stock } from '../stock';
import { Base } from './kit';
import { Moment } from './logo-away';
import { SignHint } from './sign-hint';
import { BEARERS, Fineness, NIGHT, PEOPLE, Rows, TOTEM_POLE, Totems, Wheel, askPeople, realPeopleVS } from './sign-real';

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
uniform vec4 uFld;
varying vec3 vW;
varying vec3 vN;
${SDOWN}
void main() {
  if (vW.y < uFld.y) discard;                                  // it ends in the ground of the field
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

// ---- the field: the festival round the totem, in metres of its own ----
// The totem is always drawn at its own size (a side one metre long). What changes at the drop is the field: a metre of
// the totem becomes GROWN metres of the field, so the sign stands over the crowd as wide as a stage, with everything
// that is drawn close to it (its dots, its fur, the dive into it) as it always was. A point of the field is in the
// world at uFld.xyz + f / uFld.w; its ground is y 0, and the foot of the totem's pole its x and z 0.
/** How many metres of the field a metre of the totem is: in the hand, then after the first, second and third drop. */
export const GROWN = [1, 30, 40, 52];
const N_BEAMS = 10;
/** The stage's centre across the field (x): left of the totem, so the pole never crosses its logo. */
export const STAGE_X = -18;
const STAGE_Z = -70;
const N_LASER = 7;    // lines a laser sheet; two sheets
const CELL = 0.62;    // one person every so many metres, each way
const CLOSE = 4.4;    // so far from us the people are drawn at their finest,
const SOME = 10;      // so far off finely,
const ROWS_FAR = 16.5; // and so far off they are real
const FAR_CROWD = 86; // people are drawn this far out; past it the dome draws their lights

const FIELD_GLSL = /* glsl */ `
uniform vec4 uFld;        // the field in the world: its origin, and its metres to a metre of the totem
uniform vec3 uCamF;       // the camera, in the field
uniform vec4 uSpread;     // the phone lights' way through a breakdown: where they began (x, z), how far out they are by now (m); how calm it is
uniform vec4 uGlow;       // phone lights (the share of people), wristbands (gain), the sign grown (0..1), beats modulo 64
uniform vec4 uShock;      // the drop's ring of light: its radius (m), its strength; the wristbands' pattern: this one (0..3), the next
uniform float uTurn;      // how far this pattern has turned into the next
uniform vec3 uBandA, uBandB;
vec3 toWorld(vec3 f) { return uFld.xyz + f / uFld.w; }
vec4 hash42(vec2 p) {
  vec4 q = fract(vec4(p.xyxy) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  q += dot(q, q.wzxy + 33.33);
  return fract((q.xxyz + q.yzzw) * q.zywx);
}
// whether a place's phones are up yet (r: who stands there, 0..1: the edge is made of people, not a line)
float upBy(vec2 p, float r) { return 1.0 - smoothstep(0.8, 1.0, length(p - uSpread.xy) * (0.7 + 0.6 * r) / uSpread.z); }
// slow waves of light through the calm field, out from the sign, one in 16 beats
float swell(vec2 p) { float w = 0.5 + 0.5 * cos(6.2831853 * (length(p) * 0.018 - uGlow.w * 0.0625)); return mix(1.0, 0.55 + 1.1 * w * w, uSpread.w); }
float ringAt(float d) { float x = (d - uShock.x) / 5.0; return exp(-x * x) * uShock.y; }
// what the wristbands show at a place of the field: patterns running on the music's beat, each a smooth wave (never on
// and off faster than the beat)
vec3 bandLight(vec2 p, vec4 r) {
  float d = length(p), b = uGlow.w;
  float a = atan(p.x, p.y + 1e-4) / 6.2831853;
  // 0 rings running out from the sign, 1 bands crossing the field, 2 a spiral turning, 3 glitter, each in its own time
  vec4 x = vec4(d * 0.045 - b * 0.5, p.x * 0.035 + p.y * 0.012 - b * 0.25, a * 3.0 + d * 0.02 - b * 0.25, b * 0.125 + r.z);
  x = 0.5 + 0.5 * cos(6.2831853 * x);
  x *= x; x *= x;
  vec4 now = vec4(equal(ivec4(int(uShock.z + 0.5)), ivec4(0, 1, 2, 3))), then = vec4(equal(ivec4(int(uShock.w + 0.5)), ivec4(0, 1, 2, 3)));
  // far off the waves would crowd into grooves: there only their mean is left
  float w = mix(dot(x, mix(now, then, uTurn)), 0.27, smoothstep(55.0, 150.0, length(p - uCamF.xz)));
  float side = 0.5 + 0.5 * sin(d * 0.09 - b * 0.19634954 + a * 6.2831853);
  return mix(uBandA, uBandB, side) * (0.06 + w) * uGlow.y;
}
`;

const DOME_VS = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const DOME_FS = /* glsl */ `
uniform vec3 uBeamO[${N_BEAMS}];     // the field's metres
uniform vec3 uBeamD[${N_BEAMS}];
uniform vec3 uBeamC[${N_BEAMS}];     // colour times gain
uniform vec3 uLaserO[2];
uniform vec3 uLaserD[${2 * N_LASER}];
uniform vec3 uLaserCol;
uniform vec3 uHazeCol, uWashCol, uWallCol, uLogoCol, uStripCol, uSkyCol;
uniform vec3 uBarA, uBarB;           // the bar's two ends, world
uniform vec4 uStage;                 // logo gain, wall pattern phase, strip chase phase, haze drift
uniform vec4 uMisc;                  // radians a pixel, sign haze gain, the stage's own light, how calm it is
uniform vec3 uFogCol, uStageCol, uSignAvg, uBarW, uNightCol;
uniform vec4 uSignL;                 // as the people are lit (PEOPLE_FS)
uniform sampler2D uNight;            // the Milky Way, 77 by 34 degrees of it
uniform float uStars;
varying vec3 vW;
${SDOWN}
${LIGHT_GLSL}
${FIELD_GLSL}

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
  vec3 rf = uCamF;                      // the same ray from the camera's place in the field

  // ---- sky and the haze over the field, lit from the stage ----
  float el = rd.y;
  vec3 col = mix(uHazeCol * 0.05, uSkyCol, smoothstep(-0.05, 0.75, el));
  float wash = exp(-max(el, 0.0) * 5.5) * (0.5 + 0.5 * haze(rd * 60.0));
  col += uWashCol * wash * 0.09 * uMisc.z;
  float sheets = haze(rd * 140.0 + vec3(0.0, 0.0, uStage.w * 0.6));
  col += uHazeCol * smoothstep(0.45, 0.95, sheets) * exp(-max(el, 0.0) * 2.2) * 0.07;

  // the night itself: over the field behind the sign, as far as the lights let it be seen
  vec3 nq = vec3(dot(rd, ${NIGHT.X}), dot(rd, ${NIGHT.Y}), dot(rd, ${NIGHT.Z}));
  vec2 nv = nq.xy / max(nq.z, 0.05) / vec2(1.08, 0.44);         // (drawn 1.36 times as large as it stands in the sky)
  vec3 night = texture2D(uNight, vec2(0.5 + 0.5 * nv.x, 0.5 - 0.5 * nv.y), 0.6).rgb;
  float nk = uStars * step(0.05, nq.z) * sdown(0.55, 1.0, abs(nv.x)) * sdown(0.35, 1.0, abs(nv.y)) * smoothstep(0.0, 0.2, el);
  night = night * night * 1.5 + night * 0.12;                   // (deeper: its dust lanes, its stars)
  // (small stars at the frame's edges would fall apart into the lens's colours)
  vec2 sc = gl_FragCoord.xy / uRes - 0.5;
  night = mix(night, luma(night) * uNightCol, 0.45) * nk * 0.42 * (1.0 - 0.7 * smoothstep(0.28, 0.62, length(sc)));

  float own = 1.0 - uGlow.z;            // the stage of the hand-held sign: gone once the sign is the stage
  // ---- the stage, 70 m off: its screen with the logo, light towers, the deck, who plays on it ----
  if (rd.z < -0.05 && own > 0.004) {
    float t = (${STAGE_Z.toFixed(1)} - rf.z) / rd.z;
    vec3 h = rf + rd * t;
    vec2 pw = vec2(h.x - (${STAGE_X.toFixed(1)}), h.y - 12.0);
    vec3 st = vec3(0.0);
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
    st += (wall + logoC) * inWall;
    // the frame round the screen, the roof's truss with its row of lamps, the speakers hung each side
    float frame = sdown(0.0, 0.35, abs(max(box.x, box.y) - 0.3));
    st = mix(st, vec3(0.002), frame * 0.8);
    float tw = max(0.1, pxw);
    float truss = (exp(-sq((h.y - 21.0) / tw)) + exp(-sq((h.y - 19.8) / tw))) * sdown(23.0, 23.6, abs(pw.x));
    float brace = exp(-sq((abs(fract(pw.x / 1.2) - 0.5) * 2.4 - (h.y - 19.8)) / (tw * 1.6))) * step(19.8, h.y) * step(h.y, 21.0) * sdown(23.0, 23.6, abs(pw.x));
    st += uStripCol * (truss * 0.1 + brace * 0.05) * (0.1 / tw);
    float lamp = exp(-(sq((fract(pw.x / 2.4) - 0.5) * 2.4) + sq(h.y - 19.5)) / sq(max(0.18, pxw))) * sdown(23.0, 23.6, abs(pw.x));
    st += uLogoCol * lamp * 0.9 * (0.5 + 0.5 * uMisc.z);
    vec2 pa = vec2(abs(pw.x) - 12.6 - 0.02 * sq(h.y - 18.0), h.y - 14.4);
    float line = sdown(-pxw, pxw, max(abs(pa.x) - 0.55, abs(pa.y) - 3.7));
    st = mix(st, uStripCol * 0.02 * (0.4 + 0.6 * step(0.12, fract(h.y * 2.2))), line);
    // two towers of three light strips each side, chasing
    for (int s = 0; s < 6; s++) {
      float sx = (s < 3 ? ${(STAGE_X - 15.8).toFixed(1)} : ${(STAGE_X + 15.8).toFixed(1)}) + float(s - (s < 3 ? 1 : 4)) * 1.4;
      float dx = abs(h.x - sx);
      float on = sdown(2.0, 2.3, abs(h.y - 10.5) - 7.0);
      float dots = fract(h.y / 0.5) - 0.5;
      float lit = 0.35 + 0.65 * smoothstep(0.6, 1.0, sin((h.y * 0.25 - uStage.z * 2.0 + float(s) * 0.13) * 6.2831853) * 0.5 + 0.5);
      float w = max(0.12, pxw * 0.8);
      float d = exp(-sq(dx / w)) * (0.25 + 0.75 * sdown(0.15, 0.32 + pxw, abs(dots)));
      st += uStripCol * d * on * lit * 1.6 * (0.12 / w);
    }
    // the deck: a band of light under the screen
    float deck = sdown(0.0, 1.2, abs(h.y - 2.2) - 1.0) * sdown(0.0, 4.0, abs(h.x - (${STAGE_X.toFixed(1)})) - 22.0);
    if (deck > 0.0) st += uWashCol * deck * 0.25 * (0.6 + 0.4 * haze(h));
    // the booth in front of the screen, and the one who plays, nodding on the beat
    vec2 dj = vec2(pw.x, h.y - 3.3);
    float nod = 0.06 * sq(sin(3.14159265 * uPhase)) * uMisc.z;
    float body = min(length(vec2(dj.x, dj.y - 2.72 + nod)) - 0.2, max(length(vec2(dj.x * 0.8, dj.y - 1.62)) - 0.62, -dj.y + 0.9));
    body = min(body, max(abs(dj.x) - 2.6, abs(dj.y - 0.7) - 0.75));
    st = mix(st, vec3(0.002), sdown(-pxw * 0.7, pxw * 0.7, body));
    st += uLogoCol * 0.5 * exp(-sq((dj.y - 1.45) / max(0.05, pxw * 0.7))) * sdown(2.5, 2.7, abs(dj.x)) * (0.05 / max(0.05, pxw * 0.7));
    // the haze over the stage, lit by its lights: a glowing cloud low behind the totem and the crowd
    vec3 toStage = vec3(${STAGE_X.toFixed(1)}, 9.0, ${STAGE_Z.toFixed(1)}) - rf;
    toStage = toStage / max(length(toStage), 1e-4);
    float sa = max(dot(rd, toStage), 0.0);
    float cloud = exp(-(1.0 - sa) * 9.0) * (0.35 + 0.65 * haze(rd * 90.0 + vec3(uStage.w * 0.4, 0.0, 0.0)));
    st += uWashCol * cloud * 0.55 * (0.85 + 0.15 * uStage.x) * sdown(0.12, 0.55, rd.y);
    col += st * own * uMisc.z;
    // the stage stands before the stars
    night *= 1.0 - own * sdown(20.4, 21.4, h.y) * sdown(22.4, 23.4, abs(pw.x));
  }

  // ---- the ground, dark under the crowd; past the last people drawn, their lights run on to the horizon ----
  float gT = 1e9;
  if (rd.y < -1e-4) {
    gT = max(rf.y - 1.45, 0.02) / -rd.y;
    vec3 p = rf + rd * gT;
    vec2 g = p.xz / 1.7, id = floor(g);
    // the crowd that nobody could tell apart from here: its tone, the sign's light on it, the haze over it
    float dB = length(toWorld(p) - uBarW);
    vec3 floorC = (uFogCol * uSignL.z + uStageCol * 0.05) * 0.16 + uSignAvg * uSignL.x * 0.07 / (1.0 + dB * dB * uSignL.y);
    floorC += bandLight(p.xz, vec4(0.5)) * 0.05;
    floorC = mix(floorC * smoothstep(20.0, 60.0, gT), uFogCol * 0.42, 1.0 - exp(-gT * uSignL.w));
    vec4 h = hash42(id);
    float px = uMisc.x * gT / 1.7, py = px / max(-rd.y, 0.02);
    vec2 q = g - id - 0.5 - (h.xy - 0.5) * 0.78;
    vec2 v = rd.xz / max(length(rd.xz), 1e-4);
    vec2 w = vec2(dot(q, vec2(-v.y, v.x)), dot(q, v));
    float r = 0.045, ax = r + px * 0.8, ay = r + py * 0.8;
    float dotL = exp(-sq(w.x / ax) - sq(w.y / ay)) * (r * r) / (ax * ay);
    float even = 3.14159 * r * r;
    float far = smoothstep(0.14, 0.45, py);                         // no light alone any more: their mean, not a cell's own
    vec4 hm = mix(h, vec4(0.5), far);
    vec3 lc = vec3(0.95, 0.97, 1.0) * uGlow.x * 14.0 * (1.0 + 0.9 * uGlow.z) * mix(step(h.z, 0.5) * swell(p.xz), 0.11, far) * upBy(p.xz, hm.w) + bandLight(p.xz, hm) * 22.0;
    float past = smoothstep(${(FAR_CROWD * 0.6).toFixed(1)}, ${FAR_CROWD.toFixed(1)}, gT) * step(-62.0 - 400.0 * uGlow.z, p.z) * exp(-gT * 0.0035);
    vec3 sky = col;
    col = floorC + lc * mix(dotL, even, far) * past * (1.0 + 2.0 * ringAt(length(p.xz)));
    col = mix(col, sky, smoothstep(80.0, 300.0, gT));             // and out into the haze over the horizon
  }

  // ---- beams from the fixtures through the haze, and the lamps they come from ----
  for (int i = 0; i < ${N_BEAMS}; i++) {
    if (dot(uBeamC[i], uBeamC[i]) < 1e-7) continue;
    vec3 c = closest(rf, rd, uBeamO[i], uBeamD[i]);
    float r = 0.09 + c.y * 0.02;
    float I = (exp(-sq(c.z / r)) + 0.1 * exp(-sq(c.z / (r * 6.0)))) * (0.16 / max(r, 0.09)) * exp(-c.y * 0.014);
    vec3 to = uBeamO[i] - rf;
    float dt = length(to), an = length(cross(rd, to / max(dt, 1e-3)));
    if (dot(rd, to) > 0.0 && dt < gT) col += uBeamC[i] * (1.4 * exp(-sq(an * dt / max(0.22, uMisc.x * dt * 1.2))) + 0.05 * exp(-an * 42.0));
    if (I < 0.0015 || c.x > gT) continue;               // the haze's noise only where the beam shows
    col += uBeamC[i] * I * haze(uBeamO[i] + uBeamD[i] * c.y);
  }
  // ---- two laser sheets over the crowd ----
  float pa = uMisc.x;
  for (int i = 0; i < ${2 * N_LASER}; i++) {
    if (dot(uLaserCol, uLaserCol) < 1e-8) break;        // the lasers are off
    vec3 o = uLaserO[i < ${N_LASER} ? 0 : 1];
    vec3 c = closest(rf, rd, o, uLaserD[i]);
    if (c.x > gT) continue;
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
  col += night * (1.0 - 0.75 * exp(-sq(db / 0.75)));                 // (its glare hides the stars next to it)

  gl_FragColor = vec4(col, 1.0);
}
`;

// ---- the crowd: everyone in the field, standing on one endless grid of places. Who stands in a place (their height,
// clothes, hair, whether they hold up a phone or wear a light) comes from the place alone, so three sets of the same
// people, finely, plainly and barely modelled, follow the camera and hand over by distance, and nothing is kept. ----
const PEOPLE_GLSL = /* glsl */ `
attribute vec3 aOff;      // a place, from the middle of the set; z 1: the one who carries the totem
uniform vec4 uGrid;       // the middle place; from and to what distance (m) this set draws
uniform vec2 uWalk;       // how far the crowd has passed us (the totem is carried through it)
uniform vec4 uDance;      // the jump (m), hands up (share of the crowd), their pump on the beat (m), a slow sway (0..1)
uniform vec3 uGrip0, uGrip1; // the carrier's hands on the pole, in the field

vec4 gR, gQ;              // who they are
vec3 gBase;               // where they stand
vec2 gFwd;                // which way they face (x, z)
float gH, gJump, gShown, gHold, gPhone, gCarry, gDist, gBob;
float gBear;              // what they bear on a pole: 0 nothing, 1 a flag, 2 a totem of their own
// a whole number for a place, the same here as on the processor (whoStands, sign-real.ts)
uint placeHash(vec2 c) {
  ivec2 p = ivec2(floor(c + 0.5));
  uint h = (uint(p.x) * 0x27d4eb2du) ^ (uint(p.y) * 0x165667b1u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu; h ^= h >> 13u; h *= 0xc2b2ae35u; return h ^ (h >> 16u);
}
vec3 unit(vec3 v) { return v / max(length(v), 1e-4); }
float bobAt(float ph) { float p = 1.0 - (1.0 - ph) * (1.0 - ph); float s = sin(3.14159265 * p); return s * s; }

void person() {
  gCarry = aOff.z * (1.0 - step(0.5, uGlow.z));
  vec2 cell = uGrid.xy + aOff.xy;
  gR = hash42(cell + 211.0);
  gQ = hash42(cell.yx + 37.0);
  uint bears = (placeHash(cell) / ${PEOPLE}u) % ${BEARERS}u;
  gBear = aOff.z > 0.5 || bears == 0u || bears > 3u ? 0.0 : bears == 3u ? 1.0 : 2.0;
  vec2 p = (cell + 0.5 + (gR.xy - 0.5) * 0.72) * ${CELL.toFixed(2)} + uWalk;
  // the carrier's own room (and, grown, the foot of the sign's pole), and ours: people make way
  float room = mix(0.62, 3.0, uGlow.z);
  float rp = length(p);
  p += p / max(rp, 1e-3) * room * exp(-rp / room * 1.6);
  vec2 dc = p - uCamF.xz;
  float rc = length(dc);
  p += dc / max(rc, 1e-3) * 0.95 * exp(-rc * 1.5) * (1.0 - smoothstep(2.4, 4.0, uCamF.y));
  if (aOff.z > 0.5) { p = vec2(0.3, -0.42); gR = vec4(0.4, 0.4, 0.5, 0.05); gQ = vec4(0.4, 0.0, 0.9, 0.99); }
  gDist = length(vec3(p.x, 1.5, p.y) - uCamF);
  // (towards the last of them they thin out, one by one)
  float last = ${FAR_CROWD.toFixed(1)} * (0.6 + 0.4 * sqrt(fract(gR.w * 57.3)));
  float inSet = aOff.z > 0.5 ? gCarry : step(uGrid.z, gDist) * step(gDist, uGrid.w) * step(gDist, last);
  // nobody stands on the stage, nor in the camera
  gShown = inSet * step(${(STAGE_Z + 7).toFixed(1)} - 400.0 * uGlow.z, p.y) * step(0.62, max(gDist, aOff.z));
  gH = 0.92 + 0.15 * gR.z;
  // they face the stage; the sign, once it is the stage
  vec2 f = mix(unit(vec3(${STAGE_X.toFixed(1)} - p.x, ${STAGE_Z.toFixed(1)} - p.y, 0.0)).xy, -p / max(length(p), 0.5), uGlow.z);
  f = f / max(length(f), 1e-3);
  float a = (gR.w - 0.5) * 0.7;
  gFwd = vec2(f.x * cos(a) - f.y * sin(a), f.x * sin(a) + f.y * cos(a));
  gBob = bobAt(fract(uPhase + gQ.x * 0.13));
  float ring = ringAt(length(p));
  gJump = uDance.x * (0.3 + 0.7 * gQ.x) * gBob * (1.0 - 0.7 * aOff.z) + ring * 0.12;
  gHold = smoothstep(gQ.w, gQ.w + 0.06, uGlow.x * 0.86) * upBy(p, fract(gR.x * 37.7)) * (1.0 - aOff.z) * step(gBear, 0.5);     // a phone goes up, its lamp with it
  gPhone = step(0.001, gHold);
  gBase = vec3(p.x, 0.0, p.y);
}

// an arm (side -1 the left, 1 the right): shoulder, elbow, wrist in the person's own frame (right, up, back)
// a bearer's pole at height y, in their own frame: it leans as they sway, and they pump it on the beat; close to us they
// take it down before we are among them (nothing on a pole is drawn within 7 m)
float poleUp() { return smoothstep(7.0, 10.0, gDist); }
vec3 onPole(float y) { return vec3(0.25 + y * 0.05 * sin(6.2831853 * uGlow.w * 0.125 + gR.y * 6.0), y + uDance.z * 0.9 * (gBob - 0.5) - 3.2 * (1.0 - poleUp()), -0.24); }
vec3 gS, gE, gW, gPole;       // (gPole: the side its elbow points to)
float gUp;
void arm(float side) {
  float hands = uDance.y + ringAt(length(gBase.xz)) * 0.8;
  gUp = smoothstep(gQ.y - 0.12, gQ.y + 0.12, hands * 1.24 - 0.12);
  if (side < 0.0) gUp *= step(0.42, gQ.z);
  gUp *= smoothstep(1.3, 2.3, gDist);   // (right beside us none hangs, cut off, at the picture's edge)
  if (side > 0.0) gUp = max(gUp, gHold);
  gS = vec3(side * 0.185, 1.4 * gH, 0.0);
  float sway = sin(6.2831853 * (uGlow.w * 0.125) + gBase.x * 0.13 + gR.x * 1.2);
  vec3 up = gS + vec3(side * (0.02 + 0.13 * gR.y), 0.46 + 0.1 * gR.x, -0.16 - 0.08 * gR.w);
  up.x += sway * 0.17 * uDance.w;
  up.y -= abs(sway) * 0.03 * uDance.w;
  up += vec3(0.0, 0.1, -0.12) * uDance.z * (gBob - 0.5) * 2.0;
  vec3 low = gS + vec3(side * 0.07, -0.48, -0.1);
  gW = mix(low, up, gUp) + vec3(0.0, 0.0, -0.22 * sin(3.14159265 * gUp));
  if (gBear > 0.5 && side > 0.0) { float k = poleUp(); gUp = mix(gUp, 0.6, k); gW = mix(gW, onPole(1.52), k); }
  if (aOff.z > 0.5) {
    vec3 g = (side > 0.0 ? uGrip0 : uGrip1) - gBase;
    vec2 rt = vec2(-gFwd.y, gFwd.x);
    gW = vec3(dot(g.xz, rt), g.y - gJump, -dot(g.xz, gFwd));
    gUp = 1.0;
  }
  vec3 d = gW - gS;
  float L = length(d), M = 0.56 * gH;
  d = d / max(L, 1e-4);
  L = min(L, M * 0.985);
  gW = gS + d * L;
  vec3 b = mix(vec3(side * 0.3, -0.1, 1.0), vec3(side * 0.9, -0.35, 0.25), gUp);
  gPole = b = unit(b - d * dot(b, d));
  gE = gS + d * L * 0.5 + b * sqrt(max(M * M * 0.25 - L * L * 0.25, 0.0));
}
// their colours: dark clothes mostly, some pale, some bright; skin from deep to fair; hair
void worn(out vec3 cloth, out vec3 skin, out vec3 locks) {
  float s1 = fract(gR.x * 17.3), s2 = fract(gR.y * 23.7), s3 = fract(gQ.z * 31.1);
  cloth = s1 < 0.5 ? vec3(0.05 + 0.08 * s2) : s1 < 0.68 ? vec3(0.62, 0.61, 0.58) : mix(uBandA, uBandB, s2) * 0.5 + 0.04;
  skin = mix(vec3(0.16, 0.085, 0.05), vec3(0.72, 0.48, 0.36), s3);
  locks = s2 < 0.6 ? vec3(0.03, 0.022, 0.018) : s2 < 0.85 ? vec3(0.2, 0.11, 0.05) : vec3(0.5, 0.38, 0.2);
}
vec3 toField(vec3 P) {
  if (aOff.z > 0.5) P *= 1.0 - smoothstep(0.1, 0.45, uGlow.z);              // the carrier: small under it as it grows
  else P.x += (P.y - 0.9) * 0.055 * sin(3.14159265 * uGlow.w + gQ.x * 1.6) * min(1.0, uDance.x * 14.0);   // from foot to foot, two beats a swing
  vec2 rt = vec2(-gFwd.y, gFwd.x);
  vec2 xz = rt * P.x - gFwd * P.z;
  return gBase + vec3(xz.x, P.y + gJump, xz.y);
}
`;

/** The parts a person is modelled of (aPart): what each vertex belongs to. */
const PART = {
  BODY: 0, HEAD: 1,
  ARM_L: 10, ARM_R: 11, HAND_L: 12, HAND_R: 13, PHONE: 14, SCREEN: 15, POLE: 16, FLAG: 17,
} as const;

const PEOPLE_VS = /* glsl */ `
${FIELD_GLSL}
${PEOPLE_GLSL}
attribute float aPart;
varying vec3 vN, vF, vW;
varying vec4 vC;          // the cloth's or the skin's colour; how much of its own light it has
varying vec3 vE;          // that light
varying vec2 vQ;
varying vec4 vL;          // the place on the person (their own frame), and what it is: 0 cloth, 1 skin, 2 hair, 3 a ball, 4 a flag
void main() {
  person();
  vL = vec4(position + gR.xyz * 3.0, 0.0);
  vN = vec3(0.0, 1.0, 0.0); vF = vec3(0.0); vW = vec3(0.0); vC = vec4(0.0); vE = vec3(0.0); vQ = uv;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);        // a part left out: nothing
  if (gShown < 0.5) return;
  int part = int(aPart + 0.5);
  if ((part == ${PART.PHONE} || part == ${PART.SCREEN}) && gPhone < 0.5) return;
  if (part == ${PART.POLE} && (gBear < 0.5 || gDist < 7.0)) return;
  if (part == ${PART.FLAG} && (gBear < 0.5 || gBear > 1.5 || gDist < 7.0)) return;

  vec3 cloth, skin, locks;
  worn(cloth, skin, locks);
  vec3 P, N = normal;
  vec3 c = cloth;
  float e = 0.0;
  if (part == ${PART.BODY}) {
    P = position * vec3(0.92 + 0.2 * gQ.x, gH, 0.95 + 0.2 * gQ.y);
    if (position.y > 1.47) { c = skin; vL.w = 1.0; }
  } else if (part == ${PART.HEAD}) {
    // the head, nodding on the beat, looking up at the sign
    P = position - vec3(0.0, 1.55, 0.0);
    float a = -0.1 - 0.16 * uGlow.z + 0.13 * (0.35 + 0.65 * gQ.z) * gBob * min(1.0, uDance.x * 14.0);
    float t = 0.16 * sin(6.2831853 * (uGlow.w / 16.0 + gR.x)) + 0.1 * (gR.y - 0.5);
    float ca = cos(a), sa = sin(a), ct = cos(t), st = sin(t);
    P.yz = vec2(P.y * ca + P.z * sa, P.z * ca - P.y * sa); N.yz = vec2(N.y * ca + N.z * sa, N.z * ca - N.y * sa);
    P.xy = vec2(P.x * ct - P.y * st, P.y * ct + P.x * st); N.xy = vec2(N.x * ct - N.y * st, N.y * ct + N.x * st);
    P += vec3(0.0, 1.55 * gH, 0.0);
    c = skin;
    vL.w = 1.0;
  } else if (part <= ${PART.ARM_R}) {
    arm(part == ${PART.ARM_L} ? -1.0 : 1.0);
    float t = position.z;
    vec3 d1 = unit(gE - gS), d2 = unit(gW - gE);
    vec3 d = unit(mix(d1, d2, smoothstep(0.7, 1.3, t)));
    vec3 n1 = unit(cross(d, vec3(0.31, 0.12, 0.94))), n2 = cross(d, n1);
    // a soft elbow: a curve from a little before it to a little past it
    float el = clamp((t - 0.65) / 0.7, 0.0, 1.0);
    vec3 e0 = mix(gS, gE, 0.65), e1 = mix(gE, gW, 0.35);
    vec3 bend = mix(mix(e0, gE, el), mix(gE, e1, el), el);
    P = (t < 0.65 ? mix(gS, gE, t) : t > 1.35 ? mix(gE, gW, t - 1.0) : bend) + n1 * position.x + n2 * position.y;
    N = n1 * normal.x + n2 * normal.y;
    float sleeve = gQ.z < 0.55 ? 0.5 : gQ.z < 0.8 ? 0.12 : 1.86;
    c = t < sleeve ? cloth : skin;
    vL.w = t < sleeve ? 0.0 : 1.0;
    if (t > 1.7 && t < 1.9 && gR.y > 0.35 && part == ${PART.ARM_R}) e = 2.0;     // a wristband
  } else if (part <= ${PART.SCREEN}) {
    float side = part == ${PART.HAND_L} ? -1.0 : 1.0;
    arm(side);
    vec3 Y = unit(gW - gE), X = unit(cross(Y, vec3(0.0, 0.05, 1.0))), Z = cross(X, Y);
    vec3 q = position;
    if (part <= ${PART.HAND_R}) {
      q.x *= side;
      float fist = gR.z < 0.3 && gPhone < 0.5 ? 1.0 : (side > 0.0 ? gPhone * 0.8 : 0.0);
      fist = max(fist, 1.0 - gUp);
      if (aOff.z > 0.5) fist = 1.0;
      if (q.y > 0.085) { float k = q.y - 0.085; q.y = 0.085 + k * mix(1.0, 0.25, fist); q.z -= k * 0.5 * fist; q.x *= mix(1.0, 0.8, fist); }
      c = skin; vL.w = 1.0;
      N = vec3(N.x * side, N.yz);
    } else {
      if (gR.y > 0.6) { q = vec3(q.y - 0.1, 0.1 - q.x, q.z); q.y += 0.03; }     // held on its side
      c = vec3(0.02);
      if (part == ${PART.SCREEN}) e = 3.0;
    }
    P = gW + X * q.x + Y * q.y + Z * q.z;
    N = X * N.x + Y * N.y + Z * N.z;
  } else {
    // a flag on its pole, or the pole of a totem
    float up = gBear > 1.5 ? (${TOTEM_POLE}) / 3.35 : 0.86 + 0.3 * gR.x;
    P = position + onPole(position.y * up) - vec3(0.0, position.y, 0.0);
    if (part == ${PART.FLAG}) {
      float k = position.x;
      float ph = k * 5.0 - 6.2831853 * uGlow.w * 0.25 + gR.x * 9.0;
      P.z += sin(ph) * 0.12 * k; P.y += cos(ph * 0.75) * 0.05 * k - 0.12 * k * k;
      N = normalize(vec3(-cos(ph) * 0.6, 0.1, 1.0));
      c = mix(uBandA, uBandB, step(0.5, gR.y));
      vL.w = 4.0;
    } else c = vec3(0.3);
    if (gBear < 1.5) P.y -= 4.0 * smoothstep(3.5, 7.0, uCamF.y);  // a flag is taken down when seen from high up
  }
  vec3 F = toField(P);
  vec2 rt = vec2(-gFwd.y, gFwd.x);
  vN = vec3(rt.x * N.x - gFwd.x * N.z, N.y, rt.y * N.x - gFwd.y * N.z);
  vF = F;
  vW = toWorld(F);
  // far off, faces and hands are what is seen of them
  float away = smoothstep(9.0, 26.0, gDist);
  c *= vL.w > 0.5 && vL.w < 1.5 ? 1.0 + 0.9 * away : 1.0 - 0.45 * away;
  vC = vec4(c, e);
  if (e > 0.5) vE = e < 2.5 ? bandLight(gBase.xz, gR) * 1.6 : vec3(0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;
const PEOPLE_FS = /* glsl */ `
uniform vec3 uStageW, uStageCol, uBarA, uBarB, uBarN, uFogCol;
uniform vec4 uSignL;      // the sign's light on the field: its power, how fast it falls off, the light all round, the fog
varying vec3 vN, vF, vW;
varying vec4 vC;
varying vec3 vE;
varying vec2 vQ;
varying vec4 vL;
#ifdef REAL
uniform sampler2D uWear, uHair;     // cloth and skin: how light (0.5: as light as most of it), the folds; hair: how light, how much
#endif
#ifdef THING
uniform sampler2D uThing, uThingN;  // a totem's own colours and bumps
#endif
#if defined(REAL) || defined(THING)
// the way the surface points with a picture's bumps on it (b: -1..1), from how the place and the picture run over the screen
vec3 bumped(vec3 N, vec2 b, vec3 px, vec3 py, vec2 qx, vec2 qy) {
  vec3 r1 = cross(py, N), r2 = cross(N, px);
  float det = dot(px, r1);
  vec3 su = (r1 * qx.x + r2 * qy.x) * sign(det), sv = (r1 * qx.y + r2 * qy.y) * sign(det);
  N += (su * b.x - sv * b.y) * inversesqrt(max(max(dot(su, su), dot(sv, sv)), 1e-12));
  return N / max(length(N), 1e-4);
}
#endif
${SDOWN}
${LIGHT_GLSL}
${FIELD_GLSL}
void main() {
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V = V / max(dist, 1e-5);
  vec3 N = vN / max(length(vN), 1e-4);
  if (dot(N, V) < 0.0) N = -N;
  float nearBy = 1.0 - smoothstep(4.0, 11.0, length(vF - uCamF));
  vec3 alb = vC.rgb;
  float cover = 1.0;
#ifdef REAL
  // (the pictures are read before any branch: their small copies need the neighbours)
  vec4 wear = texture2D(uWear, vQ), hair = texture2D(uHair, vQ);
  vec3 px = dFdx(vF), py = dFdy(vF);
  vec2 qx = dFdx(vQ), qy = dFdy(vQ);
  float tone = 2.0 * pow(vL.w > 1.5 && vL.w < 2.5 ? hair.r : wear.r, 2.2);
  if (vL.w < 2.5) alb *= tone;
  // the nearest stand darker, against the light
  alb *= 1.0 - 0.68 * (1.0 - smoothstep(1.2, 5.0, length(vF - uCamF)));
  if (vL.w < 0.5) {
    // the cloth's own folds
    N = bumped(N, (wear.gb - 0.5) * 1.8 * nearBy, px, py, qx, qy);
  } else if (vL.w > 1.5 && vL.w < 2.5) {
    cover = hair.a;
    N = N + vec3(tone - 1.0, 0.0, 1.0 - tone) * 0.25 * nearBy;
    N = N / max(length(N), 1e-4);
  }
#elif defined(THING)
  vec3 px = dFdx(vF), py = dFdy(vF);
  vec2 qx = dFdx(vQ), qy = dFdy(vQ);
  alb = texture2D(uThing, vQ).rgb;
  N = bumped(N, (texture2D(uThingN, vQ).rg - 0.5) * 2.0, px, py, qx, qy);
#else
  if (vC.w < 0.5 && vL.w > 2.5) {
    if (vL.w > 3.5) {
      // a flag: two white chevrons on its colour (nobody's country)
      float v = vQ.x + abs(vQ.y - 0.5) * 0.7;
      alb = mix(alb, vec3(0.8), max(step(abs(v - 0.42), 0.07), step(abs(v - 0.78), 0.07)));
      nearBy = 0.0;
    } else if (vL.w > 2.5) {
      // a beach ball: six panels, every other one white, and its caps
      float cap = step(0.44, abs(vQ.y - 0.5));
      alb = mix(mix(alb * 1.8 + 0.04, vec3(0.95), step(0.5, fract(vQ.x * 3.0))), vec3(0.95), cap);
      nearBy = 0.0;
    }
  }
#endif
  float fres = 1.0 - clamp(dot(N, V), 0.0, 1.0);
  float rim = fres * fres * fres * fres * (vL.w > 1.5 && vL.w < 2.5 ? 1.7 : 1.0);
  // the stage's light from the front: it catches their edges; a little light all round
  float st = dot(N, uStageW);
  vec3 col = alb * (uFogCol * uSignL.z + uStageCol * 0.1 * max(st * 0.7 + 0.3, 0.0)) + uStageCol * rim * smoothstep(-0.25, 0.7, st) * 0.6;
#ifdef THING
  col += alb * vE * (0.75 - 0.25 * N.y) + alb * uFogCol * 0.6;       // its own string of lights, round it and under it
#endif
  // a ball, a flag: thin, the stage's light comes through them
  if (vL.w > 2.5 && vL.w < 4.5) col += alb * (uStageCol * 0.2 * (0.6 + 0.4 * st) + uFogCol * 0.5);
#if !defined(REAL) && !defined(THING)
  if (vL.w > 2.5 && vL.w < 3.5) {
    // a ball is thin vinyl full of air: darker where one looks through more of it, its seams welded, a shine of the stage and of the sky on it
    float seam = smoothstep(0.0, 0.012, abs(fract(vQ.x * 6.0 + 0.5) - 0.5) / 6.0 * sin(3.14159265 * vQ.y)), puff = 0.5 + 0.5 * N.y;
    col *= (0.42 + 0.58 * puff) * (0.8 + 0.2 * seam) * (1.0 - 0.35 * fres);
    vec3 R = reflect(-V, N);
    col += uStageCol * (1.6 * pow(max(dot(R, normalize(uStageW + vec3(0.0, 0.35, 0.0))), 0.0), 60.0) + 0.25 * pow(max(dot(R, uStageW), 0.0), 6.0)) + (uFogCol * 1.2 + uStageCol * 0.12) * fres * fres;
  }
#endif
  // the sign's light: from the nearest stretch of the bar, out of the face on this side
  vec3 ba = uBarB - uBarA;
  float s = clamp(dot(vW - uBarA, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  vec3 L = uBarA + ba * s - vW;
  float d = length(L);
  L = L / max(d, 1e-4);
  float side = dot(-L, uBarN);
  vec3 sc = barLight((s * 2.0 - 1.0) * ${WIN_X.toFixed(4)} * (side < 0.0 ? -1.0 : 1.0), 1.0) * (0.22 + 0.78 * abs(side)) * uSignL.x / (1.0 + d * d * uSignL.y);
  float nl = dot(N, L);
  // (skin lets a little of it through at its edge)
  float wrap = vL.w > 0.5 && vL.w < 1.5 ? 0.24 : 0.12;
  col += sc * (alb * max(nl * (1.0 - wrap) + wrap, 0.0) + rim * smoothstep(-0.35, 0.6, nl) * 0.5);
#if !defined(REAL) && !defined(THING)
  if (vL.w > 2.5 && vL.w < 3.5) col += sc * (2.2 * pow(max(dot(reflect(-V, N), L), 0.0), 36.0) + 0.25 * pow(max(dot(reflect(-V, N), L), 0.0), 5.0));     // the sign itself, in its shine
#endif
  // the wristbands round them light their heads and shoulders; the ring of light runs out through them from the drop
  if (uGlow.y > 0.004) col += bandLight(vF.xz, vec4(0.5)) * (0.1 + alb) * 0.3 * (0.3 + 0.7 * max(N.y, 0.0)) * smoothstep(1.0, 1.7, vF.y);
  col += (alb * 0.8 + rim * 0.6) * uBandA * ringAt(length(vF.xz)) * 1.4;
  if (vC.w > 2.5) {
    // a phone's screen: the sign, small, in a dark picture
    vec2 q = vQ.yx - vec2(0.5, 0.56);                 // along the phone's long side
    float word = sdown(0.028, 0.045, abs(q.y)) * sdown(0.3, 0.34, abs(q.x)) * (0.5 + 0.5 * step(0.4, fract(q.x * 8.0)));
    col = uFogCol * 0.12 + vec3(0.9, 0.95, 1.0) * word * 1.1 + mix(vec3(0.012, 0.014, 0.02), uFogCol, 0.5) * exp(-dot(q, q) * 14.0);
  } else if (vC.w > 1.5) col += vE;
  // the haze between them and us
  float fog = 1.0 - exp(-length(vF - uCamF) * uSignL.w);
  col = mix(col, uFogCol * 0.42, fog);
  gl_FragColor = vec4(col, cover);
}
`;

// ---- beach balls over the crowd: each hops from hands to hands, landing on the beat, for ever (a known path: the
// places come from the count of its hops) ----
const BALL_VS = /* glsl */ `
${FIELD_GLSL}
uniform float uHops;      // hops since the music's beat 0 (one every four beats), modulo 4096
uniform float uBalls;     // how many are out (0..1)
uniform vec4 uToss;       // the one that is thrown across before the sign: where it is (field), how big it is (0: none in the air)
attribute vec4 aSeed;
varying vec3 vN, vF, vW;
varying vec4 vC;
varying vec3 vE;
varying vec2 vQ;
varying vec4 vL;
vec2 spot(float n) { vec4 h = hash42(vec2(aSeed.x * 311.0, mod(n, 4096.0) * 1.37 + 5.0)); return vec2((h.x - 0.5) * 15.0, 3.0 - h.y * 15.0); }
void main() {
  float t = uHops + floor(aSeed.y * 4.0) * 0.25, n = floor(t), u = t - n;
  vec2 p = mix(spot(n), spot(n + 1.0), u);
  float R = (0.2 + 0.18 * aSeed.z) * smoothstep(aSeed.x * 0.8, aSeed.x * 0.8 + 0.2, uBalls);
  float h = 2.15 + R + (0.8 + 0.7 * aSeed.w) * 4.0 * u * (1.0 - u);
  float a = t * 5.0 + aSeed.x * 40.0, ca = cos(a), sa = sin(a);
  vec3 q = position;
  q.yz = vec2(q.y * ca - q.z * sa, q.z * ca + q.y * sa);
  q.xy = vec2(q.x * 0.8 - q.y * 0.6, q.y * 0.8 + q.x * 0.6);
  if (aSeed.w > 1.5) { R = uToss.w; p = uToss.xz; h = uToss.y; }
  vN = q; vF = vec3(p.x, h, p.y) + q * R; vW = toWorld(vF);
  vC = vec4(uBandB, 0.0); vE = vec3(0.0); vQ = uv; vL = vec4(q, 3.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;

// ---- their lights: a phone's lamp held up, a band on a wrist, each a point with a halo ----
const LAMP_VS = /* glsl */ `
${FIELD_GLSL}
${PEOPLE_GLSL}
uniform float uPx;
varying vec3 vCol;
varying vec2 vP;
void main() {
  person();
  vCol = vec3(0.0); vP = position.xy * 2.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (gShown < 0.5 || aOff.z > 0.5) return;
  bool band = gPhone < 0.5;
  if (band && (uGlow.y < 0.004 || gR.y < 0.35)) return;
  arm(1.0);
  vec3 F = toField(gW + unit(gW - gE) * (band ? -0.02 : 0.2));
  vec4 mv = viewMatrix * vec4(toWorld(F), 1.0);
  float z = -mv.z * uFld.w;                                  // metres of the field away
  if (z < 0.5) return;                                       // behind us or on the lens: no lamp (its quad would fill the frame)
  float ppm = uPx / z;
  float core = band ? 0.035 : 0.03;
  float R = max(core * ppm, band ? 1.0 : 0.75), halo = band ? 3.2 : 5.5;
  float seen = min(1.0, core * core * ppm * ppm / (R * R));   // a lamp smaller than a pixel: dimmer, not bigger
  if (band) vCol = bandLight(gBase.xz, gR) * (0.35 + 0.65 * gUp) * (2.4 + 11.0 * smoothstep(8.0, 45.0, z));
  else {
    float tw = 0.75 + 0.25 * sin(uTime * (0.6 + gR.x) + gR.z * 40.0);
    vCol = mix(vec3(0.8, 0.9, 1.0), vec3(1.0, 0.9, 0.74), step(0.7, gR.w)) * tw * (1.5 + 2.2 * gR.x) * (1.0 + 2.2 * uGlow.z * smoothstep(12.0, 45.0, z)) * swell(gBase.xz) * gHold;
  }
  float close = 1.0 - smoothstep(2.0, 9.0, z);               // one close by must not outshine the sign
  halo *= 1.0 - 0.5 * close;
  vCol *= (1.0 - 0.55 * close) * max(seen, 0.2) * exp(-z * 0.005) * smoothstep(0.5, 1.4, z) * (1.0 + 1.5 * ringAt(length(gBase.xz)));
  mv.xyz *= 1.0 - 0.06 / z;                                  // in front of the hand that holds it
  mv.xy += vP * R * halo / uPx * -mv.z;
  gl_Position = projectionMatrix * mv;
  vP *= halo;
}
`;
const LAMP_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vP;
void main() {
  float r = length(vP);
  float a = exp(-r * r * 1.2) + 0.05 * max(exp(-r * 0.9) - 0.02, 0.0);
  gl_FragColor = vec4(vCol * a, 1.0);
}
`;

// ---- soap bubbles drifting round the totem, and motes of dust in the light ----
const BUBBLE_VS = /* glsl */ `
attribute vec4 aSeed;     // home x, y, z in the box (0..1), size
uniform vec3 uBoxO, uBoxS;
uniform vec3 uDrift;
uniform float uMany;      // the share of them in the air
varying vec2 vQ;
varying float vFade;
varying float vSeed;
void main() {
  vec3 h = aSeed.xyz + uDrift * (0.6 + 0.4 * aSeed.w) + vec3(sin(uTime * 0.7 + aSeed.x * 40.0), sin(uTime * 0.5 + aSeed.y * 30.0), cos(uTime * 0.6 + aSeed.z * 20.0)) * 0.01;
  vec3 f = fract(h);
  // a bubble crossing the box's wrap is invisible there
  vFade = smoothstep(0.0, 0.1, f.x) * smoothstep(0.0, 0.1, 1.0 - f.x) * smoothstep(0.0, 0.1, f.y) * smoothstep(0.0, 0.1, 1.0 - f.y) * smoothstep(0.0, 0.1, f.z) * smoothstep(0.0, 0.1, 1.0 - f.z);
  float turn = fract(aSeed.w * 41.7 + aSeed.x * 13.0);
  vFade *= smoothstep(turn - 0.04, turn + 0.04, uMany * 1.08 - 0.04);
  vec3 wp = uBoxO + f * uBoxS;
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  float size = 0.022 + aSeed.w * aSeed.w * 0.085;
  // it wobbles as it goes
  vec2 wob = 1.0 + 0.06 * vec2(sin(uTime * 2.1 + aSeed.x * 60.0), -sin(uTime * 2.1 + aSeed.x * 60.0));
  mv.xy += position.xy * wob * size * 2.0;
  vQ = position.xy * 2.0;
  vSeed = aSeed.w + aSeed.x;
  // near the lens: fade (a bubble on it would fill the frame)
  vFade *= smoothstep(0.35, 0.9, -mv.z);
  gl_Position = vFade < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;   // one that shows nothing covers nothing
}
`;
const BUBBLE_FS = /* glsl */ `
uniform vec3 uStageCol, uSignAvg, uBandA, uBandB;
uniform float uGain;
varying vec2 vQ;
varying float vFade;
varying float vSeed;
float sdown(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }
float sqx(float x) { return x * x; }
float spot(vec2 q, vec2 c, vec2 s) { vec2 d = (q - c) / s; return exp(-dot(d, d)); }
void main() {
  float r = length(vQ);
  if (r > 1.0) discard;
  float z = sqrt(max(1.0 - r * r, 0.0));
  float edge = pow(1.0 - z, 2.2) * sdown(0.96, 1.0, r);
  // the film, thinner at the top and draining down: its colours run in slow bands
  float thick = 1.3 + vQ.y * 0.8 + 0.16 * sin(vQ.x * 2.4 + vSeed * 20.0 + uTime * 0.5) + 0.12 * sin(vQ.y * 4.0 + vQ.x * 1.3 - uTime * 0.4 + vSeed * 7.0) + (1.0 - z) * 0.8;
  vec3 irid = 0.5 + 0.5 * cos(6.2831853 * (thick + vSeed + vec3(0.0, 0.33, 0.67)));
  vec3 lit = uStageCol * 0.35 + uSignAvg * 0.8 + 0.03;
  vec3 col = irid * lit * (edge * 1.5 + 0.05 * sdown(0.7, 1.0, r));
  // what it mirrors: the sign as a small bent bar above, upside down below; the lamps of the field round its foot
  vec2 up = vQ - vec2(-0.12, 0.5), dn = vQ - vec2(0.14, -0.52);
  up.y += up.x * up.x * 0.7; dn.y -= dn.x * dn.x * 0.7;
  col += uSignAvg * (exp(-sqx(up.y / 0.05)) * sdown(0.2, 0.34, abs(up.x)) * 1.5 + exp(-sqx(dn.y / 0.035)) * sdown(0.12, 0.24, abs(dn.x)) * 0.7);
  col += (uBandA * spot(vQ, vec2(-0.5, -0.45), vec2(0.05)) + uBandB * spot(vQ, vec2(0.55, -0.35), vec2(0.045)) + vec3(1.0) * spot(vQ, vec2(-0.45, 0.42), vec2(0.045)) * 0.8) * 0.8;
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

// ---- confetti: a box of it round the camera, falling for as long as it is thrown, and the cannons at the sign's foot
// (each shot a known flight from the beat it was fired on: nothing is kept) ----
const CONFETTI_VS = /* glsl */ `
${FIELD_GLSL}
attribute vec4 aSeed;
uniform vec4 uConf;       // how much is in the air (0..1), how far it has fallen (m), seconds since the last shot, its size
uniform vec3 uBarA, uBarB;
uniform float uPx;
varying vec3 vN, vW;
varying vec3 vC;
varying float vFade;
void main() {
  vec4 r = hash42(aSeed.xz * 371.0 + 11.0);
  vec3 F;
  vFade = 1.0;
  float size = 0.022 + 0.026 * r.x;
#ifdef CANNON
  float t = uConf.z - r.y * 0.12;
  // four cannons on each side of the pole's foot: up and out, slowed by the air, then down at a flutter
  float n = floor(aSeed.x * 8.0), side = n < 4.0 ? -1.0 : 1.0, i = mod(n, 4.0);
  // (behind the sign, so that no flake of theirs flies across the word)
  vec3 o = vec3(side * (4.0 + i * 4.2), 1.6, -4.0);
  float an = r.z * 6.2831853, sp = 0.32 * sqrt(r.w);
  vec3 dir = normalize(vec3(cos(an) * sp - side * 0.1, 1.0, sin(an) * sp - 0.2));
  float v0 = (30.0 + 24.0 * aSeed.y) * uConf.w, k = 1.5;
  F = o + dir * v0 * (1.0 - exp(-k * max(t, 0.0))) / k;
  F.y -= 1.5 * max(t - 0.7, 0.0) * (0.75 + 0.5 * r.x);
  F.xz += vec2(sin(t * 1.3 + r.x * 20.0), cos(t * 1.1 + r.y * 20.0)) * 0.5 * smoothstep(0.6, 2.0, t);
  vFade = t <= 0.0 || F.y < 1.2 ? 0.0 : 1.0 - smoothstep(3.4, 5.0, t);       // gone before the next shot can come
  size *= 6.0;
#else
  vec3 b = aSeed.w < 0.45 ? vec3(9.0, 7.0, 9.0) : vec3(46.0, 24.0, 46.0);
  size *= aSeed.w < 0.45 ? 0.75 : 1.9;
  F = aSeed.xyz * b;
  F.y -= uConf.y * (0.8 + 0.4 * r.x);
  F.xz += vec2(sin(uTime * 1.2 + r.x * 30.0), cos(uTime * 1.0 + r.y * 30.0)) * 0.22;
  vec3 q = mod(F - uCamF + 0.5 * b, b) - 0.5 * b;
  vec3 e = 1.0 - smoothstep(0.4, 0.5, abs(q) / b);
  F = uCamF + q;
  vFade = e.x * e.y * e.z * step(r.y, uConf.x) * step(1.0, F.y);
#endif
  float z = length(F - uCamF);
  vFade *= smoothstep(1.2, 2.4, z);
  vN = vec3(0.0, 1.0, 0.0); vW = vec3(0.0); vC = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (vFade <= 0.002) return;
  // a flake: a small strip tumbling about its own axis
  float a = uTime * (3.0 + 5.0 * r.w) + r.x * 50.0, ya = r.z * 6.2831853 + uTime * 0.6;
  vec3 ax = vec3(cos(ya), 0.35 * sin(a * 0.31), sin(ya));
  ax = normalize(ax);
  vec3 up = cross(ax, vec3(0.0, 1.0, 0.0));
  up = up / max(length(up), 1e-4);
  vec3 bk = cross(ax, up);
  vec3 w = up * cos(a) + bk * sin(a);
  vN = cross(ax, w);
  // never thinner than a pixel: fainter
  float ppm = uPx / max(z, 0.1);
  float px = size * ppm, grow = max(1.0, 1.3 / max(px, 1e-3));
  vFade *= 1.0 / (grow * grow);
  F += (ax * position.x + w * position.y * 0.62) * size * 2.0 * grow;
  vW = toWorld(F);
  vC = r.x < 0.4 ? vec3(0.85) : r.x < 0.7 ? uBandA * 1.1 : uBandB * 1.1;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;
const CONFETTI_FS = /* glsl */ `
uniform vec3 uStageW, uStageCol, uBarA, uBarB, uFogCol;
uniform vec4 uSignL;
varying vec3 vN, vW;
varying vec3 vC;
varying float vFade;
${LIGHT_GLSL}
void main() {
  vec3 N = vN / max(length(vN), 1e-4);
  vec3 V = cameraPosition - vW;
  V = V / max(length(V), 1e-5);
  vec3 ba = uBarB - uBarA;
  float s = clamp(dot(vW - uBarA, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  vec3 L = uBarA + ba * s - vW;
  float d = length(L);
  L = L / max(d, 1e-4);
  vec3 sc = barLight((s * 2.0 - 1.0) * ${WIN_X.toFixed(4)}, 1.0) * uSignL.x / (1.0 + d * d * uSignL.y);
  // paper: lit from either side; foil: it flashes as it turns
  float lit = 0.25 + 0.75 * abs(dot(N, L));
  vec3 H = L + V;
  H = H / max(length(H), 1e-4);
  float foil = pow(abs(dot(N, H)), 40.0);
  vec3 col = vC * (sc * lit * 0.8 + uStageCol * (0.12 + 0.3 * abs(dot(N, uStageW))) + uFogCol * 0.25) + (sc * 1.6 + uStageCol * 0.4) * foil;
  gl_FragColor = vec4(min(col, vec3(4.0)), clamp(vFade, 0.0, 1.0));
}
`;

// ---- jets of cold smoke at the sign's foot, fired with the cannons ----
const JET_VS = /* glsl */ `
${FIELD_GLSL}
attribute vec4 aSeed;     // which jet (0..1), which puff of it (0..1), two of its own
uniform vec4 uConf;
varying vec2 vP;
varying vec4 vQ;
varying float vAl;
void main() {
  float n = floor(aSeed.x * 10.0), side = n < 5.0 ? -1.0 : 1.0, i = mod(n, 5.0);
  float t = uConf.z - aSeed.y * 1.05;                        // a puff every few hundredths of a second for a second
  vP = position.xy * 2.0; vQ = vec4(aSeed.zw * 50.0, aSeed.y, t); vAl = 0.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (t <= 0.0 || t > 2.6 || uGlow.z < 0.3) return;
  vec3 F = vec3(side * (3.0 + i * 3.6), 1.8, 2.2);
  float rise = 13.0 * uConf.w * (1.0 - exp(-2.3 * t));
  F += vec3((aSeed.z - 0.5) * rise * 0.16 - side * rise * 0.05, rise, (aSeed.w - 0.5) * rise * 0.16 + rise * 0.1);
  float R = 0.45 + 2.6 * (1.0 - exp(-1.5 * t));
  vAl = smoothstep(0.0, 0.05, t) * exp(-2.1 * t) * (1.0 - smoothstep(1.8, 2.6, t));
  vec4 mv = viewMatrix * vec4(toWorld(F), 1.0);
  mv.xy += vP * R / uFld.w;
  vAl *= smoothstep(4.0, 11.0, -mv.z * uFld.w) * smoothstep(0.3, 0.8, uGlow.z);
  if (vAl > 0.003) gl_Position = projectionMatrix * mv;      // one that shows nothing covers nothing
}
`;
const JET_FS = /* glsl */ `
uniform vec3 uSignAvg, uStageCol;
uniform vec4 uSignL;
varying vec2 vP;
varying vec4 vQ;
varying float vAl;
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float r = length(vP);
  float n = n2(vP * 1.7 + vQ.xy) * 0.6 + n2(vP * 4.0 + vQ.yx - vQ.w * 0.8) * 0.4;
  float a = (1.0 - smoothstep(0.25, 1.0, r + (n - 0.5) * 0.9)) * vAl;
  vec3 c = uSignAvg * uSignL.x * 0.22 + uStageCol * 0.5 + 0.12;
  gl_FragColor = vec4(min(c, vec3(1.6)) * (0.55 + 0.6 * n), a * 0.32);
}
`;

// ---- the stars, over the field when its own lights are down ----
const STAR_VS = /* glsl */ `
attribute float aMag;
uniform float uStars, uPx;
varying float vA;
void main() {
  vec4 p = viewMatrix * vec4(cameraPosition + position * 200.0, 1.0);
  float tw = 0.7 + 0.3 * sin(uTime * (0.8 + fract(aMag * 91.0) * 1.7) + aMag * 700.0);
  vA = uStars * tw * aMag * aMag * smoothstep(0.02, 0.3, position.y);
  gl_PointSize = uPx * 0.0011 * (0.8 + aMag);
  gl_Position = vA < 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * p;
}
`;
const STAR_FS = /* glsl */ `
varying float vA;
void main() { vec2 d = gl_PointCoord - 0.5; gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * vA * exp(-dot(d, d) * 14.0), 1.0); }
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

/** The fur of the pole, and of the bar within `reach` (m) of its left end: for the scene's hint, which shows no more of the sign. */
function furFor(fds: FurData[], reach: number): THREE.InstancedBufferGeometry {
  return furGeometry(fds.map(function (fd) {
    const near: FurData = { root: [], dir: [], p: [], q: [] };
    for (let i = 0; i < fd.p.length / 4; i++) {
      if (fd.root[i * 3] > -BAR_X + reach) continue;
      near.root.push(...fd.root.slice(i * 3, i * 3 + 3)); near.dir.push(...fd.dir.slice(i * 3, i * 3 + 3));
      near.p.push(...fd.p.slice(i * 4, i * 4 + 4)); near.q.push(...fd.q.slice(i * 4, i * 4 + 4));
    }
    return near;
  }), 10);
}

// ---------------------------------------------------------------------------------------------------------
// Modelling the people (once): every part of a person that anyone may have, tagged with what it belongs to (PART).
// The person's own frame: x right, y up from the ground, z back (they face -z); an arm's x, y are its round and z
// how far along it (0 the shoulder, 1 the elbow, 2 the wrist); a hand's y runs on from the wrist, z towards its back.
// ---------------------------------------------------------------------------------------------------------

class Mould {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; part: number[] = []; idx: number[] = [];
  private vert(part: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.pos.push(x, y, z); this.nor.push(nx / l, ny / l, nz / l); this.uv.push(u, v); this.part.push(part);
    return this.part.length - 1;
  }
  private grid(nu: number, nv: number, at: (u: number, v: number) => number): void {
    const id: number[][] = [];
    for (let j = 0; j <= nv; j++) { id.push([]); for (let i = 0; i <= nu; i++) id[j].push(at(i / nu, j / nv)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) this.idx.push(id[j][i], id[j][i + 1], id[j + 1][i + 1], id[j][i], id[j + 1][i + 1], id[j + 1][i]);
  }
  /** An egg, or the part of one from `lo` to `hi` (0 its top, 1 its foot), its rim lower at the back by `nape`. */
  egg(part: number, c: [number, number, number], r: [number, number, number], nu: number, nv: number, lo = 0, hi = 1, nape = 0): void {
    this.grid(nu, nv, (u, v) => {
      const a = u * Math.PI * 2, b = (lo + (hi - lo) * v) * Math.PI;
      const x = Math.sin(b) * Math.cos(a), y = Math.cos(b), z = Math.sin(b) * Math.sin(a);
      return this.vert(part, c[0] + x * r[0], c[1] + y * r[1] - nape * Math.max(0, z + 0.35) * v, c[2] + z * r[2], x / r[0], y / r[1], z / r[2], u, v);
    });
  }
  /** A turned shape: rows of [y, x radius, z radius] from its foot up. */
  turned(part: number, rows: Array<[number, number, number]>, nu: number, cx = 0, cz = 0): void {
    this.grid(nu, rows.length - 1, (u, v) => {
      const j = Math.round(v * (rows.length - 1)), a = u * Math.PI * 2;
      const p = rows[Math.max(0, j - 1)], q = rows[Math.min(rows.length - 1, j + 1)], w = rows[j];
      const slope = (p[1] - q[1]) / Math.max(1e-3, q[0] - p[0]);
      return this.vert(part, cx + Math.cos(a) * w[1], w[0], cz + Math.sin(a) * w[2], Math.cos(a) / Math.max(w[1], 0.01) * 0.1, slope * 0.8, Math.sin(a) / Math.max(w[2], 0.01) * 0.1);
    });
  }
  /** An arm: its round at each place along it (0 the shoulder, 1 the elbow, 2 the wrist). */
  arm(part: number, nu: number, nv: number): void {
    this.grid(nu, nv, (u, v) => {
      const a = u * Math.PI * 2, t = v * 2;
      const r = t < 1 ? 0.056 - 0.013 * t : 0.043 - 0.015 * (t - 1);
      return this.vert(part, Math.cos(a) * r, Math.sin(a) * r, t, Math.cos(a), Math.sin(a), 0);
    });
  }
  /** A finger from a to b. */
  finger(part: number, a: [number, number, number], b: [number, number, number], r: number, nu: number): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const x = new THREE.Vector3(0, 0, 1).cross(d).normalize(), y = new THREE.Vector3().crossVectors(d, x);
    this.grid(nu, 3, (u, v) => {
      const k = u * Math.PI * 2, c = Math.cos(k), s = Math.sin(k), w = v > 0.99 ? 0.15 : 1 - 0.18 * v, e = v > 0.99 ? 1.06 : v * 1.4;
      const t = Math.min(e, 1.06);
      return this.vert(part, a[0] + (b[0] - a[0]) * t + (x.x * c + y.x * s) * r * w, a[1] + (b[1] - a[1]) * t + (x.y * c + y.y * s) * r * w,
        a[2] + (b[2] - a[2]) * t + (x.z * c + y.z * s) * r * w, x.x * c + y.x * s + d.x * (v > 0.99 ? 2 : 0), x.y * c + y.y * s + d.y * (v > 0.99 ? 2 : 0), x.z * c + y.z * s);
    });
  }
  box(part: number, c: [number, number, number], h: [number, number, number]): void {
    for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) {
      const n = [0, 0, 0]; n[ax] = s;
      const b = (ax + 1) % 3, d = (ax + 2) % 3, id: number[] = [];
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = [c[0], c[1], c[2]]; p[ax] += s * h[ax]; p[b] += i * h[b]; p[d] += j * h[d];
        id.push(this.vert(part, p[0], p[1], p[2], n[0], n[1], n[2]));
      }
      this.idx.push(id[0], id[1], id[2], id[0], id[2], id[3]);
    }
  }
  /** A flat sheet of x0..x1 by y0..y1 at z, its uv 0..1 across. */
  sheet(part: number, x0: number, x1: number, y0: number, y1: number, z: number, nu: number, nv: number, flagX = false): void {
    this.grid(nu, nv, (u, v) => this.vert(part, flagX ? u * (x1 - x0) + x0 : x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, z, 0, 0, 1, u, v));
  }
  /** One mesh of them, a copy at every place of `off` (a place's x and z from the middle one, and 1 for the carrier). */
  geometry(off: Float32Array): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setIndex(this.idx);
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
    g.instanceCount = off.length / 3;
    return g;
  }
}

/** A person far out in the field, barely modelled (the rows round us are real: sign-real.ts). */
export function mouldPerson(): Mould {
  const m = new Mould(), P = PART;
  m.turned(P.BODY, [[0.8, 0.16, 0.11], [1.38, 0.2, 0.11], [1.56, 0.045, 0.045]], 5);
  m.egg(P.HEAD, [0, 1.68, 0], [0.09, 0.13, 0.105], 5, 2);
  m.arm(P.ARM_L, 3, 2); m.arm(P.ARM_R, 3, 2);
  m.sheet(P.HAND_L, -0.045, 0.045, 0, 0.17, 0, 1, 1); m.sheet(P.HAND_R, -0.045, 0.045, 0, 0.17, 0, 1, 1);
  m.sheet(P.POLE, -0.014, 0.014, 1, 3.3, 0, 1, 1);
  m.sheet(P.FLAG, 0, 1, 2.55, 3.25, 0, 3, 1);
  return m;
}
/** What the people of the near rows hold up: a phone, a flag. */
export function mouldHeld(): Mould {
  const m = new Mould(), P = PART;
  m.box(P.PHONE, [0, 0.105, -0.008], [0.039, 0.08, 0.005]);
  m.sheet(P.SCREEN, -0.036, 0.036, 0.03, 0.18, -0.0025, 1, 1);
  m.finger(P.POLE, [0, 0.9, 0], [0, 3.35, 0], 0.014, 5);
  m.sheet(P.FLAG, 0, 1.1, 2.55, 3.3, 0, 7, 2);
  return m;
}

/** Every place within n of the middle one. */
function places(n: number): Float32Array {
  const out: number[] = [];
  for (let z = -n; z <= n; z++) for (let x = -n; x <= n; x++) out.push(x, z, 0);
  return new Float32Array(out);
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
 *  the beat as hard as the music goes, straighter the more it is held `up` (a pure function: the fur's springs read
 *  its past from it). */
export function totemPose(t: number, beat: number, calm: number, inten: number, e: THREE.Euler, q: THREE.Quaternion, p: THREE.Vector3, up = 0): void {
  const peak = 1 - calm;
  const phase = beat - Math.floor(beat);
  const sway = (0.065 + 0.05 * calm) * (1 - 0.4 * up);
  const roll = sway * (Math.sin(t * 0.83) * 0.65 + Math.sin(t * 2.03 + 1.3) * 0.35)
    + 0.045 * (1 - 0.45 * up) * peak * inten * Math.cos(Math.PI * beat);                       // rocks side to side, two beats a swing
  const yaw = BASE_YAW + 0.09 * Math.sin(t * 0.37 + 0.4) + 0.04 * Math.sin(t * 1.1);
  const pitch = BASE_PITCH + (HIGH_PITCH - BASE_PITCH) * up + 0.035 * Math.sin(t * 0.61 + 2.0) + 0.03 * peak * inten * bobShape(phase);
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
  WAVES: 12, BOOT: 13, RISE: 14, COUNT: 15, WALL: 16, THANKS: 17, YEAR: 18,
} as const;
export const WAY_NAMES = ['slam', 'scroll', 'one by one', 'colour cycle', 'typing', 'flashy', 'logo in dots',
  'slow scroll', 'breathe', 'slow cycle', 'slow typing', 'dive', 'waves of colour', 'switching on', 'rising',
  'counting down', 'the wall', 'thank you', 'the year'];
const GROOVE_WAYS = [WAY.SLAM, WAY.WAVES, WAY.SCROLL, WAY.ONE_BY_ONE, WAY.LOGO, WAY.CYCLE, WAY.TYPE, WAY.FLASHY];
const PEAK_WAYS = [WAY.WAVES, WAY.LOGO, WAY.CYCLE, WAY.SLAM, WAY.FLASHY, WAY.SCROLL];
const BREAK_WAYS = [WAY.BREATHE, WAY.SCROLL_SLOW, WAY.CYCLE_SLOW, WAY.TYPE_SLOW];
const OUTRO_WAYS = [WAY.THANKS, WAY.THANKS, WAY.YEAR];   // (and the year in the first phrase's second half)

/** What it says to the crowd as the track winds down, before the year. */
export const THANKS = 'THANK YOU';
/** The year it wishes them: the coming one in December, else this one. */
export function yearSaid(d: Date): number { return d.getFullYear() + (d.getMonth() === 11 ? 1 : 0); }

/** The figures the sign plays without a word, in a phrase's last bar. */
export const FIG = { NONE: 0, INVADERS: 1, CRABS: 2, LEVELS: 3, STARS: 4, HEARTS: 5 } as const;
export const FIG_NAMES = ['none', 'invaders', 'invaders (crabs)', 'levels', 'starfield', 'hearts'];
const FIG_FROM = 12;   // the figure's bar: the phrase's last
const GROOVE_FIGS = [FIG.INVADERS, FIG.LEVELS, FIG.CRABS, FIG.NONE];
const PEAK_FIGS = [FIG.LEVELS, FIG.NONE, FIG.INVADERS, FIG.CRABS];
/** A heart, 9 columns, bit 7 the top row (as the firmware's icons). */
const HEART = [0x70, 0xf8, 0xfc, 0x7e, 0x3e, 0x7e, 0xfc, 0xf8, 0x70];

/** The countdown to the drop: from ten, two beats a number, when the beats to the drop are known. */
export const COUNT_FROM = 10;
export const COUNT_BEATS = 2;
/** The number at `toDrop` beats before the drop, `phase` into the music's beat: it turns on the kick (0: none). */
export function countAt(toDrop: number | null, phase: number): number {
  if (toDrop === null || !(toDrop > 0)) return 0;
  const n = Math.ceil(Math.max(1, Math.round(toDrop + phase)) / COUNT_BEATS);     // whole beats from the last kick to the drop
  return n <= COUNT_FROM ? n : 0;
}

/** Where in its chapter the music is, on the music's own bars: whatever steps, steps on the kick. */
export interface Place { beat: number; phrase: number; pb: number }
const EARLY = 0.25;     // a chapter begun this little before a bar line begins with that bar
/**
 * The chapter's own beat, counted from the bar line it began on or after (so one begun in the middle of a bar is that far
 * into it from its first frame, and nothing waits); below 0 only for the moment before the bar line it began just before.
 * The phrase of 16 beats it is in, and the beat in that phrase. A function of the frame alone, so a jump of the deck
 * lands in the right place at once.
 */
export function placeIn(beatsIn: number, beatPos: number, beatInBar: number, phase: number): Place {
  const start = beatPos - beatsIn, bar = beatPos - beatInBar - phase;
  const origin = bar + 4 * Math.floor((start - bar + EARLY) / 4);
  const beat = beatPos - origin, phrase = Math.max(0, Math.floor(beat / 16 + 1e-9));
  return { beat, phrase, pb: phrase > 0 ? Math.max(0, beat - phrase * 16) : beat };
}

/** Does this phrase of the chapter dive into the sign? After the drop every fourth; in a groove only a long one's. */
export function divesIn(chapter: Chapter, phrase: number): boolean {
  if (chapter === 'peak') return phrase % 4 === 1;
  return chapter === 'groove' && phrase % 8 === 7;
}

/** The way the sign says it at a beat of a phrase of a chapter. (In a build with the drop's beat known, COUNT takes over.) */
export function wayFor(chapter: Chapter, phrase: number, pb = 0): number {
  switch (chapter) {
    case 'intro': return WAY.BOOT;
    case 'breakdown': return BREAK_WAYS[phrase % BREAK_WAYS.length];
    case 'build': return WAY.RISE;
    case 'drop': return WAY.WALL;
    case 'outro': return phrase === 0 && pb >= 8 ? WAY.YEAR : OUTRO_WAYS[phrase % OUTRO_WAYS.length];
    case 'peak': return divesIn(chapter, phrase) ? WAY.SLAM : PEAK_WAYS[(phrase - Math.floor((phrase + 2) / 4)) % PEAK_WAYS.length];
    default: return divesIn(chapter, phrase) ? WAY.SLAM : GROOVE_WAYS[phrase % GROOVE_WAYS.length];
  }
}

/** The figure in the phrase's last bar. */
export function figureFor(chapter: Chapter, phrase: number): number {
  if (chapter === 'breakdown') return phrase % 2 ? FIG.STARS : FIG.HEARTS;
  if (divesIn(chapter, phrase)) return FIG.NONE;
  return chapter === 'groove' ? GROOVE_FIGS[phrase % 4] : chapter === 'peak' ? PEAK_FIGS[phrase % 4] : FIG.NONE;
}

/** The wristbands' pattern in a phrase (bandLight): the wide waves for the shots from above, glitter down in the hands. */
function patternIn(chapter: Chapter, phrase: number): number {
  return chapter === 'peak' ? [1, 0, 3, Math.floor(phrase / 4) % 2 ? 2 : 0][phrase % 4] : chapter === 'drop' ? 0 : phrase % 2 ? 2 : 3;
}

/** The sign's colour in a phrase: a point on the palette's loop, kept off its palest colour (A). */
export function signHue(variant: number): number {
  const x = Math.floor(variant) * 0.382 + 0.07;
  return 0.25 + 0.6 * (x - Math.floor(x));
}

function hashN(i: number): number { const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); }

/** The word from edge to edge of the side: each fat letter 11 columns wide, one dark column between. */
export const WIDE = 11;
export function wideDot(word: string, col: number, row: number): boolean {
  const i = Math.floor(col / (WIDE + 1)), c = col - i * (WIDE + 1);
  return i < word.length && c < WIDE && glyphDot(FONT_CHONK, word.charCodeAt(i), Math.floor(c * 7 / WIDE), row);
}

/** The order the dots switch on in, and later go out in but for the word's (each 0..1, fixed). */
const DOT_ORDER = (function () {
  const R = rng(4207), n = COLS * ROWS, a: number[] = [];
  for (let i = 0; i < n; i++) a.push(i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const x = a[i]; a[i] = a[j]; a[j] = x; }
  const out = new Float32Array(n);
  a.forEach(function (dot, k) { out[dot] = (k + 0.5) / n; });
  return out;
})();

// ---------------------------------------------------------------------------------------------------------
// The story, chapter by chapter: what the crowd does, how much light there is, how the totem is held
// ---------------------------------------------------------------------------------------------------------

/** One chapter's levels; every one of them glides to the next chapter's (at the drop they are there at once). */
interface Mood {
  calm: number;     // how gently the totem is held: 1 sways, 0 bounces on the beat
  jump: number;     // metres the crowd jumps on the beat
  hands: number;    // the share of hands up
  pump: number;     // metres they pump on the beat
  sway: number;     // the crowd's slow sway
  phones: number;   // the share of phone lights
  bands: number;    // the wristbands' light
  logo: number;     // the logo on its screen, quiet while the sign says the name (full while a figure plays instead)
  stage: number;    // the stage's light
  beams: number;    // its beams
  few: number;      // 1: all but three of them are out
  sign: number;     // the sign's light on the field
  stars: number;
  bubbles: number;
  paper: number;    // confetti in the air
  balls: number;    // the beach balls
}
const MOODS: { [c in Chapter]: Mood } = {
  intro:     { calm: 0.5, jump: 0.025, hands: 0.04, pump: 0.03, sway: 0.2, phones: 0.05, bands: 0, logo: 0, stage: 0.12, beams: 0.06, few: 1, sign: 1.7, stars: 0.8, bubbles: 0.08, paper: 0, balls: 0 },
  groove:    { calm: 0, jump: 0.08, hands: 0.2, pump: 0.06, sway: 0, phones: 0.03, bands: 0, logo: 0.3, stage: 1, beams: 1, few: 0, sign: 1.1, stars: 0.12, bubbles: 0.2, paper: 0, balls: 1 },
  breakdown: { calm: 1, jump: 0, hands: 0.16, pump: 0, sway: 1, phones: 0.6, bands: 0, logo: 0, stage: 0.13, beams: 0.07, few: 1, sign: 1.4, stars: 1, bubbles: 1, paper: 0, balls: 0 },
  build:     { calm: 0.35, jump: 0.03, hands: 0.2, pump: 0.05, sway: 0.4, phones: 0.35, bands: 0, logo: 0.12, stage: 0.35, beams: 0.3, few: 0, sign: 1.4, stars: 0.4, bubbles: 0.35, paper: 0, balls: 0 },
  drop:      { calm: 0, jump: 0.22, hands: 1, pump: 0.13, sway: 0, phones: 0.02, bands: 1.5, logo: 0, stage: 1, beams: 1.2, few: 0, sign: 3.4, stars: 0, bubbles: 0, paper: 1, balls: 0 },
  peak:      { calm: 0, jump: 0.22, hands: 0.72, pump: 0.13, sway: 0, phones: 0.02, bands: 1.1, logo: 0, stage: 1, beams: 1.1, few: 0, sign: 1.9, stars: 0, bubbles: 0.06, paper: 0.7, balls: 1 },
  outro:     { calm: 0.7, jump: 0.02, hands: 0.1, pump: 0.03, sway: 0.7, phones: 0.25, bands: 0, logo: 0, stage: 0.36, beams: 0.3, few: 1, sign: 1.2, stars: 0.8, bubbles: 0.45, paper: 0, balls: 0 },
};
const MOOD_KEYS = Object.keys(MOODS.groove) as Array<keyof Mood>;

/** The chapter's levels now: a build rises with its progress; after a drop the breakdown and the outro keep some of it. */
function moodFor(chapter: Chapter, p: number, drops: number, out: Mood): Mood {
  Object.assign(out, MOODS[chapter]);
  if (chapter === 'build') {
    const e = p * p;
    out.calm *= 1 - p; out.jump += 0.1 * e; out.hands += 0.8 * p; out.pump += 0.09 * p; out.sway *= 1 - p; out.phones *= 1 - p;
    out.stage += 0.45 * p; out.beams += 0.7 * e; out.sign += 1.0 * p; out.stars *= 1 - p; out.bubbles *= 1 - p;
  }
  if (chapter === 'breakdown') { out.stars = 0.35 + 0.85 * p; out.bubbles = 0.65 + 0.35 * p; out.sign += 1.1 * p; }     // the sky opens and the sign glows up as the lights go out over the field
  if (drops > 0) {
    if (chapter === 'breakdown') { out.phones = 0.85; out.bands = 0.35; out.paper = 0.1; }
    if (chapter === 'build') out.bands = 0.35 + 0.8 * p;
    if (chapter === 'outro') { out.bands = 0.3; out.paper = 0.22; }
  }
  return out;
}

/** The blends between the cameras of two chapters, in beats: into the drop there is none. */
const EASE_IN: { [c in Chapter]: number } = { intro: 8, groove: 6, breakdown: 10, build: 5, drop: 0, peak: 3, outro: 10 };
const GROW_BEATS = 6;      // the sign grows over the drop's first beats
const SHRINK_BEATS = 10;   // and comes back down to the hand over these

const PIVOT = new THREE.Vector3(0, 2.05, 0);   // the hand that holds it (world)
const BASE_PITCH = 0.45;                       // the face is tipped down towards the crowd, as he holds it
const HIGH_PITCH = 0.27;                       // grown, or held up gently, it stands straighter
const BASE_YAW = -0.25;                        // and turned a little, its right end nearer
const LOWERED = 1.72;                          // how far down among them the carrier has it before it is switched on
const LET_DOWN = 2.05;                         // and how far he lets it down among them later on
const SUNK = 0.95;                             // grown, it goes down so far: all of it behind the field
const FOOT = 0.6;                              // the grown sign stands in the field up to here: metres of the totem under the bar

/** A camera of the show: where it stands (world), what it looks at (world), its field of view and roll (degrees). */
interface Shot { eye: THREE.Vector3; look: THREE.Vector3; fov: number; roll: number }

// a breakdown's way, from a few phone lights round us to the whole field's, the camera going up over them: with the
// chapter's progress, but never faster than its whole way in so many beats (a short one ends on the way)
const WAY_BEATS = 24;
const FULL = 340;       // metres: past the last light seen
function wayThrough(p: number, beat: number): number { return clamp(Math.min(p, beat / WAY_BEATS), 0, 1); }

/**
 * How far the sign is let down, 0..1, at a beat of a chapter so many beats long: once, half way through a breakdown or an
 * outro that is long enough, over six beats, gone for eight, and up again over eight, to be there as a phrase begins.
 */
export function letDown(chapter: Chapter, beat: number, length: number): number {
  const from = downFrom(chapter, length);
  return from + DOWN_NEEDS > length ? 0 : smooth(from, from + 6, beat) * (1 - smooth(from + 14, from + 22, beat));
}
/** The first beat of that (Infinity: it stays up), and how much of the chapter must be left then. */
function downFrom(chapter: Chapter, length: number): number { return chapter === 'breakdown' || chapter === 'outro' ? 16 * Math.max(2, Math.round(length / 32)) - 6 : Infinity; }
const DOWN_NEEDS = 30;
/** By ear nobody knows how long a chapter is: it is let down as in one of so many beats. */
const BY_EAR = 64;
/** The beach ball that is thrown across before the sign: at this beat of every two phrases of a groove, so long in the air. */
const TOSS_AT = 20, TOSS_BEATS = 4;

const DIVE_BEATS = 16;
const HURRY = 4;
const LOOP = 8.5;       // beats back inside a chapter up to which it is a DJ's loop, not a jump
const UNSEEN = 1.2;     // seconds between two frames after which the show was not on screen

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
function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }
function fin(x: number, d = 0): number { return typeof x === 'number' && isFinite(x) ? x : d; }
/** 0 at beat 0, -1..1, once round every `beats`. */
function slow(beat: number, beats: number): number { return Math.sin(Math.PI * 2 * beat / beats); }

// ---------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------

export class Sign extends Base {
  name = 'Sign';
  kind: Kind = 'both';
  bloom = 1.0;
  camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 420);
  /** It tells its own story, and its drop brings its own bang (the wall of light). */
  story = { drop: 'own' as const };
  split = 0.3;
  // It leaves into a dot and comes out of one (the dive's two ends) at every moment it can: into it over eight beats
  // at a track's end, out of it in four (its intro has begun: from the microphone it is sixteen beats long, and the
  // sign must be seen among the heads before it is lifted), in the drop's one beat after the cut. The page fades
  // between its dot's calm field and the other show.
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 4, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };

  readonly pixels = new SignPixels();
  private ground: THREE.Mesh;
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
  private bubbleMat: THREE.ShaderMaterial;
  private dustMat: THREE.ShaderMaterial;
  private tunMat: THREE.ShaderMaterial;
  /** The people's sets (close, a few rows off, what those hold, far) and their lamps: each with its middle place and its reach. */
  private crowd: Array<{ grid: THREE.Vector4; ahead: number }> = [];
  private rows: Rows[] = [];
  private totems: Totems;
  private wheel: Wheel;
  hint: SignHint;
  private nights = new Stock('night');           // (the photographed sky is Nixie's too)
  private stock = new Stock('sign');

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
    uBarN: { value: new THREE.Vector3() },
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
    uSkyCol: { value: new THREE.Color(0.0015, 0.002, 0.005) },
    uFogCol: { value: new THREE.Color() },
    uBandA: { value: new THREE.Color() },
    uBandB: { value: new THREE.Color() },
    uBarA: { value: new THREE.Vector3() },
    uBarB: { value: new THREE.Vector3() },
    uStage: { value: new THREE.Vector4() },
    uMisc: { value: new THREE.Vector4() },
    uFld: { value: new THREE.Vector4(0, 0, 0, 1) },
    uCamF: { value: new THREE.Vector3() },
    uSpread: { value: new THREE.Vector4(0, 0, FULL, 0) },
    uGlow: { value: new THREE.Vector4() },
    uShock: { value: new THREE.Vector4() },
    uSignL: { value: new THREE.Vector4() },
    uWalk: { value: new THREE.Vector2() },
    uDance: { value: new THREE.Vector4() },
    uGrip0: { value: new THREE.Vector3() },
    uGrip1: { value: new THREE.Vector3() },
    uConf: { value: new THREE.Vector4(0, 0, 1e3, 1) },
    uTurn: { value: 0 },
    uBalls: { value: 0 }, uToss: { value: new THREE.Vector4() },
    uHops: { value: 0 },
    uStars: { value: 0 },
    uNight: { value: null as THREE.Texture | null },
    uNightCol: { value: new THREE.Color() },
    uWheel: { value: 0 },
    uFair: { value: 1 },
    uMany: { value: 0 },
    uBoxO: { value: new THREE.Vector3(-3.6, 1.9, -3.4) },
    uBoxS: { value: new THREE.Vector3(7.0, 4.2, 6.4) },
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
  private mood: Mood = Object.assign({}, MOODS.groove);
  private want: Mood = Object.assign({}, MOODS.groove);
  private glide = 0;          // how much of the way to the chapter's levels this frame goes
  private flare = 0;
  private wall = 0;           // how much the drop's wall of light, the countdown, a build's rise and the lasers are on
  private counted = 0;
  private rise = 0;
  private laser = 0;
  private snap = true;        // this frame everything is where it belongs at once; and the beats as this show counts them
  private count = 0;
  private ringAt = 0;         // the ring of light: the beat it ran out on, its strength
  private ringK = 0;
  private band = 0;           // the wristbands' pattern, the one before it, and the beat it began to turn into this one
  private bandWas = 0;
  private bandAt = -1e9;
  private beamX = new Float64Array(N_BEAMS);   // where each beam points (across, towards us)
  private beamT = new Float64Array(N_BEAMS);
  private hue = 0;
  private chapter: Chapter = 'groove';
  private phrase = -1;        // the chapter's phrase, as the music has it, and as the camera does (it goes on through a loop)
  private camPhrase = -1;
  private ahead = 0;          // beats this show's count is ahead of the music's (a loop), whole and as they were; the last frame's beat and times
  private gone = 0;
  private lastBeat = 0;
  private lastTime = 0;
  private lastT = 0;
  private lastAt = 0;         // the last frame's beat in the chapter; how far ahead of it a loop has left the camera
  private camOff = 0;
  private farP = 0;           // the furthest the chapter has been: a loop does not take the rise back
  private farIn = 0;
  private lit = 0;            // the intro's dots: how much of the chapter's way is lit, how much was before the last kick,
  private litWas = 0;         // and how much a beat brings
  private litPer = 0;
  private kickNo = 0;
  private spread = Math.log(FULL);   // how far out the phone lights are (the metres' logarithm)
  private diving = false;
  private hurry = false;      // the chapter has changed on the way in or inside: it goes HURRY times as fast to the orb
  private diveStart = 0;      // the music's beat the dive began on
  private diveB = 0;          // beats into the dive, on the music's clock (glides over any step of the clock)
  private divePhrase = 0;     // the phrase it began in, and its chapter
  private diveChapter: Chapter = 'peak';
  private grown = 0;          // ln of the field's metres to a metre of the totem, gliding from..to
  private grownFrom = 0;
  private grownTo = 0;
  private grownAt = 0;
  private grownBeats = 1;
  private lift = 0;           // how far the totem is held below its place (the intro)
  private dark = 0;           // the held breath before a drop whose beat is known
  private hit = 0;            // the drop's own bang, fading
  private shotAt = -1e3;      // the page's time of the cannons' last shot
  private walk = new THREE.Vector2();
  private dtC = 0;            // this frame's dt, clamped (for the glides outside update())
  private entered = false;
  // the camera: where it was when the shot changed, and how that blends into the shot it is in
  private fromPos = new THREE.Vector3();
  private fromQ = new THREE.Quaternion();
  private fromFov = 60;
  private easeAt = -1e9;
  private easeBeats = 1;
  private shot: Shot = { eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60, roll: 0 };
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
  private restQ = new THREE.Quaternion();
  private restBar = new THREE.Vector3();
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
    u.uNight.value = this.nights.picture('milkyway.webp', { colour: true });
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
    const locks = [furData(LOCK, 1), furData(UNDER, 0.8)];
    const fur = new THREE.Mesh(furGeometry(locks, LOCK_SEG), this.furMat);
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

    // ---- the crowd: three sets of the same people by distance, and their lamps ----
    const wear = { uWear: { value: this.stock.picture('people.webp') }, uHair: { value: this.stock.picture('hair.webp') } };
    const real = (lod: Fineness, n: number, near: number, far: number, ahead: number): void => {
      const rows = new Rows(lod, n, new THREE.Vector4(0, 0, near, far), CELL, lod === 'near', function (own) {
        const m = mat(realPeopleVS(FIELD_GLSL, PEOPLE_GLSL), PEOPLE_FS, { defines: { REAL: '' }, side: THREE.DoubleSide, alphaToCoverage: true });
        m.uniforms = Object.assign({}, m.uniforms, wear, own);
        return m;
      });
      rows.meshes.forEach((x) => this.world.add(x));
      this.rows.push(rows);
      this.crowd.push({ grid: rows.grid, ahead });
    };
    real('near', 8, 0, CLOSE, 1.9);
    real('mid', 17, CLOSE, SOME, 4.2);
    real('far', 24, SOME, ROWS_FAR, 6.5);
    askPeople(this.stock, this.rows);
    this.addCrowd(mat(PEOPLE_VS, PEOPLE_FS, { side: THREE.DoubleSide }), mouldHeld().geometry(places(24)), 0, ROWS_FAR, 6.5);
    this.addCrowd(mat(PEOPLE_VS, PEOPLE_FS, { side: THREE.DoubleSide }), mouldPerson().geometry(places(80)), ROWS_FAR, FAR_CROWD, 42);
    const lampQuad = new Mould();
    lampQuad.sheet(0, -0.5, 0.5, -0.5, 0.5, 0, 1, 1);
    const lamps = this.addCrowd(mat(LAMP_VS, LAMP_FS, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), lampQuad.geometry(places(80)), 0, FAR_CROWD, 42);
    lamps.renderOrder = 4;

    // ---- other people's totems, and the big wheel ----
    this.totems = new Totems(this.stock, CELL, FIELD_GLSL, PEOPLE_GLSL, PEOPLE_FS, LAMP_FS, mat);
    this.totems.meshes.forEach((x) => this.world.add(x));
    this.hint = new SignHint(GEOM, furFor(locks, 0.86), this.totems.duck, this.totems.gnome, this.totems.pictures);
    this.wheel = new Wheel(this.stock, FIELD_GLSL, LAMP_FS, mat);
    this.wheel.meshes.forEach((x) => this.world.add(x));

    // ---- the beach balls ----
    const R = rng(7);
    const ball = new Mould();
    ball.egg(0, [0, 0, 0], [1, 1, 1], 72, 36);
    const balls = new THREE.InstancedBufferGeometry();
    balls.setAttribute('position', new THREE.Float32BufferAttribute(ball.pos, 3));
    balls.setAttribute('uv', new THREE.Float32BufferAttribute(ball.uv, 2));
    balls.setIndex(ball.idx);
    const NB = 5, bs = new Float32Array(NB * 4);
    for (let i = 0; i < bs.length - 4; i++) bs[i] = R();
    bs.set([0, 0, 0, 2], bs.length - 4);           // the last is the one that is thrown across before the sign
    balls.setAttribute('aSeed', new THREE.InstancedBufferAttribute(bs, 4));
    balls.instanceCount = NB;
    const ballMesh = new THREE.Mesh(balls, mat(BALL_VS, PEOPLE_FS));
    ballMesh.frustumCulled = false;
    this.world.add(ballMesh);

    // ---- the ground, never seen: it hides what of the grown sign has gone down behind it ----
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
    this.ground.frustumCulled = false;
    this.ground.renderOrder = -5;
    this.world.add(this.ground);

    // ---- the stars ----
    const NS = 1500, sp = new Float32Array(NS * 3), sm = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const a = R() * Math.PI * 2, y = Math.pow(R(), 0.8), r = Math.sqrt(1 - y * y);
      sp.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
      sm[i] = 0.25 + 0.75 * Math.pow(R(), 5);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    sg.setAttribute('aMag', new THREE.BufferAttribute(sm, 1));
    const stars = new THREE.Points(sg, mat(STAR_VS, STAR_FS, { transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
    stars.frustumCulled = false;
    stars.renderOrder = -9;
    this.world.add(stars);

    // ---- bubbles, dust, confetti and smoke ----
    this.bubbleMat = mat(BUBBLE_VS, BUBBLE_FS, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.addQuads(this.bubbleMat, 110, R, 5);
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
    this.addQuads(mat(CONFETTI_VS, CONFETTI_FS, { transparent: true, depthWrite: false, side: THREE.DoubleSide }), 5200, R, 3);
    this.addQuads(mat(CONFETTI_VS, CONFETTI_FS, { defines: { CANNON: '' }, transparent: true, depthWrite: false, side: THREE.DoubleSide }), 1400, R, 3);
    this.addQuads(mat(JET_VS, JET_FS, { transparent: true, depthWrite: false }), 260, R, 3);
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

  /** One set of the crowd's places: its material gets a middle place and a reach of its own. */
  private addCrowd(m: THREE.ShaderMaterial, g: THREE.InstancedBufferGeometry, near: number, far: number, ahead: number): THREE.Mesh {
    const grid = new THREE.Vector4(0, 0, near, far);
    m.uniforms = Object.assign({}, m.uniforms, { uGrid: { value: grid } });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    this.world.add(mesh);
    this.crowd.push({ grid, ahead });
    return mesh;
  }

  /** n small quads, each with four numbers of its own (aSeed). */
  private addQuads(m: THREE.ShaderMaterial, n: number, R: () => number, order: number): void {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const s = new Float32Array(n * 4);
    for (let i = 0; i < s.length; i++) s[i] = R();
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4));
    g.instanceCount = n;
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.world.add(mesh);
  }

  load(): Promise<void> { return Promise.all([this.stock.load(), this.nights.load()]).then(function () { /* both are in */ }); }

  enter(): void {
    this.entered = false;
    this.diving = this.hurry = false;
    this.tunnelOn(false);
    this.world.visible = true;
    this.flare = 0;
    this.phrase = -1;
    this.logoBoost = 0;
    this.shotAt = -1e3;
    this.walk.set(0, 0);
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
    const a = f.audio, s = f.story;
    const dt = clamp(fin(f.dt), 0, 0.1);
    this.dtC = dt;
    const bpm = fin(a.bpm) > 0 ? a.bpm : 0;
    const musicBeat = fin(a.beatPos);
    const phase = clamp(fin(a.beatPhase), 0, 1);
    const inten = clamp(fin(a.intensity, 0.6), 0, 1.2);
    const kick = clamp(fin(a.kick), 0, 1.5);
    const bass = clamp(fin(a.bass), 0, 2);
    const time = fin(a.time, fin(f.t));   // the page's clock: slow sways look the same whenever the scene began
    this.colors = f.colors;
    const variant = Math.floor(fin(f.variant));
    const relInt = Math.floor(fin(a.beatIndex));
    const pbMusic = (((relInt % 16) + 16) % 16) + phase;   // beat in the phrase, on the music's clock
    // my own exit or entrance: how far into the dot (0 while none plays: then nothing below differs)
    const m = intoDot(f);

    // ---- the story: the chapter, where in it, and what that asks of everything ----
    // brought back after it was unseen, with no enter() (or its first real frame after the warm-up's): a new visit
    if (this.entered && (time - this.lastTime > UNSEEN || time < this.lastTime || fin(f.t) < this.lastT)) this.enter();
    this.lastTime = time;
    this.lastT = fin(f.t);
    const chapter = s.chapter, drops = Math.max(0, Math.floor(fin(s.drops)));
    const beatsIn = Math.max(0, fin(s.beatsIn));
    const toDrop = s.toDrop === null || falls(s) ? null : Math.max(0, fin(s.toDrop));   // (a build that falls counts down to nothing, however soon a drop comes after it)
    const at: Place = placeIn(beatsIn, musicBeat, fin(a.beatInBar), phase);
    if (chapter === 'drop') { at.beat = beatsIn; at.phrase = Math.floor(beatsIn / 16); at.pb = beatsIn - at.phrase * 16; }
    const first = !this.entered;
    const turned = first || chapter !== this.chapter;
    this.entered = true;
    // The beats as this show counts them: on and on, a whole number of beats ahead of the music's own where a deck
    // looped or jumped back (its phase is the music's always). Whatever runs freely runs on this.
    // (`count`: the same without the whole number, for what only glides: a loop of half a beat does not hurry it.)
    const step = clamp(fin(f.dt), 0, 2) * bpm / 60;
    if (first) this.ahead = this.gone = 0;
    else if (musicBeat < this.lastBeat) {
      this.ahead = Math.ceil(this.lastBeat + this.ahead + step - musicBeat - 0.05);
      this.gone += this.lastBeat + step - musicBeat;
    }
    this.lastBeat = musicBeat;
    const beatPos = musicBeat + this.ahead, count = musicBeat + this.gone;
    // A DJ's loop, inside a chapter: the sign says what the music says again, but the camera, the light and the rise go
    // on (camOff: how many beats ahead) or hold the furthest they were (p, farIn). A real jump: they go with it.
    // (measured on at.beat, which a loop of the story against a clock that goes on also moves to another bar line)
    const back = this.lastAt + step - at.beat, jumped = !turned && (back > LOOP || -back > 2.5);
    if (turned || jumped) { this.camOff = 0; this.farP = this.farIn = 0; } else if (Math.abs(back) > 0.25) this.camOff += back;
    this.lastAt = at.beat;
    // What comes round in a long chapter (the sign let down, the ball) comes on the track's own count, whatever cue came
    // before: in a DJ's loop that stands where it was furthest, and goes on when the music passes there again.
    this.hereWas = turned || jumped ? at.beat : this.here;
    this.here = !turned && !jumped && this.here > at.beat && this.here - at.beat <= LOOP ? this.here : at.beat;
    const p = this.farP = Math.max(this.farP, clamp(fin(s.p), 0, 1));
    this.farIn = Math.max(this.farIn, beatsIn);
    // The intro's dots come on with the kick, all that belong to its beat: taken at the kick alone, from where the chapter
    // stands and what is left of it, each kick its share of what is still dark (another deck can bring another length).
    const kickNo = Math.round(beatPos - phase);
    if (turned || jumped || kickNo !== this.kickNo) {
      const per = s.beatsLeft !== null ? (1 - p) / Math.max(1, fin(s.beatsLeft)) : this.farIn > 0.01 ? p / this.farIn : 0;
      const stood = p - per * phase;                  // at that kick (below 0: the chapter began after it)
      if (turned || jumped) this.lit = this.litWas = stood;
      else this.litWas = Math.max(this.lit, stood);
      this.litPer = per;
      // (a DJ's loop, the story not where it was furthest: they hold)
      const share = turned || jumped || s.beatsLeft === null || fin(s.p) < p ? 0 : (1 - this.lit) / Math.max(1, fin(s.beatsLeft) + phase);
      this.lit = Math.min(1, Math.max(this.lit + share, stood + per));
    }
    this.kickNo = kickNo;
    const camBeat = at.beat + this.camOff, camPhrase = Math.max(0, Math.floor(camBeat / 16 + 1e-9));
    const cam: Place = { beat: camBeat, phrase: camPhrase, pb: camPhrase > 0 ? Math.max(0, camBeat - camPhrase * 16) : camBeat };
    moodFor(chapter, p, drops, this.want);
    // the levels glide to the chapter's; into the drop they are there with it
    // (the phone lights' with the edge they come up within: festival())
    const g = this.glide = 1 - Math.exp(-dt * (chapter === 'drop' ? 16 : chapter === 'build' ? 2.6 : 1.3));
    if (first) Object.assign(this.mood, this.want);
    else for (const key of MOOD_KEYS) if (key !== 'phones') this.mood[key] += (this.want[key] - this.mood[key]) * (key === 'calm' && chapter !== 'drop' ? 1 - Math.exp(-dt * 1.1) : g);
    const calm = this.mood.calm;
    const peak = 1 - calm;
    // what belongs to one chapter leaves with it at a glide, whenever that is; only a drop is there (and clears) at once
    const snap = this.snap = first || (turned && chapter === 'drop');
    const to = function (now: number, want: number, rate: number): number { return snap ? want : now + (want - now) * (1 - Math.exp(-dt * rate)); };
    this.count = count;
    // the last half beat before the drop; the drop's bang; its wall of light; the countdown's numbers; a build's rise
    this.dark = Math.max(chapter === 'build' && toDrop !== null ? smooth(0.62, 0.38, toDrop) : 0, snap ? 0 : this.dark * Math.exp(-dt * 14));
    this.hit = chapter === 'drop' ? Math.exp(-beatsIn * 0.75) : to(this.hit, 0, 6);
    this.wall = to(this.wall, chapter === 'drop' ? 1 - 0.6 * smooth(10, 16, beatsIn) : 0, chapter === 'drop' ? 30 : 3);
    this.counted = to(this.counted, chapter === 'build' && toDrop !== null ? 1 - smooth(COUNT_FROM * COUNT_BEATS - 1, COUNT_FROM * COUNT_BEATS, toDrop) : 0, 10);
    this.rise = to(this.rise, chapter === 'build' ? p : 0, 5);

    // ---- the sign grows over the field at the first drop, and comes back to the hand for the outro ----
    const isGrown = chapter === 'drop' || chapter === 'peak' || (drops > 0 && chapter !== 'intro' && chapter !== 'outro');
    const grownTo = isGrown ? Math.log(GROWN[Math.min(Math.max(drops, 1), GROWN.length - 1)]) : 0;
    if (first) { this.grown = this.grownFrom = this.grownTo = chapter === 'drop' && drops <= 1 ? 0 : grownTo; this.grownAt = count; }
    if (grownTo !== this.grownTo) {
      this.grownFrom = this.grown; this.grownTo = grownTo;
      this.grownAt = chapter === 'drop' ? count - beatsIn : count;
      this.grownBeats = chapter === 'drop' ? GROW_BEATS : SHRINK_BEATS;
    }
    const gx = clamp((count - this.grownAt) / this.grownBeats, 0, 1);
    this.grown = mix(this.grownFrom, this.grownTo, this.grownBeats === GROW_BEATS ? 1 - Math.pow(1 - gx, 3) : gx * gx * (3 - 2 * gx));
    const big = clamp(this.grown / Math.log(GROWN[1]), 0, 1);

    // ---- the phrase: a new shot, or the dive ----
    const dives = divesIn(chapter, at.phrase);
    if (turned) {
      if (this.diving) {
        if (chapter === 'drop' || first || this.diveB < 1 || this.world.visible && !this.tunnelShown) this.stopDive();   // not in the dot yet, or out of the orb
        else if (this.diveB < 12) this.hurry = true;      // on its way in, or inside: on through it at speed, and out of the orb
      }
      this.cutTo(first ? 0 : EASE_IN[chapter], count);
    } else if (jumped || (cam.phrase !== this.camPhrase && !this.diving)) {
      this.cutTo(4, count);
    }
    // (it starts on its phrase's one and nowhere else: a deck cued into the middle of that phrase shows the sign. On a
    // chapter's first frame the camera first takes its place: the dive starts from there on the next one)
    if (dives && !this.diving && !turned && at.pb < 1 && at.phrase !== this.phrase) this.startDive(count - at.pb, variant, chapter, at.phrase);
    this.chapter = chapter;
    this.phrase = turned && dives ? -1 : at.phrase;
    this.camPhrase = cam.phrase;

    // ---- the dive's clock: the music's, gliding over any step of it, never backwards ----
    let b = 0;
    if (this.diving) {
      if (this.hurry) {
        this.diveB = Math.min(12, this.diveB + dt * Math.max(bpm, 60) / 60 * HURRY);
        this.diveStart = count - this.diveB;
        if (this.diveB >= 12) this.hurry = false;
      }
      const target = count - this.diveStart;
      let nb = this.diveB + dt * bpm / 60;
      nb += (target - nb) * (1 - Math.exp(-dt * 4));
      this.diveB = Math.min(DIVE_BEATS, Math.max(this.diveB, nb));   // it rests at its end...
      b = this.diveB;
      // ...until the chapter's phrase has turned; a stall that skipped the phrase: a beat later
      const over = chapter !== this.diveChapter || at.phrase !== this.divePhrase;
      if ((b >= DIVE_BEATS && over) || target >= DIVE_BEATS + 1) { this.stopDive(); this.cutTo(4, count); b = 0; }
    }

    // ---- what the sign says ----
    const out = this.diving && b >= 12;
    const saysPhrase = out && chapter === this.diveChapter ? this.divePhrase + 1 : at.phrase;
    const shown = chapter === 'build' ? countAt(toDrop, phase) : 0;
    const way = this.diving && b < 12 ? WAY.DIVE : shown > 0 ? WAY.COUNT : wayFor(chapter, saysPhrase, at.pb);
    const fig = this.diving ? FIG.NONE : figureFor(chapter, at.phrase);
    this.hue = this.diving && b < 12 ? this.diveHue : signHue(variant);
    // coming out of the dive the next way is drawn whole (at its phrase's beat 6): typing must not be deleting
    const pbDraw = out ? 6 + phase : way === WAY.YEAR && at.phrase === 0 ? at.pb - 8 : at.pb;
    this.drawSign(way, fig, s, WORDS[((at.phrase % WORDS.length) + WORDS.length) % WORDS.length], pbDraw, at.beat, beatPos, phase, kick, inten, bass, a, shown, toDrop);
    // the colour my own move dives into: the phrase's own colour, crossfaded from the last phrase's over the first
    // beat of each (a function of the frame alone; no chapter or dive step moves it)
    this.ledColor(signHue(variant - 1), this.tc);
    this.ledColor(signHue(variant), this.intoCol).lerp(this.tc, 1 - smooth(0, 1, pbMusic));
    if (m > 0) {
      // the dot it goes into lights up in the sign's colour as the camera comes for it, whatever the way showed
      // there, and settles to the field's brightness as its lens fills the frame
      const k = smooth(0, INTO.LIT, m), g2 = 1 - 0.45 * smooth(0.5, INTO.FIELD[0], m);   // (as the portal's disc, below)
      const d = this.pixels.data, o = (DOT_ROW * COLS + DOT_COL) * 4, c = this.intoCol;
      d[o] += (c.r * g2 - d[o]) * k; d[o + 1] += (c.g * g2 - d[o + 1]) * k; d[o + 2] += (c.b * g2 - d[o + 2]) * k;
    }
    this.ledTex.needsUpdate = true;
    this.computeLight();

    // ---- the totem in the hand, and the fur's springs answering its motion: both functions of the frame ----
    this.lift = chapter === 'intro' ? 1 - smooth(0.4, 0.92, p) : 0;
    const length = s.beatsLeft !== null ? at.beat + fin(s.beatsLeft) : BY_EAR, from = downFrom(chapter, length);
    this.goes.decide(0, this.here, from, length, from + DOWN_NEEDS <= length, step, turned || jumped);
    this.down = this.goes.comes ? letDown(chapter, this.here, this.goes.length) : 0;
    this.poseCalm = calm;
    this.poseInten = inten;
    this.poseUp = Math.max(big, 0.7 * calm);
    this.poseLow = this.lowered(dt, snap, big);
    this.totemAt(time, beatPos, this.te, this.totem.quaternion, this.totem.position);
    this.totem.updateMatrixWorld(true);
    this.invQ.copy(this.totem.quaternion).invert();
    this.furMotion.answer(time, beatPos, bpm, this.totemAt);

    // ---- the field round it ----
    this.restQ.setFromEuler(this.te.set(mix(BASE_PITCH, HIGH_PITCH, this.poseUp), BASE_YAW, 0, 'YXZ'));
    this.restBar.set(0, GRIP_Y, POLE_Z).applyQuaternion(this.restQ).multiplyScalar(-1).add(PIVOT);
    const foot = this.tv.set(0, -FOOT, POLE_Z).applyQuaternion(this.restQ).add(this.restBar);
    this.u.uFld.value.set(foot.x * big, foot.y * big, foot.z * big, Math.exp(this.grown));

    // ---- the camera ----
    this.placeCamera(b, count, phase, inten, calm, time, m, chapter, this.diving && b >= 12 ? at : cam, p, drops, big);
    this.placeCrowd(dt, chapter, big);
    // (out of the way it lies far below, never hidden: the page's warm-up draws it once, and it costs nothing on its first beat)
    this.ground.position.set(this.camera.position.x, big > 0.3 && this.poseLow > 0.001 ? this.u.uFld.value.y - 0.05 / this.u.uFld.value.w : -1e5, this.camera.position.z);

    // ---- light and colour ----
    this.flare = Math.max(this.flare * Math.exp(-dt * 7), kick * inten, this.hit);
    const glow = 1 - 0.92 * this.dark;
    // the wall is seven times the light of a word: the fur, the haze and the page's bloom take it down to be read
    // (and the countdown's numbers, for the same reason)
    const wall = this.wall, counted = this.counted;
    this.bloom = mix(1, 0.16 + (chapter === 'drop' ? 0.4 * Math.exp(-beatsIn * 5) : 0), wall) * (1 - 0.6 * counted);
    this.split = 0.3 + 0.6 * this.hit;       // thousands of small lights: the page's split takes them apart; on the drop it is part of the hit
    this.u.uLedGain.value = ((4.4 + 3.6 * this.flare * peak + 0.8 * bass * peak) * mix(1, 0.17, wall) * (1 - 0.35 * counted) * (0.75 + 0.25 * peak) + calm * (5.2 + 1.4 * Math.sin(time * 0.9))) * glow;
    this.u.uDotGain.value = (1.0 + 0.25 * this.flare * peak) * mix(1, 0.6, wall) * (1 - 0.45 * counted);
    this.festival(s, at, cam, p, beatPos, phase, inten, kick, calm, time, f, big, drops, bpm);
    this.u.uCamL.value.copy(this.camera.position);
    this.tm.copy(this.totem.matrixWorld).invert();
    this.u.uCamL.value.applyMatrix4(this.tm);
    this.u.uToBar.value.copy(this.tm);
    this.u.uStageL.value.copy(this.u.uStageW.value).applyQuaternion(this.invQ);
    this.u.uFillL.value.set(0, -0.8, 0.6).normalize().applyQuaternion(this.invQ);
    this.u.uPx.value = U.uRes.value.y / (2 * Math.tan(this.camera.fov * Math.PI / 360));
    this.u.uBarW.value.setFromMatrixPosition(this.totem.matrixWorld);
    this.u.uBarUp.value.set(0, 1, 0).applyQuaternion(this.totem.quaternion);
    this.u.uBarN.value.set(0, 0, 1).applyQuaternion(this.totem.quaternion);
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
  private poseUp = 0;
  private poseLow = 0;
  private here = 0;          // the beat of the chapter by the track's own count (held in a loop), and that of the frame before
  private hereWas = 0;
  private goes = new Moment(); // whether the story lets it down in this chapter
  private down = 0;          // how far the story has the sign let down
  private tossAt = -1e9;     // the beat the ball was thrown at that flies across before the sign, and which way it goes
  private tossTo = 1;
  /** The totem's pose at a moment (the page's time, the music's beat) at this frame's levels. */
  totemAt = (t: number, beat: number, e: THREE.Euler, q: THREE.Quaternion, p: THREE.Vector3): void => {
    totemPose(t, beat, this.poseCalm, this.poseInten, e, q, p, this.poseUp);
    p.y -= this.poseLow;
  };
  /** The ball that is thrown across before the sign: up out of the hands on one side of us, over it, down on the other, on the beat. */
  private toss(chapter: Chapter, big: number): void {
    const T = this.u.uToss.value, F = this.u.uFld.value, round = Math.floor((this.here - TOSS_AT) / 32), x = this.here - TOSS_AT - 32 * round;
    if (this.snap) this.tossAt = -1e9;
    if (chapter === 'groove' && big < 0.02 && !this.diving && round >= 0 && x < 0.5 && round > Math.floor((this.hereWas - TOSS_AT) / 32) && this.count - this.tossAt > TOSS_BEATS) { this.tossAt = this.count - x; this.tossTo = round % 2 ? -1 : 1; }
    const q = (this.count - this.tossAt) / TOSS_BEATS;   // (once thrown it flies to its end, whatever the music does)
    if (!(q >= 0 && q < 1)) { T.set(0, -9, 0, 0); return; }
    const c = this.camera.position, side = this.tv.set(1, 0, 0).applyQuaternion(this.camera.quaternion), b = this.tmpBar;
    const at = this.tv2.copy(c).lerp(b, 0.44).addScaledVector(side, this.tossTo * mix(-2.7, 2.7, q));
    at.y += 1.5 * (4 * q * (1 - q) - 1) + 0.03;
    T.set((at.x - F.x) * F.w, (at.y - F.y) * F.w, (at.z - F.z) * F.w, 0.31 * F.w);
  }
  /** How far down the totem is held (m): down among them until the intro lifts it; left early, it comes up in a second,
   *  or into a drop at once. */
  private lowered(dt: number, snap: boolean, big: number): number {
    const to = LOWERED * this.lift + mix(LET_DOWN, SUNK, big) * this.down;
    if (snap) return to;
    const d = to - this.poseLow, step = mix(3.2, 0.7, big) * dt;   // (grown, a little of the totem is a lot of the field)
    return this.poseLow + clamp(d, -step, step);
  }

  // ---------------------------------------------------------------------------------------------------
  /** From here the camera eases, over so many beats, from where it is into the shot (0: it cuts). */
  private cutTo(beats: number, beatPos: number): void {
    if (this.diving && this.diveB < 12) { this.easeBeats = 0; return; }     // in the dot: it comes out of the orb into the new shot
    this.fromPos.copy(this.usualPos);
    this.fromQ.copy(this.usualQ);
    this.fromFov = this.usualFov;
    this.easeAt = beatPos;
    this.easeBeats = beats;
  }

  private startDive(beat: number, variant: number, chapter: Chapter, phrase: number): void {
    this.diving = true;
    this.easeBeats = 0;
    this.diveStart = beat;
    this.diveB = 0;                        // from where the camera is; its clock glides to the music's
    this.diveChapter = chapter;
    this.divePhrase = phrase;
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
  }

  private stopDive(): void {
    this.diving = this.hurry = false;
    this.tunnelOn(false);
    this.world.visible = true;
  }

  // ---------------------------------------------------------------------------------------------------
  /** A shot round the bar: az radians round it from its front, d metres out, its eye at world height y; it looks at a
   *  point (lx along the bar, ly up, lz out) from the bar's resting place. */
  private put(out: Shot, az: number, d: number, y: number, lx: number, ly: number, lz: number, fov: number, roll: number): void {
    const C = this.restBar, an = BASE_YAW + az;
    out.eye.set(C.x + Math.sin(an) * d, y, C.z + Math.cos(an) * d);
    const cy = Math.cos(BASE_YAW), sy = Math.sin(BASE_YAW);
    out.look.set(C.x + cy * lx + sy * lz, C.y + ly, C.z - sy * lx + cy * lz);
    out.fov = fov;
    out.roll = roll;
  }

  /**
   * The camera of a moment of the story: a function of the chapter, the beat in it and its progress alone, so any
   * chapter can follow any other (the blend from wherever the camera was is placeCamera's).
   */
  private shotFor(chapter: Chapter, beat: number, phrase: number, pb: number, p: number, drops: number, big: number, out: Shot): void {
    const C = this.restBar, F = this.u.uFld.value, low = clamp(this.poseLow / LET_DOWN, 0, 1);   // (the camera goes down and up with the totem)
    const up = function (h: number): number { return F.y + h / F.w; };   // h metres over the field's ground
    const flip = (Math.floor(phrase / 4) + drops) % 2 ? 1 : -1;
    switch (chapter) {
      case 'intro': {
        // among them, at eye level: the glow between their heads, then up after the sign as it is lifted
        const e = smooth(0.25, 0.95, p);
        this.put(out, -0.2 + 0.05 * slow(beat, 48), mix(3.4, 2.9, e), mix(1.86, 1.9, e), 0, -0.94 * e - LOWERED * 0.86 * this.lift, 0, mix(44, 50, e), 2 * slow(beat, 40));
        break;
      }
      case 'groove': {
        const v = phrase % 3, dr = slow(beat, 32);
        if (v === 0) this.put(out, 0.08 + 0.07 * dr, 2.6, 1.86, 0.02, -0.98, 0, 53, -4);
        else if (v === 1) this.put(out, 0.42 + 0.09 * dr, 3.6, 1.98, -0.25, -0.94, 0, 46, 3);
        else this.put(out, -0.5 + 0.08 * dr, 2.9, 1.82, -0.2, -0.98, 0, 53, 4);
        break;
      }
      case 'breakdown': {
        // afloat: from low among the first lights up over the whole field of them, round the sign, never still
        const w = wayThrough(p, beat), e = 0.5 * w + 0.5 * smooth(0, 1, w), r = slow(beat, 72), h = slow(beat, 44);
        const small = [2.45 - 0.3 * e + 0.12 * r, mix(2.0, C.y + 0.5, e) + 0.08 * h, mix(-0.5, 0.03, e)];
        const large = [1.75 - 0.2 * e + 0.08 * r, mix(up(4.5), C.y + 0.2, e) + 0.03 * h, mix(-0.24, -0.12, e)];
        this.put(out, mix(-0.4, 0.2, e) + 0.14 * slow(beat, 112), mix(small[0], large[0], big), mix(mix(small[1], 1.98, 0.9 * low), large[1], big), 0.1 * r, mix(mix(small[2], -1.45, low), large[2], big), 0, 52, 3 * slow(beat, 60));
        break;
      }
      case 'build': {
        // through the crowd towards it, the nearer the faster, until its numbers fill the frame
        const e = Math.pow(p, 1.5), k = e * e * (3 - 2 * e) * 0.5 + e * 0.5;
        const d = mix(3.5, 2.5, big) * Math.pow(0.7 / mix(3.5, 2.5, big), k);
        const y = mix(mix(1.86, up(2.7), big), C.y - 0.2, smooth(0.3, 1, k));
        this.put(out, 0.28 * (1 - k) * -flip, d, y, 0, mix(-1.0, -0.36, big) * Math.pow(1 - k, 0.9) - 0.02, 0, mix(54, 50, k), 4 * (1 - k) * flip);
        break;
      }
      case 'drop': {
        // the word across the whole frame; then back and up, and the field opens under it
        const e = smooth(1, 13, beat), st = Math.min(drops, 3);
        const d = mix(0.61, st === 3 ? 1.5 : 1.22, e);
        const h = st === 2 ? up(3.2) : st === 3 ? up(17) : up(7.5);
        this.put(out, (st === 2 ? 0.42 : st === 3 ? -0.3 : 0.12) * e, d, mix(C.y - 0.17, h, e), 0, mix(-0.02, st === 3 ? -0.34 : -0.2, e), 0, 50, 0);
        break;
      }
      case 'peak': {
        const v = phrase % 4, u = clamp(pb / 16, 0, 1);
        if (v === 0 || v === 1) {
          // out over the hands, backwards, and in again at the sign (v 1 is the dive's: where the flight ends)
          const x = v === 1 ? 1 : u, w = Math.sin(Math.PI * x);
          this.put(out, flip * 0.5 * w * w, 0.98 + 1.75 * w * w + 0.2 * (1 - x), up(mix(7.5, 3.4, Math.min(1, w * 1.5))), 0, -0.2 - 0.06 * w, 0, 54, flip * 7 * Math.sin(Math.PI * 2 * x));
        } else if (v === 2) {
          // down in the hands
          this.put(out, -flip * (0.34 - 0.12 * u), mix(1.55, 1.1, u), up(1.95 + 0.1 * slow(beat, 9)), 0, -0.16, 0, 60, flip * 4);
        } else {
          // high over the field, right round its front
          this.put(out, -flip * 0.85 * Math.cos(Math.PI * u), 2.1, up(11 + 8 * Math.sin(Math.PI * u)), 0, -0.4, 0.15, 54, -flip * 3 * Math.cos(Math.PI * u));
        }
        break;
      }
      default: {
        // the outro: walking with it through the crowd
        this.put(out, 0.22 * slow(beat, 104) - 0.1, 2.8 + 0.35 * slow(beat, 76), 1.9 + 0.035 * slow(beat, 4), 0.05, mix(-0.95, -1.6, low), 0, 51, 2 * slow(beat, 32));
      }
    }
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

  private placeCamera(b: number, beatPos: number, phase: number, inten: number, calm: number, time: number, m: number,
    chapter: Chapter, at: Place, p: number, drops: number, big: number): void {
    const cam = this.camera;
    const barC = this.tmpBar.setFromMatrixPosition(this.totem.matrixWorld);
    // coming out of a dive the shot is already the next phrase's
    const next = this.diving && b >= 12 && chapter === this.diveChapter && at.phrase === this.divePhrase;
    const S = this.shot;
    if (next) this.shotFor(chapter, at.beat - at.pb + 16, at.phrase + 1, 0, p, drops, big, S);
    else this.shotFor(chapter, at.beat, at.phrase, at.pb, p, drops, big, S);
    // a hand-held camera: drift, a little shake, a dip on the beat (grown, the camera flies: half of it)
    const peak = 1 - calm, hand = 1 - 0.6 * big, rush = chapter === 'build' ? p * p * 0.012 : this.hit * 0.02;
    const sx = 0.035 * Math.sin(time * 0.71) + 0.012 * Math.sin(time * 2.3 + 1.0) + rush * Math.sin(time * 17.0);
    const sy = 0.03 * Math.sin(time * 0.53 + 2.0) + 0.01 * Math.sin(time * 2.9) - 0.03 * peak * Math.min(1, inten) * bobShape((phase + 0.85) % 1) + rush * Math.sin(time * 21.0 + 1.0);
    const sz = 0.03 * Math.sin(time * 0.43 + 0.7);
    const eye = this.tmpEye.copy(S.eye).add(this.tmpShake.set(sx, sy, sz).multiplyScalar(hand));
    // it follows the bar a little as it sways and bounces; on the drop it is held to it, the word across the frame
    const held = chapter === 'drop' ? 1 - smooth(1.5, 9, at.beat) : 0;
    const swayed = this.tmpDot.copy(barC).sub(this.restBar).setY(barC.y + this.poseLow - this.restBar.y);
    eye.addScaledVector(swayed, held);
    const look = this.tmpLook.copy(S.look).addScaledVector(swayed, mix(0.4, 1, held));
    // never down in the ground: at their eyes' height at least, over their heads while the field shrinks or grows
    const F = this.u.uFld.value, floor = F.y + mix(1.6, 2.6, 4 * big * (1 - big)) / F.w;
    eye.y = Math.max(eye.y, floor);
    const roll = S.roll * Math.PI / 180 + 0.018 * Math.sin(time * 0.9 + 0.3);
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
      const start = this.tmpOut.copy(eye).addScaledVector(away, mix(4.2, 2.6, big));
      start.y += mix(1.3, 0.45, big);
      const pos = start.lerp(eye, e);
      const tgt = this.tmpShake.copy(barC).lerp(look, e);
      this.aim(pos, tgt, roll * e, 50 + (S.fov - 50) * e);
      this.distToDot = 10;
    } else {
      this.aim(eye, look, roll, S.fov);
      this.distToDot = 10;
    }
    if (!(this.diving && b < 12)) {
      // the blend from where the camera was when the shot changed (a dive on its way out too)
      const x = this.easeBeats > 0 ? clamp((beatPos - this.easeAt) / this.easeBeats, 0, 1) : 1;
      if (x < 1) {
        const e = x * x * (3 - 2 * x);
        cam.position.lerpVectors(this.fromPos, this.tv.copy(cam.position), e);
        cam.quaternion.copy(this.tq.copy(this.fromQ).slerp(cam.quaternion, e));
        cam.fov = mix(this.fromFov, cam.fov, e);
        cam.position.y = Math.max(cam.position.y, floor);
      }
    }
    this.usualPos.copy(cam.position);
    this.usualQ.copy(cam.quaternion);
    this.usualFov = cam.fov;
    // near enough for the people beside the camera, whatever their size against the totem
    const near = Math.min(0.05, 0.35 / this.u.uFld.value.w);
    cam.near = clamp((m > 0 ? Math.min(this.distToDot, this.rushIn(m)) : this.distToDot) * 0.2, 0.0004, near);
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
  private tmpOut = new THREE.Vector3();
  private tmpBar = new THREE.Vector3();
  private invQ = new THREE.Quaternion();

  /** Where the camera is in the field, and the crowd's sets round it; the carrier's hands on the pole. */
  private placeCrowd(dt: number, chapter: Chapter, big: number): void {
    const u = this.u, F = u.uFld.value, cam = this.camera;
    const c = u.uCamF.value.set((cam.position.x - F.x) * F.w, (cam.position.y - F.y) * F.w, (cam.position.z - F.z) * F.w);
    // the outro's walk: the crowd passes us by
    if (chapter === 'outro') { this.walk.x -= 0.2 * dt; this.walk.y += 0.34 * dt; }
    u.uWalk.value.copy(this.walk);
    const fwd = this.tv.set(0, 0, -1).applyQuaternion(cam.quaternion);
    for (const s of this.crowd) {
      s.grid.x = Math.floor((c.x + fwd.x * s.ahead - this.walk.x) / CELL);
      s.grid.y = Math.floor((c.z + fwd.z * s.ahead - this.walk.y) / CELL);
    }
    for (const s of this.rows) s.place(cam, c, this.walk, F);
    this.totems.place(c, fwd, this.walk);
    const grip = (out: THREE.Vector3, down: number): void => {
      out.set(0.02, GRIP_Y - down, POLE_Z).applyMatrix4(this.totem.matrixWorld);
      out.set((out.x - F.x) * F.w, (out.y - F.y) * F.w, (out.z - F.z) * F.w);
    };
    grip(u.uGrip0.value, 0.12 - this.poseLow * 0.36);
    grip(u.uGrip1.value, 0.46 - this.poseLow * 0.36);
  }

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
   *  half beat), the levels of the music, the starfield, the hearts. */
  private drawFigure(fig: number, phraseNo: number, pb: number, beatPos: number, phase: number, kf: number, a: AudioFrame): void {
    const px = this.pixels;
    const t = pb - FIG_FROM;            // beats into the figure's bar, 0..4
    if (fig === FIG.INVADERS || fig === FIG.CRABS) {
      const data = fig === FIG.INVADERS ? ENEMY1 : ENEMY2;
      const step = Math.floor(t);
      const dir = Math.floor(phraseNo / 2) % 2 ? 1 : -1;     // (they play in every second phrase)
      // a rank of as many as the panel holds with room to march three columns either way, centred
      const n = Math.floor((COLS - ICON_W - 6) / 16) + 1;
      const x0 = Math.floor((COLS - ((n - 1) * 16 + ICON_W)) / 2) + dir * (step * 2 - 3);
      const shift = Math.min(0, -6 + Math.floor(t * 28));        // drops in a row at a time in the first sixteenth
      this.ledColor(this.hue + 0.45, this.paintCol);
      this.flashW = kf * 0.5;
      this.bright = 1;
      const shot = t >= 3.5;
      for (let i = 0; i < n; i++) px.icon(shot ? EXPLOSION : data, step & 1, x0 + i * 16, shift, this.paintFig);
    } else if (fig === FIG.LEVELS) {
      // twenty bars of the music, the bass on the left, each jumping with the beat and falling back
      const n = COLS / 3, low = clamp(fin(a.bass), 0, 1.2), mid = clamp(fin(a.mid), 0, 1.2), high = clamp(fin(a.high), 0, 1.2);
      this.flashW = 0;
      for (let i = 0; i < n; i++) {
        const x = i / (n - 1), band = x < 0.5 ? mix(low, mid, x * 2) : mix(mid, high, x * 2 - 1);
        const jump = 0.55 + 0.45 * hashN(i * 7 + Math.floor(beatPos) * 3), fall = Math.exp(-phase * (1.2 + 2.2 * x));
        const h = clamp(ROWS * (0.12 + 1.05 * band * jump * fall), 1, ROWS);
        for (let r = 0; r < ROWS; r++) {
          const lit = clamp(h - (ROWS - 1 - r), 0, 1);
          if (lit <= 0) continue;
          this.ledColor(this.hue + 0.3 * (1 - r / ROWS) + 0.2 * x, this.paintCol);
          this.bright = lit;
          for (let c = 0; c < 2; c++) this.paintFig(0, i * 3 + c, r);
        }
      }
    } else if (fig === FIG.STARS) {
      this.drawStars(46, 0.9, beatPos);
    } else if (fig === FIG.HEARTS) {
      // three hearts, the middle one's beat a little ahead
      this.drawStars(20, 0.35, beatPos);
      for (let i = -1; i <= 1; i++) {
        const ph = (((t - Math.abs(i) * 0.25) / 2) % 1 + 1) % 1;
        this.ledColor(this.hue + 0.12 * i, this.paintCol);
        this.flashW = 0.25 * Math.exp(-ph * 5);
        this.bright = (i === 0 ? 1 : 0.6) * (0.5 + 0.5 * Math.exp(-ph * 3));
        const x0 = COLS / 2 - 5 + i * 17;
        for (let c = 0; c < HEART.length; c++) for (let r = 0; r < ROWS; r++) if ((HEART[c] >> (7 - r)) & 1) this.paintFig(0, x0 + c, r);
      }
    }
  }

  /** The sign switching on, dot by dot, a handful on every beat: the word's stay lit, the others only spark. */
  private drawBoot(word: string, phase: number): void {
    const home = Math.floor((COLS - textWidth(word, FONT_CHONK)) / 2);
    const now = this.lit, was = this.litWas, per = this.litPer, p = Math.max(0, was);
    const pulse = Math.exp(-phase * 3.5);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const o = DOT_ORDER[r * COLS + c], i = Math.floor((c - home) / 9);
      const own = c >= home && i < word.length && glyphDot(FONT_CHONK, word.charCodeAt(i), (c - home) - i * 9 > 7 ? 7 : (c - home) - i * 9, r) && (c - home) - i * 9 < 8;
      const on = 0.01 + 0.8 * o;
      if (now < on) continue;
      const age = was < on ? phase : 1 + Math.floor((was - on) / Math.max(per, 1e-6)) + phase;   // beats since its own came on
      const fresh = age < 1 ? Math.exp(-age * 3) : 0;                        // this beat's own: white first
      const k = (own ? 0.5 + 0.4 * smooth(0.6, 0.95, p) : 0.5 * Math.max(0, 1 - age / 1.6)) * (0.8 + 0.2 * pulse) + fresh * 0.7;
      if (k <= 0.004) continue;
      this.gradBase = this.hue + (own ? 0 : 0.35 * (hashN(o * 977) - 0.5));
      this.gradStep = 0.004;
      this.flashW = Math.min(1, fresh + (own ? 0.35 * pulse * smooth(0.8, 1, p) : 0));
      this.bright = k;
      this.paintGrad(0, c, r);
    }
  }

  /** Waves of colour over the whole side, a crest running out from the middle on each beat, the word white over them. */
  private drawWaves(word: string, beatPos: number, phase: number, kf: number): void {
    const home = Math.floor((COLS - textWidth(word, FONT_CHONK)) / 2);
    const lit = (c: number, r: number): boolean => {
      const x = c - home, i = Math.floor(x / 9);
      return x >= 0 && i < word.length && x - i * 9 < 8 && r >= 0 && r < ROWS && glyphDot(FONT_CHONK, word.charCodeAt(i), x - i * 9, r);
    };
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (lit(c, r)) { const w = 0.86 + 0.14 * kf; this.pixels.dot(c, r, w, w, w); continue; }
      const near = lit(c - 1, r) || lit(c + 1, r) || lit(c, r - 1) || lit(c, r + 1);
      const x = Math.abs(c - (COLS - 1) / 2) / (COLS / 2);
      const wave = Math.sin(c * 0.19 - beatPos * 1.57) + Math.sin(c * 0.11 + r * 0.7 + beatPos * 0.785);
      const crest = Math.exp(-Math.pow((x - phase * 1.5) * 6, 2)) * (1 - phase);
      this.gradBase = this.hue + 0.17 * wave;
      this.gradStep = 0;
      this.flashW = 0.35 * crest;
      this.bright = (0.13 + 0.09 * wave + 0.75 * crest) * (near ? 0.12 : 1);
      if (this.bright > 0.01) this.paintGrad(0, c, r);
    }
  }

  /** The way up to a drop whose beat nobody knows: light fills the side from both ends, the word dark in it. */
  private drawRise(word: string, level: number, beatPos: number, phase: number): void {
    const edge = level * (COLS / 2 + 2);
    for (let c = 0; c < COLS; c++) {
      const d = c < COLS / 2 ? c : COLS - 1 - c;                              // from its nearer end
      const in1 = clamp(edge - d, 0, 1);
      const run = 0.5 + 0.5 * Math.cos(Math.PI * 2 * (d / 10 - beatPos * (level < 0.5 ? 0.5 : 1)));   // chevrons running inwards
      const tip = Math.exp(-Math.pow((edge - d - 1) / 2.2, 2)) * (0.55 + 0.45 * Math.exp(-phase * 4));
      for (let r = 0; r < ROWS; r++) {
        const w = wideDot(word, c, r);
        const k = in1 * (w ? 0.02 : 0.3 + 0.4 * run * run) + tip * (w ? 0.25 : 0.7);
        if (k <= 0.01 && !w) continue;
        this.gradBase = this.hue + 0.25 * level + 0.006 * d;
        this.gradStep = 0;
        this.flashW = Math.min(1, tip * 0.8 + 0.4 * level * level * run);
        this.bright = Math.max(k, w ? 0.09 * (1 - in1) : 0);                  // the word waits, just seen
        this.paintGrad(0, c, r);
      }
    }
  }

  /** The countdown to the drop: a number two beats long, in wide figures of the thin font (its holes are two rows high:
   *  a number stays a number in the glare), and a fuse each side of it. */
  private drawCount(n: number, toDrop: number): void {
    const gone = 1 - clamp(toDrop / COUNT_BEATS - (n - 1), 0, 1);             // through this number, 0..1
    const text = String(n), k = text.length > 1 ? 2 : 3;
    const glyph = 5 * k, w = text.length * glyph + (text.length - 1) * k, x0 = Math.floor((COLS - w) / 2);
    const heat = 1 - (n - 1) / COUNT_FROM;
    const slam = Math.exp(-gone * 7);
    this.gradStep = 0;
    this.gradBase = this.hue + 0.3 * heat;
    this.flashW = Math.min(1, 0.6 + 0.4 * heat + slam);
    this.bright = 0.72 + 0.28 * slam + 0.1 * heat;
    for (let i = 0; i < text.length; i++) for (let c = 0; c < glyph; c++) for (let r = 0; r < ROWS; r++) {
      if (glyphDot(FONT_STD, text.charCodeAt(i), Math.floor(c / k), r)) this.paintGrad(0, x0 + i * (glyph + k) + c, r);
    }
    const side = x0 - 4, left = side * (1 - gone);
    for (let c = 0; c < side; c++) {
      const lit = clamp(left - c, 0, 1), spark = Math.exp(-Math.pow((left - c - 0.5) / 1.1, 2));
      for (let r = 1; r < ROWS - 1; r++) {
        const taper = Math.abs(r - 3) <= 2 ? 1 : 0;
        this.flashW = Math.min(1, spark);
        this.bright = taper * (lit * (0.2 + 0.2 * heat) + spark * 0.6) * (Math.abs(r - 3) === 2 ? 0.55 : 1);
        if (this.bright < 0.01) continue;
        this.paintGrad(0, x0 - 5 - c, r);
        this.paintGrad(0, x0 + w + 4 + c, r);
      }
    }
  }

  /** The drop: the word from edge to edge in white, the whole side alight for its first instant; colour comes back
   *  into it over the last bar. */
  private drawWall(word: string, beat: number, phase: number): void {
    const all = Math.exp(-beat * 4.5), colour = smooth(10, 16, beat);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const on = wideDot(word, c, r);
      const k = on ? 0.9 + 0.35 * Math.exp(-phase * 4) : all;
      if (k < 0.01) continue;
      this.gradBase = this.hue - beat * 0.05;
      this.gradStep = 0.008;
      this.flashW = on ? 1 - 0.7 * colour : 1;
      this.bright = k;
      this.paintGrad(0, c, r);
    }
  }

  /** The year, its last digit still the old one's for three beats; then the wheel turns. */
  private drawYear(pb: number, phase: number): void {
    const now = String(this.year), old = String(this.year - 1);
    const x0 = Math.floor((COLS - textWidth(now, FONT_CHONK)) / 2);
    const roll = smooth(3, 4.2, pb) * 8;
    this.gradBase = this.hue; this.gradStep = 0.006;
    const landed = pb > 4.2 ? Math.exp(-(pb - 4.2) * 1.6) : 0;
    this.flashW = 0.2 + 0.8 * landed;
    this.bright = 0.74 + 0.16 * Math.exp(-phase * 4);
    for (let i = 0; i < now.length; i++) {
      const turns = now[i] !== old[i];
      for (let c = 0; c < 8; c++) for (let r = 0; r < ROWS; r++) {
        const y = r + (turns ? Math.round(roll) : 0);                         // the wheel: the old digit, a dark row, the new one
        const on = !turns ? glyphDot(FONT_CHONK, now.charCodeAt(i), c, r) : y < 7 ? glyphDot(FONT_CHONK, old.charCodeAt(i), c, y) : y > 7 && glyphDot(FONT_CHONK, now.charCodeAt(i), c, y - 8);
        if (on) this.paintGrad(0, x0 + i * 9 + c, r);
      }
    }
  }
  private year = yearSaid(new Date());

  /** A voice, as the line it draws: over the dark dots behind a quiet word. */
  private drawVoice(v: number, beatPos: number, mid: number): void {
    if (v < 0.03) return;
    this.ledColor(this.hue + 0.5, this.tc3);
    for (let c = 0; c < COLS; c++) {
      const e = Math.sin(Math.PI * (c + 0.5) / COLS);
      const y = 3 + 3.1 * e * Math.min(1, v) * (0.6 + 0.6 * mid) * (Math.sin(c * 0.42 + beatPos * 5.1) * 0.6 + Math.sin(c * 0.23 - beatPos * 3.7) * 0.4);
      const r = Math.round(clamp(y, 0, ROWS - 1)), o = (r * COLS + c) * 4, d = this.pixels.data, k = 0.4 * Math.min(1, v * 1.5);
      if (d[o] + d[o + 1] + d[o + 2] > 0.35) continue;
      this.pixels.dot(c, r, this.tc3.r * k, this.tc3.g * k, this.tc3.b * k);
    }
  }

  private drawSign(way: number, fig: number, s: Readonly<Story>, word: string, pb: number, beat: number, beatPos: number, phase: number, kick: number, inten: number,
    bass: number, a: AudioFrame, count: number, toDrop: number | null): void {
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
    if (this.figureOn) { this.drawFigure(fig, Math.floor(beat / 16), pb, beatPos, phase, kf, a); return; }
    // the starfield as a quiet ground behind a held or slow word
    if (way === WAY.BREATHE || way === WAY.SCROLL_SLOW || way === WAY.CYCLE_SLOW || way === WAY.YEAR) this.drawStars(26, 0.45, beatPos);
    const std = FONT_STD, chonk = FONT_CHONK;
    const wS = textWidth(word, std), wC = textWidth(word, chonk);
    const landing = (way === WAY.SLAM || way === WAY.DIVE) && pb >= 0 ? Math.exp(-pb * 6) : 0;   // slammed in on the phrase's one
    switch (way) {
      case WAY.BOOT: this.drawBoot(word, phase); break;
      case WAY.WAVES: this.drawWaves(word, beatPos, phase, kf); break;
      case WAY.RISE: {
        // with the drop's beat known the light is all the way in when the countdown begins
        const before = toDrop === null ? 0 : fin(s.beatsIn) + toDrop - COUNT_FROM * COUNT_BEATS;
        this.drawRise(word, toDrop === null ? this.farP : before > 1 ? clamp(this.farIn / before, 0, 1) : 1, beatPos, phase);
        break;
      }
      case WAY.COUNT:
        this.drawCount(count, toDrop === null ? 0 : toDrop);
        break;
      case WAY.WALL: this.drawWall(word, Math.max(0, fin(s.beatsIn)), phase); break;
      case WAY.THANKS: {
        // two letters a beat the first time (after it, all at once), then held, warm, a breath on every beat
        const again = beat >= 16, n = again ? THANKS.length : Math.min(THANKS.length, Math.floor(pb * 2) + 1);
        for (let i = 0; i < n; i++) this.charFlash[i & 15] = Math.exp(-(again ? pb : pb * 2 - i) * 1.6);
        this.gradBase = hue - beatPos * 0.01; this.gradStep = 0.005;
        this.bright = 0.74 + 0.18 * Math.exp(-phase * 4);
        this.flashW = 0.2;
        px.text(THANKS, std, Math.floor((COLS - textWidth(THANKS, std)) / 2), n, this.paintChar);
        break;
      }
      case WAY.YEAR: this.drawYear(pb, phase); break;
      case WAY.SLAM: {
        // the fat word slammed in from the right in the last sixteenth of each bar, the old one thrown out left
        const bar = (((pb % 4) + 4) % 4) / 4;
        const home = Math.floor((COLS - wC) / 2);
        this.gradStep = 0.009;
        this.gradBase = hue - beatPos * 0.03;
        this.flashW = Math.max(kf, landing);
        if (bar < 15 / 16) px.text(word, chonk, home, 99, this.paintGrad);
        else {
          const x = (bar - 15 / 16) * 16;
          px.text(word, chonk, Math.round(home - x * (home + wC)), 99, this.paintGrad);
          px.text(word, chonk, Math.round(home + (1 - x) * (COLS - home)), 99, this.paintGrad);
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
        const slowly = way === WAY.CYCLE_SLOW;
        // the dive's word is the dive's one colour: the dot it opens into is the colour of the portal
        this.gradStep = way === WAY.DIVE ? 0 : 0.018;
        this.gradBase = way === WAY.DIVE ? hue : hue - beatPos * (slowly ? 0.03 : 0.125);
        this.bright = slowly ? 0.78 : 0.8 + 0.2 * Math.exp(-phase * 4);
        this.flashW = slowly ? 0 : Math.max(kf * 0.6, landing);
        px.text(word, chonk, Math.floor((COLS - wC) / 2), 99, this.paintGrad);
        break;
      }
      case WAY.TYPE:
      case WAY.TYPE_SLOW: {
        // typed, a block cursor blinking after it; deleted again at the phrase's end
        const slowly = way === WAY.TYPE_SLOW;
        let n = slowly ? Math.min(word.length, Math.floor(pb / 2) + 1) : Math.min(word.length, Math.floor(pb) + 1);
        if (!slowly && pb >= 12) n = Math.max(0, word.length - Math.floor((pb - 12) * 2));
        if (slowly && pb >= 14) n = 0;
        const x0 = Math.floor((COLS - (word.length * 6 + 5)) / 2);
        this.bright = slowly ? 0.8 : 1;
        this.flashW = slowly ? 0 : kf * 0.4;
        px.text(word, std, x0, n, this.paintGrad);
        if (phase < 0.5) {
          const cx = x0 + n * 6;
          const k = this.bright;
          if (slowly) this.bright = 0.4;      // in a breakdown it glows in the word's own colour
          for (let i = 0; i < 5; i++) for (let r = 0; r < ROWS; r++) {
            if (slowly) this.paintGrad(0, cx + i, r); else px.dot(cx + i, r, 0.9 * k, 0.9 * k, 0.95 * k);
          }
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
    // a voice over the breakdown or the outro: the sign draws it
    if (s.chapter === 'breakdown' || s.chapter === 'outro') this.drawVoice(clamp(fin(s.vocal), 0, 1), beatPos, clamp(fin(a.mid), 0, 1));
    if (this.dark > 0) { const d = px.data, k = 1 - 0.96 * this.dark; for (let i = 0; i < d.length; i++) if (i % 4 !== 3) d[i] *= k; }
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
  private festival(s: Readonly<Story>, at: Place, cam: Place, p: number, beatPos: number, phase: number, inten: number, kick: number, calm: number, time: number, f: Frame,
    big: number, drops: number, bpm: number): void {
    const u = this.u, C = f.colors, M = this.mood, dt = this.dtC;
    const peak = 1 - calm, live = Math.min(1, inten);
    const lights = M.stage * (1 - 0.94 * this.dark) + 0.7 * this.hit;
    // colours: the stage's light is B, the logo A, the haze C; each held to an even brightness
    lumCap(this.tc.copy(C.b).lerp(C.a, 0.3), 0.5, u.uStageCol.value);
    u.uStageCol.value.multiplyScalar((0.22 + 0.53 * M.stage) * (1 - 0.8 * this.dark));
    lumCap(this.tc.setRGB(1, 1, 1).lerp(C.b, 0.3), 0.11, u.uFillCol.value);
    u.uFillCol.value.multiplyScalar((0.55 + 0.45 * M.stage) * (1 - 0.85 * this.dark));
    lumCap(this.tc.copy(C.c), 0.3, u.uAmbF.value);
    u.uAmbF.value.multiplyScalar(0.05 * (0.35 + 0.65 * M.stage));
    lumCap(this.tc.copy(C.c).lerp(C.b, 0.3), 0.14, u.uHazeCol.value);
    u.uHazeCol.value.multiplyScalar(0.45 + 0.55 * M.stage);
    u.uFogCol.value.copy(u.uHazeCol.value).multiplyScalar(0.55 * (1 - 0.8 * this.dark));
    lumCap(this.tc.copy(C.b).lerp(C.c, 0.4), 0.11, u.uWashCol.value);
    u.uWashCol.value.multiplyScalar(0.7 + 0.3 * peak + 0.25 * kick * peak);
    lumCap(this.tc.copy(C.c), 0.12, u.uWallCol.value);
    lumCap(this.tc.copy(C.a), 0.85, u.uLogoCol.value);
    lumCap(this.tc.copy(C.b), 0.6, u.uStripCol.value);
    lumCap(this.tc.copy(C.b).lerp(C.a, 0.3), 0.7, u.uLaserCol.value);
    lumCap(this.tc.copy(C.a).lerp(C.b, 0.25), 0.42, u.uBandA.value);
    lumCap(this.tc.copy(C.b).lerp(C.c, 0.35), 0.3, u.uBandB.value);
    lumCap(this.tc.setRGB(1, 1, 1).lerp(C.b, 0.6), 1, u.uNightCol.value);
    u.uWheel.value = fin(f.travel) * 0.02;        // the wheel turns as the music travels, once in some 300 beats
    u.uFair.value = 1 - 0.9 * this.dark;          // the fairground's lamps hold their breath with the sign
    u.uSkyCol.value.setRGB(0.0015, 0.002, 0.005).lerp(u.uHazeCol.value, 0.05 * M.stars);
    u.uStageW.value.set(mix(STAGE_X / 70, 0, big), 0.18, -1).normalize();
    // while a figure plays and the word is off the bar, the stage's logo carries the name
    this.logoBoost += ((this.figureOn ? 1 : 0) - this.logoBoost) * (1 - Math.exp(-dt * 6));
    u.uStage.value.set((1.0 + 0.35 * Math.exp(-phase * 5) * peak * inten) * mix(M.logo, Math.min(1.3, M.logo * 4.3), this.logoBoost), (beatPos / 8) % 1, (beatPos / 4) % 1, fin(f.travel));
    u.uMisc.value.set(2 * Math.tan(this.camera.fov * Math.PI / 360) / Math.max(1, U.uRes.value.y), (0.55 + 0.6 * this.flare * peak + 0.35 * calm) * (1 - this.dark) * mix(1, 0.12, this.wall), lights, calm);

    // ---- the crowd ----
    u.uDance.value.set(M.jump * (0.45 + 0.55 * live), M.hands, M.pump * (0.45 + 0.55 * live), M.sway);
    // the phone lights go out over the field from where we stand as a breakdown begins; in every other chapter they are
    // wherever they are (how far out glides, so no change of chapter puts a field of them on or off at once)
    const from = mix(5, 20, big), wayOut = s.chapter === 'breakdown' ? wayThrough(p, cam.beat) : 1;
    const out = Math.log(from) + (Math.log(FULL) - Math.log(from)) * Math.pow(wayOut, 1 + 0.7 * big);   // (over the grown sign's field we see further)
    this.spread += (out - this.spread) * (this.snap && s.chapter !== 'drop' ? 1 : 1 - Math.exp(-dt * (out < this.spread ? 3 : 1.6)));
    // (they begin round the breakdown's camera: in the middle of its way through its first two phrases, shotFor)
    const F = u.uFld.value, ds = mix(2.5, 1.75 * F.w, big), as = BASE_YAW - 0.28;
    const x = (this.restBar.x - F.x) * F.w * big + Math.sin(as) * ds, z = (this.restBar.z - F.z) * F.w * big + Math.cos(as) * ds, reach = Math.exp(this.spread);
    u.uSpread.value.set(x, z, reach, calm);
    // a breakdown opens dark: its lights come up once their edge has come in from the horizon, and round us: once the
    // camera, on its way from the shot before, stands among them
    const away = Math.hypot((this.usualPos.x - F.x) * F.w - x, (this.usualPos.z - F.z) * F.w - z) / reach;
    const early = s.chapter === 'breakdown' && this.want.phones > M.phones ? Math.max(smooth(0.05, 0.4, this.spread - out), smooth(0.5, 1, away)) : 0;
    M.phones += (this.want.phones - M.phones) * this.glide * (1 - early);
    u.uGlow.value.set(M.phones, M.bands * (1 - 0.9 * this.dark), big, ((beatPos % 64) + 64) % 64);
    // the drop's ring: out from the sign at a run, once; and again, fainter, on every second phrase after it
    // (it runs on when the chapter ends under it; a new one starts where the last has long faded)
    if (this.snap) { this.ringK = 0; this.ringAt = -1e9; }
    if (s.chapter === 'drop') { this.ringK = 1.3; this.ringAt = this.count - at.beat; }
    else if (s.chapter === 'peak' && at.beat >= 0 && at.beat % 32 < 1 && this.count - this.ringAt > 24) { this.ringK = 0.6; this.ringAt = this.count; }
    const ringB = Math.max(0, this.count - this.ringAt);
    // the bands' pattern of the phrase; one turns into the next over two beats
    const band = patternIn(s.chapter, at.phrase);
    if (this.snap) { this.band = this.bandWas = band; this.bandAt = -1e9; } else if (band !== this.band && this.count - this.bandAt >= 2) { this.bandWas = this.band; this.band = band; this.bandAt = this.count; }
    u.uShock.value.set(4 + ringB * 7.5, this.ringK * Math.exp(-ringB * 0.16) * smooth(0, 0.8, ringB), this.bandWas, this.band);
    u.uTurn.value = smooth(0, 2, this.count - this.bandAt);
    u.uBalls.value = M.balls;
    this.toss(s.chapter, big);
    const build = this.rise, swing1 = 3 * dt;       // the beams' heads turn this far in a frame at most
    u.uSignL.value.set((M.sign * (0.85 + 0.35 * this.flare * peak) + 4.5 * this.hit) * (1 - 0.92 * this.dark), mix(0.42, 0.7, big), 0.4 + 0.3 * M.stage + 0.5 * M.phones, mix(0.013, 0.011, big));
    u.uHops.value = ((beatPos / 4) % 4096 + 4096) % 4096;
    u.uStars.value = M.stars * 1.3 * (1 - 0.6 * big * M.stage);

    // ---- beams: on the stage, six on the top truss and four on the deck; once the sign is the stage, a fan from behind
    // its foot; the program changes with the phrase ----
    const prog = ((cam.phrase % 4) + 4) % 4, pb = cam.pb;
    const open = 0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 8);
    for (let i = 0; i < N_BEAMS; i++) {
      const top = i < 6;
      const n = top ? i / 5 : (i - 6) / 3, w = (i % 5) / 4 - 0.5, row = i < 5 ? 1 : -1;
      const o = u.uBeamO.value[i].set(STAGE_X + (top ? -22 + n * 48 : -16 + n * 36), top ? 21 : 3.2, -68);
      o.lerp(this.tv2.set(w * 46, 1.5, -13 - 7 * row), big);
      let ax = 0, tilt = 0.06;
      const rest = (n - 0.5) * (0.6 + 0.9 * open * peak) + 0.15 * Math.sin(time * 0.2);
      if (prog === 0) ax = rest;
      else if (prog === 1) ax = (i % 2 ? 1 : -1) * (0.25 + 0.4 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 4)));
      else if (prog === 2) ax = 0.65 * Math.sin(Math.PI * 2 * pb / 8) + (n - 0.5) * 0.3;
      else { ax = (n - 0.5) * 0.7; tilt = 0.05 + 0.16 * (0.5 - 0.5 * Math.cos(Math.PI * 2 * pb / 16)); }
      ax = mix(ax, rest, smooth(0.2, 0.8, calm));      // gently held, they stand still
      if (!top) tilt += 0.05;
      // through a build they swing in and up to one point
      ax = mix(ax, (0.5 - n) * 0.5, build);
      const swing = prog % 2 ? Math.sin(Math.PI * 2 * pb / 8 + i * 0.6) * 0.22 : row * 0.16 * open;
      ax = mix(ax, w * (1.1 + 0.5 * open) + swing, big);
      tilt = mix(tilt, 0.12 + 0.1 * row, big);
      ax = this.beamX[i] = this.snap ? ax : this.beamX[i] + clamp(ax - this.beamX[i], -swing1, swing1);
      tilt = this.beamT[i] = this.snap ? tilt : this.beamT[i] + clamp(tilt - this.beamT[i], -swing1, swing1);
      u.uBeamD.value[i].set(Math.sin(ax), Math.cos(ax), 0).multiplyScalar(Math.cos(tilt)).add(this.tv.set(0, 0, Math.sin(tilt))).normalize();
      const g = (top ? 0.55 : 0.4) * M.beams * (0.8 + 0.5 * kick * peak) * (1 - 0.95 * this.dark) * (1 + 1.2 * this.hit) * (i % 3 === 1 ? 1 + M.few : 1 - M.few);
      lumCap(this.tc.copy(i % 3 === 2 ? C.a : C.b), 0.6, u.uBeamC.value[i]).multiplyScalar(g);
    }
    // lasers: two fans over the crowd, scanning up and down over the phrase; only while the kick plays
    const lasers = (prog === 1 || prog === 3) && (s.chapter === 'groove' || s.chapter === 'peak') ? 1 : 0;
    this.laser = this.snap ? lasers : this.laser + (lasers - this.laser) * (1 - Math.exp(-dt * 6));
    const lg = (this.laser > 0.002 ? this.laser : 0) * peak * peak * (0.75 + 0.25 * Math.cos(Math.PI * 2 * beatPos)) * Math.min(1, inten + 0.2);
    u.uLaserCol.value.multiplyScalar(lg);
    for (let k = 0; k < 2; k++) {
      u.uLaserO.value[k].set(STAGE_X + (k === 0 ? -14 : 18), 19.5, -62).lerp(this.tv2.set(k === 0 ? -20 : 20, 9, -6), big);
      const tiltL = -0.2 + 0.16 * Math.sin(Math.PI * 2 * pb / 16 + k * 1.7);
      const yawL = mix(k === 0 ? 0.1 : -0.25, k === 0 ? 0.35 : -0.35, big) + 0.25 * Math.sin(Math.PI * 2 * pb / 8 + k);
      for (let j = 0; j < N_LASER; j++) {
        const th = (j / (N_LASER - 1) - 0.5) * 1.1 + yawL + 0.02 * Math.sin(time * 3 + j);
        u.uLaserD.value[k * N_LASER + j].set(Math.sin(th) * Math.cos(tiltL), Math.sin(-tiltL) * -1, Math.cos(th) * Math.cos(tiltL)).normalize();
      }
    }

    // ---- confetti and smoke: fired on the drop and on every second phrase after it ----
    const st = fin(f.t);   // the scene's own time (it stays small) for what goes to the shaders
    // (after it they fire on the bar line itself: a peak begun in the middle of a bar has none already in the air)
    if (s.chapter === 'drop' && bpm > 0) this.shotAt = time - at.beat * 60 / bpm;
    else if (s.chapter === 'peak' && at.beat >= 0 && at.beat % 32 < 0.5 && time - this.shotAt > 3) this.shotAt = time;
    u.uConf.value.set(M.paper, st * 1.15, Math.min(1e3, Math.max(0, time - this.shotAt)), 1 + 0.18 * Math.min(drops, 3));

    // bubbles and dust drift slowly on the journey
    const tr = fin(f.travel);
    u.uDrift.value.set(tr * 0.004 + st * 0.003, tr * 0.006 + st * 0.004, -tr * 0.003);
    this.dustU.uDrift.value.set(st * 0.006, st * 0.01, st * 0.004);
    u.uMany.value = M.bubbles;
    u.uGain.value = 0.55 + 0.6 * calm;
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
