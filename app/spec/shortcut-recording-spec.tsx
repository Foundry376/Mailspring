import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import CommandItem from '../internal_packages/preferences/lib/tabs/keymaps/command-item';
import {
  keystrokeFromKey,
  withBinding,
  commandsOnKey,
  readUserKeymap,
  canReadUserKeymap,
  updateUserKeymap,
} from '../internal_packages/preferences/lib/tabs/keymaps/user-keymap';

const BROKEN_KEYMAP = '{ "core:star-item": ["s"] "core:reply": ["r"] }';
const KEY_CODES = {
  e: 69,
  g: 71,
  i: 73,
  k: 75,
  l: 76,
  s: 83,
  enter: 13,
  esc: 27,
  ctrl: 17,
  meta: 91,
};

describe('keystrokeFromKey', function () {
  it('joins modifiers to the key, writing the command key as mod', function () {
    expect(keystrokeFromKey('k', ['shift', 'ctrl'], 'linux')).toBe('shift+mod+k');
    expect(keystrokeFromKey('k', ['meta'], 'darwin')).toBe('mod+k');
  });
});

describe('withBinding', function () {
  it('adds the binding after the keys the command already has', function () {
    expect(withBinding(['e'], 'k', 'linux')).toEqual(['e', 'k']);
  });

  it('does not add a key the command already has', function () {
    expect(withBinding(['e', 'k'], 'k', 'linux')).toEqual(['e', 'k']);
  });

  it('does not add a key the command has with its modifiers in another order', function () {
    expect(withBinding(['mod+shift+r'], 'shift+mod+r', 'linux')).toEqual(['mod+shift+r']);
  });
});

describe('commandsOnKey', function () {
  it('finds the commands that run on a key, whatever order its modifiers are written in', function () {
    const bindings = { 'core:reply-all': ['mod+shift+r'], 'core:reply': ['mod+r'] };
    expect(commandsOnKey(bindings, 'shift+mod+r', 'darwin')).toEqual(['core:reply-all']);
  });
});

describe('readUserKeymap', function () {
  it('reads a missing or unreadable keymap as empty', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-read-'));
    spyOn(console, 'error');
    expect(readUserKeymap(path.join(dir, 'missing.json'))).toEqual({});
    expect(console.error).not.toHaveBeenCalled();
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');
    expect(readUserKeymap(path.join(dir, 'broken.json'))).toEqual({});
    expect(console.error).toHaveBeenCalled();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('canReadUserKeymap', function () {
  it('reads a missing or blank file, or an object of commands, and nothing else', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-can-read-'));
    const canRead = (text: string) => {
      fs.writeFileSync(path.join(dir, 'keymap.json'), text);
      return canReadUserKeymap(path.join(dir, 'keymap.json'));
    };
    expect(canReadUserKeymap(path.join(dir, 'missing.json'))).toBe(true);
    expect(canRead(' \n')).toBe(true);
    expect(canRead('{ "core:archive-item": ["e"] }')).toBe(true);
    expect(canRead('{ not json')).toBe(false);
    expect(canRead('null')).toBe(false);
    expect(canRead('[]')).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('updateUserKeymap', function () {
  const remote = require('@electron/remote');
  let dir: string;
  let keymapPath: string;
  let answer: string;
  let options: Electron.MessageBoxSyncOptions;

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-update-'));
    keymapPath = path.join(dir, 'keymap.json');
    answer = 'Cancel';
    options = undefined;
    spyOn(AppEnv.keymaps, 'getUserKeymapPath').andReturn(keymapPath);
    spyOn(remote.shell, 'showItemInFolder');
    spyOn(remote.dialog, 'showMessageBoxSync').andCallFake((win, opts) => {
      options = opts;
      return opts.buttons.indexOf(answer);
    });
  });

  afterEach(function () {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const fileText = () => fs.readFileSync(keymapPath).toString();
  const update = () => updateUserKeymap((keymap) => ({ ...keymap, 'core:archive-item': ['e'] }));
  const updateAnswering = (contents: string, chosen: string) => {
    fs.writeFileSync(keymapPath, contents);
    answer = chosen;
    update();
  };

  it('starts a keymap when there is no file yet', function () {
    update();
    expect(remote.dialog.showMessageBoxSync).not.toHaveBeenCalled();
    expect(JSON.parse(fileText())).toEqual({ 'core:archive-item': ['e'] });
  });

  it('shows a broken file when you choose to edit it, and leaves it alone', function () {
    updateAnswering(BROKEN_KEYMAP, 'Edit Custom Shortcuts');
    expect(remote.shell.showItemInFolder).toHaveBeenCalledWith(keymapPath);
    expect(fileText()).toBe(BROKEN_KEYMAP);
  });

  it('leaves a broken file alone when cancelled', function () {
    updateAnswering(BROKEN_KEYMAP, 'Cancel');
    expect(remote.shell.showItemInFolder).not.toHaveBeenCalled();
    expect(fileText()).toBe(BROKEN_KEYMAP);
  });

  it('replaces a broken file only when you choose to restore the defaults', function () {
    updateAnswering(BROKEN_KEYMAP, 'Restore Defaults');
    expect(fileText()).toBe('{}');
  });

  it('keeps Enter and Esc from deleting the shortcuts in a broken file', function () {
    updateAnswering(BROKEN_KEYMAP, 'Cancel');
    expect(options.buttons[options.defaultId]).toBe('Edit Custom Shortcuts');
    expect(options.buttons[options.cancelId]).toBe('Cancel');
  });

  it("doesn't take a file it can't open for an empty one", function () {
    fs.mkdirSync(keymapPath);
    update();
    expect(options.buttons).toEqual(['Edit Custom Shortcuts', 'Restore Defaults', 'Cancel']);
  });

  it('saves into a blank file as if there were no file', function () {
    fs.writeFileSync(keymapPath, ' \n');
    update();
    expect(remote.dialog.showMessageBoxSync).not.toHaveBeenCalled();
    expect(JSON.parse(fileText())).toEqual({ 'core:archive-item': ['e'] });
  });
});

describe('Recording a shortcut on the Shortcuts page', function () {
  let host: HTMLDivElement;
  let dir: string;
  let keymapPath: string;

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-record-'));
    keymapPath = path.join(dir, 'keymap.json');
    fs.writeFileSync(keymapPath, JSON.stringify({ 'core:star-item': ['s'] }));
    spyOn(AppEnv.keymaps, 'getUserKeymapPath').andReturn(keymapPath);
    spyOn(AppEnv.keymaps, 'suspendAllKeymaps');
    spyOn(AppEnv.keymaps, 'resumeAllKeymaps');
    host = document.createElement('div');
    document.body.appendChild(host);
    renderRow();
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const renderRow = (singleKeysOff = false) =>
    ReactDOM.render(
      <CommandItem
        command="core:archive-item"
        label="Archive"
        listedBindings={{
          'core:archive-item': ['e'],
          'core:star-item': ['s', 'l'],
          'core:mark-as-unread': ['u', 'l'],
          'navigation:go-to-inbox': ['g i'],
        }}
        customized={false}
        added={[]}
        conflicts={{}}
        singleKeysOff={singleKeysOff}
      />,
      host
    );
  const addButton = () => host.querySelector('.add-shortcut') as HTMLButtonElement;
  const recorder = () => host.querySelector('.shortcut-recorder') as HTMLElement;
  const press = (
    key: keyof typeof KEY_CODES,
    mods: { ctrlKey?: boolean; metaKey?: boolean; preventDefault?: () => void } = {}
  ) =>
    ReactTestUtils.Simulate.keyDown(recorder(), {
      key,
      keyCode: KEY_CODES[key],
      which: KEY_CODES[key],
      ...mods,
    });
  const saved = () => JSON.parse(fs.readFileSync(keymapPath).toString());
  const isMac = process.platform === 'darwin';
  const commandKeyName = isMac ? 'meta' : 'ctrl';
  const commandKey = isMac ? { metaKey: true } : { ctrlKey: true };
  const startRecording = () => ReactTestUtils.Simulate.click(addButton());

  it('records only after + is clicked, with every other shortcut suspended', function () {
    expect(recorder()).toBe(null);
    startRecording();
    expect(document.activeElement).toBe(recorder());
    expect(AppEnv.keymaps.suspendAllKeymaps).toHaveBeenCalled();
  });

  it('saves a single plain key on Enter, keeping the existing keys', function () {
    startRecording();
    press('k');
    expect(saved()['core:archive-item']).toBe(undefined);
    press('enter');
    expect(saved()).toEqual({ 'core:star-item': ['s'], 'core:archive-item': ['e', 'k'] });
    expect(AppEnv.keymaps.resumeAllKeymaps).toHaveBeenCalled();
    expect(document.activeElement).toBe(addButton());
  });

  it("leaves a keymap.json it can't read as it was, and says so", function () {
    fs.writeFileSync(keymapPath, BROKEN_KEYMAP);
    const showDialog = spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake(
      (win, { buttons }) => buttons.indexOf('Cancel')
    );
    startRecording();
    press('k');
    press('enter');
    expect(fs.readFileSync(keymapPath).toString()).toBe(BROKEN_KEYMAP);
    expect(showDialog).toHaveBeenCalled();
  });

  it('records two plain keys as a sequence', function () {
    startRecording();
    press('g');
    press('i');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'g i']);
  });

  it('records a key with a modifier', function () {
    startRecording();
    press(commandKeyName, commandKey);
    press('k', commandKey);
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'mod+k']);
  });

  it('records Enter as the first key, saved by a second Enter', function () {
    startRecording();
    press('enter');
    expect(saved()['core:archive-item']).toBe(undefined);
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'enter']);
  });

  it('ends a shortcut at Enter as the first key, so the next key starts a new one', function () {
    startRecording();
    press('enter');
    press('k');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'k']);
  });

  it('starts a new shortcut when a key follows two keys', function () {
    startRecording();
    press('k');
    press('i');
    press('k');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'k']);
  });

  it('starts a new shortcut when a key follows a key with a modifier', function () {
    startRecording();
    press(commandKeyName, commandKey);
    press('k', commandKey);
    press('i');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'i']);
  });

  it('records Enter with a modifier as a key, not as Save', function () {
    startRecording();
    press('k');
    press('enter', commandKey);
    expect(saved()['core:archive-item']).toBe(undefined);
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'k mod+enter']);
  });

  it('starts over at Enter with a modifier after a taken key, taking nothing', function () {
    startRecording();
    press('s');
    press('enter', commandKey);
    press('enter');
    expect(saved()).toEqual({ 'core:star-item': ['s'], 'core:archive-item': ['e', 'mod+enter'] });
  });

  it('keeps a key the command already runs when it is saved again', function () {
    startRecording();
    press('e');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e']);
  });

  it("ends a shortcut at a key the command already runs, so that key isn't lost to a sequence", function () {
    startRecording();
    press('e');
    press('k');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'k']);
  });

  it('takes a key another command runs from it, once asked', function () {
    startRecording();
    press('s');
    expect(saved()['core:archive-item']).toBe(undefined);
    press('enter');
    expect(saved()).toEqual({ 'core:star-item': ['l'], 'core:archive-item': ['e', 's'] });
  });

  it('takes a key from every command that runs it', function () {
    startRecording();
    press('l');
    press('enter');
    expect(saved()).toEqual({
      'core:star-item': ['s'],
      'core:mark-as-unread': ['u'],
      'core:archive-item': ['e', 'l'],
    });
  });

  it('ends a shortcut at a key another command runs, so the next key starts a new one', function () {
    startRecording();
    press('s');
    press('k');
    press('enter');
    expect(saved()).toEqual({ 'core:star-item': ['s'], 'core:archive-item': ['e', 'k'] });
  });

  it('saves a key that starts other shortcuts only once a second key follows it', function () {
    startRecording();
    press('g');
    press('enter');
    expect(saved()['core:archive-item']).toBe(undefined);
    expect(recorder()).not.toBe(null);
    press('k');
    press('enter');
    expect(saved()['core:archive-item']).toEqual(['e', 'g k']);
  });

  it("turns single-key shortcuts on from the note that a key won't run, saving nothing", function () {
    const setConfig = spyOn(AppEnv.config, 'set');
    renderRow(true);
    startRecording();
    press('k');
    ReactTestUtils.Simulate.click(host.querySelector('.shortcut-recorder-callout a'));
    expect(setConfig).toHaveBeenCalledWith('core.keymapSingleKeys', true);
    expect(recorder()).toBe(null);
    expect(saved()['core:archive-item']).toBe(undefined);
    expect(AppEnv.keymaps.resumeAllKeymaps).toHaveBeenCalled();
  });

  it('records nothing when Esc is pressed', function () {
    startRecording();
    press('esc');
    expect(saved()['core:archive-item']).toBe(undefined);
    expect(recorder()).toBe(null);
    expect(AppEnv.keymaps.resumeAllKeymaps).toHaveBeenCalled();
    expect(document.activeElement).toBe(addButton());
  });

  it('keeps a recorded key from doing anything else, such as Tab moving focus', function () {
    startRecording();
    const preventDefault = jasmine.createSpy('preventDefault');
    press('k', { preventDefault });
    expect(preventDefault).toHaveBeenCalled();
  });

  it('records nothing when focus leaves the recorder, and leaves focus where it went', function () {
    const elsewhere = document.createElement('input');
    host.appendChild(elsewhere);
    startRecording();
    press('k');
    elsewhere.focus();
    expect(document.activeElement).toBe(elsewhere);
    expect(saved()['core:archive-item']).toBe(undefined);
    expect(recorder()).toBe(null);
    expect(AppEnv.keymaps.resumeAllKeymaps).toHaveBeenCalled();
  });

  it('gives the keyboard back if the page closes mid-recording', function () {
    startRecording();
    press('k');
    ReactDOM.unmountComponentAtNode(host);
    expect(AppEnv.keymaps.resumeAllKeymaps).toHaveBeenCalled();
    expect(saved()['core:archive-item']).toBe(undefined);
  });
});
