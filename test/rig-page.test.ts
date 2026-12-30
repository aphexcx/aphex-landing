// The rig room's page (/live/rig/): its buttons, their names and their icons.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const page = fs.readFileSync('live/rig/index.html', 'utf8'), script = fs.readFileSync('src/rig/main.ts', 'utf8');
function all(text: string, what: RegExp): string[] { return Array.from(text.matchAll(what), function (m) { return m.slice(1).filter(Boolean); }).flat(); }

test('every button of the page has a name for who hears it, and one that is an icon alone has a tip too', function () {
  const buttons = Array.from(page.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g), function (m) {
    const has = function (what: string): string { return (new RegExp('\\b' + what + '="([^"]+)"').exec(m[1]) || ['', ''])[1]; };
    return { of: m[1], name: has('aria-label'), tip: has('data-tip'), key: has('data-key'), told: has('aria-keyshortcuts'), words: m[2].replace(/<[^>]*>/g, '').trim(), icon: m[2].includes('<svg') };
  });
  assert.ok(buttons.length >= 14, buttons.length + ' buttons');
  buttons.forEach(function (b) {
    assert.ok(b.name || b.words, 'no name: ' + b.of);
    if (!b.words) assert.ok(b.icon && b.tip, 'neither words nor a tip: ' + b.of);
    if (b.words && b.name) assert.ok(b.name.includes(b.words), 'heard and seen are not one name: ' + b.of);
    assert.equal(!!b.key, !!b.told, 'a key that is shown is told as well: ' + b.of);
  });
});

test('the buttons the script makes are all made in one place, and it names them', function () {
  assert.equal(script.split("make('button')").length, 2);
  const made = script.slice(script.indexOf("make('button')"), script.indexOf("make('button')") + 500);
  assert.ok(made.includes("b.setAttribute('aria-label', name);"));
  assert.ok(made.includes('if (look.words) b.append(name); else { b.dataset.tip = name;'));
});

test('every icon the page or its script asks for is in the page, none is there for nothing, and their licence is', function () {
  const there = all(page, /<symbol id="i-([\w-]+)"/g);
  const used = all(page, /href="#i-([\w-]+)"/g).concat(all(script, /\bicon(?:: |\()'([\w-]+)'/g), all(script, /\bicon\(fresh \? '([\w-]+)' : '([\w-]+)'\)/g), all(/const ICONS[^=]*= \{([^}]*)\}/.exec(script)![1], /: '([\w-]+)'/g));
  assert.deepEqual(Array.from(new Set(used)).sort(), there.slice().sort());
  assert.match(page, /Lucide[^]*ISC License/);
});
