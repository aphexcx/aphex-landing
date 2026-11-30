// The shaders' shared preambles (GLSL_COMMON, the shadertoy kit's) declare the change-of-show uniforms for every
// show: a show that declares a uniform of the same name does not compile (a redefinition) and is dropped. Machine
// declares its own uArrive, which is why the contract's names are uShowExit and uShowArrive.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { GLSL_COMMON, U } from '../src/visualizer/scene';

const SCENES = path.join(__dirname, '..', '..', 'src', 'visualizer', 'scenes');
const CONTRACT = ['uShowExit', 'uShowArrive', 'aphexExit', 'aphexArrive'];

/** The names a GLSL source declares as uniforms (`uniform <type> a, b[4], c;`). */
function uniforms(src: string): string[] {
  const out: string[] = [];
  const re = /uniform\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+([^;]+);/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) !== null) m[1].split(',').forEach(function (n) { out.push(n.trim().replace(/\[.*$/, '')); });
  return out;
}

test('the contract\'s uniforms are declared once, by the shared preambles, and fed from U', function () {
  const common = uniforms(GLSL_COMMON);
  assert.ok(common.indexOf('uShowExit') >= 0 && common.indexOf('uShowArrive') >= 0, 'GLSL_COMMON declares them');
  assert.ok('uShowExit' in U && 'uShowArrive' in U, 'U holds them');
  const kit = fs.readFileSync(path.join(SCENES, 'shadertoy-kit.ts'), 'utf8');
  assert.ok(/uniform float aphexExit, aphexArrive;/.test(kit) && /aphexExit: U\.uShowExit/.test(kit), 'the kit declares and feeds its own');
});

test('no show declares a uniform that the shared preambles declare for the change of show', function () {
  const files = fs.readdirSync(SCENES).filter(function (f) { return f.endsWith('.ts') && f !== 'shadertoy-kit.ts'; });
  assert.ok(files.length > 10, 'the scenes were found: ' + files.length);
  for (const f of files) {
    const names = uniforms(fs.readFileSync(path.join(SCENES, f), 'utf8'));
    for (const n of CONTRACT) assert.ok(names.indexOf(n) < 0, f + ' declares ' + n + ' itself: it would not compile');
  }
});
