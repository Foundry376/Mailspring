import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import PreferencesKeymaps from '../internal_packages/preferences/lib/tabs/preferences-keymaps';
import {
  addedBindings,
  findConflicts,
} from '../internal_packages/preferences/lib/tabs/keymaps/user-keymap';

describe('addedBindings', function () {
  it('is the keys beyond the default ones', function () {
    expect(addedBindings(['e', 's'], ['e'], 'linux')).toEqual(['s']);
  });

  it('treats mod and ctrl as one key on Windows and Linux', function () {
    expect(addedBindings(['ctrl+k'], ['mod+k'], 'linux')).toEqual([]);
    expect(addedBindings(['ctrl+k'], ['mod+k'], 'darwin')).toEqual(['ctrl+k']);
  });
});

describe('findConflicts', function () {
  it('reports an added key that another command has, on both commands', function () {
    const bindings = { 'core:archive-item': ['e', 's'], 'core:star-item': ['s'] };
    expect(findConflicts(bindings, { 'core:archive-item': ['s'] }, 'linux')).toEqual({
      'core:archive-item': { s: ['core:star-item'] },
      'core:star-item': { s: ['core:archive-item'] },
    });
  });

  it("leaves the defaults' own shared keys alone", function () {
    const bindings = { 'contenteditable:underline': ['ctrl+u'], 'core:mark-as-unread': ['ctrl+u'] };
    expect(findConflicts(bindings, {}, 'linux')).toEqual({});
    expect(findConflicts(bindings, { 'core:mark-as-unread': [] }, 'linux')).toEqual({});
  });

  it('matches another spelling of the same key', function () {
    const bindings = { 'core:archive-item': ['mod+k'], 'core:star-item': ['ctrl+k'] };
    expect(findConflicts(bindings, { 'core:archive-item': ['mod+k'] }, 'linux')).toEqual({
      'core:archive-item': { 'mod+k': ['core:star-item'] },
      'core:star-item': { 'ctrl+k': ['core:archive-item'] },
    });
    expect(findConflicts(bindings, { 'core:archive-item': ['mod+k'] }, 'darwin')).toEqual({});
  });

  it('names each other command once, however many spellings of the key it added', function () {
    const bindings = { a: ['mod+s', 'ctrl+s'], b: ['ctrl+s'] };
    expect(findConflicts(bindings, { a: ['mod+s', 'ctrl+s'] }, 'linux').b).toEqual({
      'ctrl+s': ['a'],
    });
  });

  it('matches the same key with its modifiers in another order', function () {
    const bindings = { 'core:archive-item': ['e', 'shift+mod+f'], 'core:forward': ['mod+shift+f'] };
    expect(findConflicts(bindings, { 'core:archive-item': ['shift+mod+f'] }, 'linux')).toEqual({
      'core:archive-item': { 'shift+mod+f': ['core:forward'] },
      'core:forward': { 'mod+shift+f': ['core:archive-item'] },
    });
  });
});

describe('Shortcut conflicts on the Shortcuts page', function () {
  let host: HTMLDivElement;
  let dir: string;
  let keymapPath: string;

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-conflict-'));
    keymapPath = path.join(dir, 'keymap.json');
    spyOn(AppEnv.keymaps, 'getUserKeymapPath').andReturn(keymapPath);
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('the page', function () {
    let all: { [command: string]: string[] };
    const allBindings = () => ({
      'core:archive-item': ['e', 's'],
      'core:star-item': ['s', '*'],
      'core:reply': ['r'],
      'contenteditable:underline': ['ctrl+u'],
      'core:mark-as-unread': ['ctrl+u'],
    });
    const defaults = {
      'core:archive-item': ['e'],
      'core:star-item': ['s', '*'],
      'core:reply': ['r'],
      'contenteditable:underline': ['ctrl+u'],
      'core:mark-as-unread': ['ctrl+u'],
    };
    const config = {
      get: (key: string) => (key === 'core.keymapTemplate' ? 'Gmail' : true),
      set: () => {},
    };
    const render = (userKeymap: object) => {
      fs.writeFileSync(keymapPath, JSON.stringify(userKeymap));
      ReactDOM.render(<PreferencesKeymaps config={config} />, host);
    };
    const row = (label: string) =>
      [...host.querySelectorAll('.shortcut')].find(
        (r) => r.querySelector('.shortcut-name').textContent === label
      );

    beforeEach(function () {
      all = allBindings();
      spyOn(AppEnv.keymaps, 'getBindingsForAllCommands').andCallFake(() => all);
      spyOn(AppEnv.keymaps, 'getBindingsForCommand').andCallFake((c) => all[c] || []);
      spyOn(AppEnv.keymaps, 'getDefaultBindingsForCommand').andCallFake((c) => defaults[c] || []);
    });

    it("counts a key added to Archive that Star has, and marks it on both with the other's name", function () {
      render({ 'core:archive-item': ['e', 's'] });
      expect(host.querySelector('.settings-notice-warning').textContent).toBe(
        '1 shortcut you added also runs another command.'
      );
      const clash = (label: string) =>
        row(label).querySelector<HTMLElement>('.shortcut-chip.conflict').title;
      expect(clash('Archive')).toBe('Also runs Star');
      expect(clash('Star')).toBe('Also runs Archive');
    });

    it('counts every added key that clashes, once, whichever command it clashes with', function () {
      all['core:reply'] = ['r', 'e'];
      render({ 'core:archive-item': ['e', 's'], 'core:reply': ['r', 'e'] });
      expect(host.querySelector('.settings-notice-warning').textContent).toBe(
        '2 shortcuts you added also run other commands.'
      );
    });

    it('says nothing about the defaults sharing a key, even on a changed command', function () {
      all['core:mark-as-unread'] = ['ctrl+u', 'shift+u'];
      render({ 'core:mark-as-unread': ['ctrl+u', 'shift+u'] });
      expect(host.querySelector('.settings-notice-warning')).toBe(null);
      expect(host.querySelector('.shortcut-chip.conflict')).toBe(null);
    });
  });
});
