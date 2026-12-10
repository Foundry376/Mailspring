import fs from 'fs';
import { localized } from 'mailspring-exports';
import { keysFromKeystroke, parseKeymapText } from '../../../../../src/keymap-manager';

export type UserKeymap = { [command: string]: string | string[] };

function readUserKeymapText(keymapPath: string): string {
  try {
    return fs.readFileSync(keymapPath).toString();
  } catch (err) {
    if (err.code === 'ENOENT') return '{}';
    throw err;
  }
}

/** Don't save what this returns: an unreadable file reads as empty. Use updateUserKeymap. */
export function readUserKeymap(keymapPath: string): UserKeymap {
  try {
    return parseKeymapText(readUserKeymapText(keymapPath));
  } catch (err) {
    console.error(err);
    return {};
  }
}

export function canReadUserKeymap(keymapPath: string): boolean {
  try {
    parseKeymapText(readUserKeymapText(keymapPath));
    return true;
  } catch (err) {
    return false;
  }
}

function writeUserKeymap(keymapPath: string, keymap: UserKeymap) {
  try {
    fs.writeFileSync(keymapPath, JSON.stringify(keymap, null, 2));
  } catch (err) {
    AppEnv.showErrorDialog(
      localized(`Mailspring was unable to modify your keymaps at %@.`, keymapPath) +
        ' ' +
        err.toString(),
      { showInMainWindow: true }
    );
  }
}

type UnreadableKeymapChoice = 'edit' | 'restore' | 'cancel';

function showUnreadableKeymapDialog(err: Error): UnreadableKeymapChoice {
  const choices: UnreadableKeymapChoice[] = ['edit', 'restore', 'cancel'];
  const labels = {
    edit: localized('Edit Custom Shortcuts'),
    restore: localized('Restore Defaults'),
    cancel: localized('Cancel'),
  };
  const explanation = localized(
    `This change wasn't saved, and the file is untouched. Edit it to fix the problem, or restore the defaults, which deletes the custom shortcuts in it.`
  );
  const chosen = require('@electron/remote').dialog.showMessageBoxSync(AppEnv.getCurrentWindow(), {
    type: 'warning',
    message: localized(`Mailspring can't read your shortcuts file`),
    detail: `${explanation}\n\n${err.toString()}`,
    buttons: choices.map((choice) => labels[choice]),
    defaultId: 0,
    cancelId: choices.indexOf('cancel'),
  });
  return choices[chosen];
}

/** Deletes every custom shortcut, whether or not the file can be read. */
export function resetUserKeymap() {
  writeUserKeymap(AppEnv.keymaps.getUserKeymapPath(), {});
}

export function updateUserKeymap(change: (keymap: UserKeymap) => UserKeymap) {
  const keymapPath = AppEnv.keymaps.getUserKeymapPath();
  let keymap: UserKeymap;
  try {
    keymap = parseKeymapText(readUserKeymapText(keymapPath));
  } catch (err) {
    const choice = showUnreadableKeymapDialog(err);
    if (choice === 'edit') {
      require('@electron/remote').shell.showItemInFolder(keymapPath);
    } else if (choice === 'restore') {
      resetUserKeymap();
    }
    return;
  }
  writeUserKeymap(keymapPath, change(keymap));
}

/**
 * One key press in keymap syntax, with its modifiers joined by "+". The platform's command key is
 * written as "mod", which the keymap reads as Cmd on macOS and Ctrl elsewhere.
 */
export function keystrokeFromKey(key: string, modifiers: string[], platform: string): string {
  const keystroke = [...modifiers, key].join('+');
  return platform === 'darwin'
    ? keystroke.replace(/meta/g, 'mod')
    : keystroke.replace(/ctrl/g, 'mod');
}

/** The command's keys with `binding` added after them, unless it is already one of them. */
export function withBinding(bindings: string[], binding: string, platform: string): string[] {
  const added = pressedKeys(binding, platform);
  return bindings.some((b) => pressedKeys(b, platform) === added)
    ? bindings
    : [...bindings, binding];
}

const MODIFIER_ORDER = ['command', 'ctrl', 'alt', 'shift'];

/**
 * The keys a binding stands for here, spelled one way: "mod" is Cmd on macOS and Ctrl elsewhere,
 * "meta" and "command" are one key, and modifiers come in one order. Mousetrap reads every
 * spelling as the same key, but the recorder writes Cmd+Shift+R as shift+mod+r where the keymaps
 * have mod+shift+r.
 */
export function pressedKeys(binding: string, platform: string): string {
  const mod = platform === 'darwin' ? 'command' : 'ctrl';
  return binding
    .split(' ')
    .map((keystroke) => {
      const parts = keysFromKeystroke(keystroke);
      const key = parts.pop();
      const modifiers = parts
        .map((m) => (m === 'mod' ? mod : m === 'meta' ? 'command' : m))
        .sort((a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b));
      return [...modifiers, key].join('+');
    })
    .join(' ');
}

/**
 * The command's keys without `binding`, and without any other spelling of the same keys: a
 * template may list mod+a beside ctrl+a, which are one key on Windows and Linux.
 */
export function withoutBinding(bindings: string[], binding: string, platform: string): string[] {
  const removed = pressedKeys(binding, platform);
  return bindings.filter((b) => pressedKeys(b, platform) !== removed);
}

/** The commands in `bindings` that run on `binding`. */
export function commandsOnKey(
  bindings: { [command: string]: string[] },
  binding: string,
  platform: string
): string[] {
  const key = pressedKeys(binding, platform);
  return Object.keys(bindings).filter((command) =>
    bindings[command].some((b) => pressedKeys(b, platform) === key)
  );
}

/**
 * The keymap with `binding` added to `command`'s keys, and taken from every other command in
 * `bindings` that runs on it.
 */
export function keymapWithBinding(
  keymap: UserKeymap,
  bindings: { [command: string]: string[] },
  command: string,
  binding: string,
  platform: string
): UserKeymap {
  const changed = { ...keymap, [command]: withBinding(bindings[command], binding, platform) };
  for (const other of commandsOnKey(bindings, binding, platform)) {
    if (other !== command) {
      changed[other] = withoutBinding(bindings[other], binding, platform);
    }
  }
  return changed;
}

/** The keymap with each of `commands` set to no keys, which unbinds it over the template. */
export function clearedKeymap(keymap: UserKeymap, commands: string[]): UserKeymap {
  const cleared = { ...keymap };
  for (const command of commands) {
    cleared[command] = [];
  }
  return cleared;
}

/** The keymap without `commands`, so they take their set's keys again. */
export function restoredKeymap(keymap: UserKeymap, commands: string[]): UserKeymap {
  const restored = { ...keymap };
  for (const command of commands) {
    delete restored[command];
  }
  return restored;
}

/** The command's keys that its default keys don't already include. */
export function addedBindings(bindings: string[], defaults: string[], platform: string): string[] {
  const defaultKeys = defaults.map((b) => pressedKeys(b, platform));
  return bindings.filter((b) => !defaultKeys.includes(pressedKeys(b, platform)));
}

/** For each command, which of its keys clash, and with which other commands. */
export type Conflicts = { [command: string]: { [binding: string]: string[] } };

/**
 * Keys the user added that another command also has. Every command bound to a key runs when it
 * is pressed, so both act. The defaults' own overlaps are left out: templates give one key to
 * commands that act in different places, like Outlook's Ctrl+U, which underlines in the composer
 * and marks unread in the mail list.
 */
export function findConflicts(
  bindings: { [command: string]: string[] },
  added: { [command: string]: string[] },
  platform: string
): Conflicts {
  const conflicts: Conflicts = {};
  const note = (command: string, binding: string, other: string) => {
    conflicts[command] = conflicts[command] || {};
    conflicts[command][binding] = conflicts[command][binding] || [];
    if (!conflicts[command][binding].includes(other)) {
      conflicts[command][binding].push(other);
    }
  };
  for (const command of Object.keys(added)) {
    for (const binding of added[command]) {
      const key = pressedKeys(binding, platform);
      for (const other of Object.keys(bindings)) {
        const clash =
          other !== command && bindings[other].find((b) => pressedKeys(b, platform) === key);
        if (clash) {
          note(command, binding, other);
          note(other, clash, command);
        }
      }
    }
  }
  return conflicts;
}
