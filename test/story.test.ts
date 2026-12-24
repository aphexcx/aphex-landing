// The story contract (src/visualizer/story.ts): the chapters' order, and the shared uniforms every shader reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { AudioFrame } from '../src/visualizer/audio';
import { AT_REST, Frame, U, updateShared } from '../src/visualizer/scene';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';

function frame(story: Story): Frame {
  const c = new THREE.Color();
  return Object.assign({ audio: { beat: 0, intensity: 1 } as AudioFrame, t: 0, beats: 0, travel: 0, dt: 1 / 60, colors: { a: c, b: c, c }, variant: 0, story }, AT_REST);
}
function fed(): number[] {
  return [U.uChapter, U.uChapterP, U.uBuild, U.uToDrop, U.uDrops, U.uVocal].map(function (u) { return u.value; });
}

test('the shared uniforms stand at the story at rest before any frame', function () {
  assert.deepEqual(fed(), [1, 0, 0, -1, 0, 0]);
});

test('each chapter reaches the shaders as its index, its progress, and a build only while it builds', function () {
  const order: Chapter[] = ['intro', 'groove', 'breakdown', 'build', 'drop', 'peak', 'outro'];
  assert.deepEqual(CHAPTERS, order);
  order.forEach(function (chapter, i) {
    updateShared(frame(Object.assign({}, STORY_AT_REST, { chapter, p: 0.25, drops: 2, vocal: 0.5 })));
    assert.deepEqual(fed(), [i, 0.25, chapter === 'build' ? 0.25 : 0, -1, 2, 0.5], chapter);
  });
  // a drop on its first beat (0) is not "no drop known" (-1)
  for (const toDrop of [32, 0.5, 0]) {
    updateShared(frame(Object.assign({}, STORY_AT_REST, { toDrop })));
    assert.equal(U.uToDrop.value, toDrop);
  }
});
