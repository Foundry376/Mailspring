import { keysFromKeystroke } from '../../../../../src/keymap-manager';
import { pressedKeys } from './user-keymap';

// Names people type for keys, as the keymap spells them.
const KEY_ALIASES: [RegExp, string][] = [
  [/\bcmd\b/g, 'command'],
  [/\bcontrol\b/g, 'ctrl'],
  [/\b(option|opt)\b/g, 'alt'],
];

/** Whether a command matches typed text: its name, or one of its keys as written ("ctrl+r"). */
export function matchesQuery(
  label: string,
  bindings: string[],
  query: string,
  platform: string
): boolean {
  const text = query.trim().toLowerCase();
  if (!text) {
    return true;
  }
  if (label.toLowerCase().includes(text)) {
    return true;
  }
  const keyText = pressedKeys(
    KEY_ALIASES.reduce((t, [alias, name]) => t.replace(alias, name), text),
    platform
  );
  return bindings.some((b) => pressedKeys(b, platform).toLowerCase().includes(keyText));
}

function splitKeystroke(keystroke: string) {
  const modifiers = keysFromKeystroke(keystroke);
  return { key: modifiers.pop(), modifiers };
}

/**
 * Whether one of the command's shortcuts includes the keys pressed, in order and each on a key of
 * its own, with at least the modifiers pressed with it: R finds R, Cmd+R and Cmd+Shift+R, and I
 * finds G then I. Modifiers looked up without a key have to be on a later key of the shortcut.
 */
export function matchesKeys(
  bindings: string[],
  keys: string | null,
  platform: string,
  modifiers: string[] = []
): boolean {
  const wanted: { key?: string; modifiers: string[] }[] = keys
    ? pressedKeys(keys, platform).split(' ').map(splitKeystroke)
    : [];
  if (modifiers.length) {
    wanted.push({ modifiers: modifiers.map((m) => (m === 'meta' ? 'command' : m)) });
  }
  return bindings.some((b) => {
    const keystrokes = pressedKeys(b, platform).split(' ').map(splitKeystroke);
    let from = 0;
    return wanted.every((w) => {
      const at = keystrokes.findIndex(
        (k, idx) =>
          idx >= from &&
          (!w.key || k.key === w.key) &&
          w.modifiers.every((m) => k.modifiers.includes(m))
      );
      from = at + 1;
      return at >= 0;
    });
  });
}

/** Whether `keys` start a longer shortcut, so another key could still be pressed after them. */
export function startsLongerShortcut(
  bindings: { [command: string]: string[] },
  keys: string,
  platform: string
): boolean {
  const pressed = pressedKeys(keys, platform);
  return Object.values(bindings).some((list) =>
    list.some((b) => pressedKeys(b, platform).startsWith(`${pressed} `))
  );
}
