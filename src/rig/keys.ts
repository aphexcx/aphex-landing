// What a key does on the page, by where the focus is. While it is in a field, a number or a list to choose from, the keys
// that change the rig or its history are the field's own (the browser's): none of them reaches the rig from there.

export type Command = 'save' | 'undo' | 'redo' | 'move' | 'turn' | 'identify' | 'leave' | 'remove';
type Key = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

const LETTERS: { [key: string]: Command } = { m: 'move', t: 'turn', i: 'identify' };

/** `tag`: the element that has the focus. `take` takes in the number that is being typed there, and says whether it was good. Null: the key does nothing here. */
export function command(k: Key, tag: string, take: () => boolean): Command | null {
  const number = tag === 'INPUT', field = number || tag === 'SELECT' || tag === 'TEXTAREA', held = k.metaKey || k.ctrlKey, key = k.key.toLowerCase();
  if (held && key === 's') return 'save';
  if (held && key === 'z') return field ? null : k.shiftKey ? 'redo' : 'undo';
  if (held || k.altKey) return null;
  // A letter is no part of a number: these work from its field too, once what is typed there was taken in.
  if (LETTERS[k.key]) return !field || number && take() ? LETTERS[k.key] : null;
  if (field) return null;
  return k.key === 'Escape' ? 'leave' : k.key === 'Delete' || k.key === 'Backspace' ? 'remove' : null;
}
