import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import CommandItem from '../internal_packages/preferences/lib/tabs/keymaps/command-item';
import PreferencesKeymaps from '../internal_packages/preferences/lib/tabs/preferences-keymaps';
import displayedKeybindings from '../internal_packages/preferences/lib/tabs/keymaps/displayed-keybindings';
import {
  pressedKeys,
  withoutBinding,
  clearedKeymap,
} from '../internal_packages/preferences/lib/tabs/keymaps/user-keymap';

describe('pressedKeys', function () {
  it('reads mod as Cmd on macOS and Ctrl elsewhere', function () {
    expect(pressedKeys('mod+a', 'darwin')).toBe('command+a');
    expect(pressedKeys('mod+a', 'linux')).toBe('ctrl+a');
  });

  it('spells a key one way, whatever the order or name of its modifiers', function () {
    expect(pressedKeys('shift+mod+r', 'linux')).toBe(pressedKeys('mod+shift+r', 'linux'));
    expect(pressedKeys('meta+alt+i', 'darwin')).toBe(pressedKeys('mod+alt+i', 'darwin'));
    expect(pressedKeys('+', 'linux')).toBe('+');
    expect(pressedKeys('mod++', 'linux')).toBe(pressedKeys('mod+plus', 'linux'));
  });
});

describe('withoutBinding', function () {
  it('removes the key and every other spelling of it', function () {
    expect(withoutBinding(['mod+a', 'ctrl+a', 'x'], 'mod+a', 'linux')).toEqual(['x']);
    expect(withoutBinding(['mod+a', 'ctrl+a', 'x'], 'mod+a', 'darwin')).toEqual(['ctrl+a', 'x']);
  });
});

describe('clearedKeymap', function () {
  it('gives each command no keys and keeps the rest of the keymap', function () {
    const keymap = { 'core:star-item': ['s'] };
    expect(clearedKeymap(keymap, ['core:archive-item'])).toEqual({
      'core:star-item': ['s'],
      'core:archive-item': [],
    });
    expect(keymap).toEqual({ 'core:star-item': ['s'] });
  });
});

describe('Removing shortcuts on the Shortcuts page', function () {
  let host: HTMLDivElement;
  let dir: string;
  let keymapPath: string;

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-remove-'));
    keymapPath = path.join(dir, 'keymap.json');
    fs.writeFileSync(keymapPath, JSON.stringify({ 'core:star-item': ['s'] }));
    spyOn(AppEnv.keymaps, 'getUserKeymapPath').andReturn(keymapPath);
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const saved = () => JSON.parse(fs.readFileSync(keymapPath).toString());
  const renderRow = (bindings: string[], customized = false) =>
    ReactDOM.render(
      <CommandItem
        command="core:archive-item"
        label="Archive"
        bindings={bindings}
        customized={customized}
        added={[]}
        conflicts={{}}
        singleKeysOff={false}
      />,
      host
    );
  const removeButtons = () => [...host.querySelectorAll('.remove-shortcut')] as HTMLElement[];

  describe('one command', function () {
    it('removes one key and keeps the others', function () {
      renderRow(['e', 'k']);
      ReactTestUtils.Simulate.click(removeButtons()[0]);
      expect(saved()).toEqual({ 'core:star-item': ['s'], 'core:archive-item': ['k'] });
    });

    it('leaves a command with no keys once its last one is removed', function () {
      renderRow(['e']);
      ReactTestUtils.Simulate.click(removeButtons()[0]);
      expect(saved()['core:archive-item']).toEqual([]);
    });

    if (process.platform !== 'darwin') {
      it('shows mod+a and ctrl+a as the one key they are, and removes both', function () {
        renderRow(['mod+a', 'ctrl+a']);
        expect(removeButtons().length).toBe(1);
        ReactTestUtils.Simulate.click(removeButtons()[0]);
        expect(saved()['core:archive-item']).toEqual([]);
      });
    }

    it('marks a changed command next to its name, and labels the add button', function () {
      renderRow(['e']);
      expect(host.querySelector('.changed-dot')).toBe(null);
      expect(host.querySelector('.add-shortcut').textContent).toBe('+ Add');
      renderRow(['k'], true);
      expect(host.querySelector('.changed-dot').getAttribute('title')).toBe(
        'Changed from the default'
      );
    });

    it('shows single keys as off while those are turned off, and leaves the rest', function () {
      ReactDOM.render(
        <CommandItem
          command="core:reply"
          label="Reply"
          bindings={['r', 'mod+r']}
          customized={false}
          added={[]}
          conflicts={{}}
          singleKeysOff
        />,
        host
      );
      const chips = [...host.querySelectorAll('.shortcut-chip')] as HTMLElement[];
      expect(chips.map((c) => c.classList.contains('off'))).toEqual([true, false]);
      expect(chips[0].title).toBe('Off: single-key shortcuts are turned off');
    });

    it('shows None for a command with no keys', function () {
      renderRow([]);
      expect(host.querySelector('.values').textContent).toBe('None');
    });

    it('offers Reset only once the command differs from the template', function () {
      renderRow(['e']);
      expect(host.querySelector('.reset-shortcut')).toBe(null);
      fs.writeFileSync(
        keymapPath,
        JSON.stringify({ 'core:star-item': ['s'], 'core:archive-item': ['k'] })
      );
      renderRow(['k'], true);
      ReactTestUtils.Simulate.click(host.querySelector('.reset-shortcut'));
      expect(saved()).toEqual({ 'core:star-item': ['s'] });
    });

    it('hides Reset while a key is being recorded', function () {
      spyOn(AppEnv.keymaps, 'suspendAllKeymaps');
      spyOn(AppEnv.keymaps, 'resumeAllKeymaps');
      renderRow(['k'], true);
      ReactTestUtils.Simulate.click(host.querySelector('.add-shortcut'));
      expect(host.querySelector('.reset-shortcut')).toBe(null);
    });
  });

  describe('the whole page', function () {
    let reloadKeymaps: () => void;
    let singleKeys: boolean;
    const config = {
      get: (key: string) => (key === 'core.keymapTemplate' ? 'Gmail' : singleKeys),
      set: (key: string, value: any) => {},
      toggle: (key: string) => {},
    };
    const sectionCommands = (i: number) => displayedKeybindings[i].items.map(([c]) => c);
    const allCommands = displayedKeybindings.flatMap((s) => s.items.map(([c]) => c));

    beforeEach(function () {
      singleKeys = true;
      spyOn(AppEnv.keymaps, 'onDidReloadKeymap').andCallFake((callback) => {
        reloadKeymaps = callback;
        return { dispose: () => {} };
      });
      ReactDOM.render(<PreferencesKeymaps config={config} />, host);
    });

    it('shows the switch off, and single keys as off, while they are turned off', function () {
      singleKeys = false;
      spyOn(AppEnv.keymaps, 'getBindingsForCommand').andCallFake((c) =>
        c === 'core:archive-item' ? ['e', 'mod+e'] : []
      );
      ReactDOM.unmountComponentAtNode(host);
      ReactDOM.render(<PreferencesKeymaps config={config} />, host);
      expect(host.querySelector('[role=switch]').getAttribute('aria-checked')).toBe('false');
      const archive = [...host.querySelectorAll('.shortcut')].find(
        (r) => r.querySelector('.shortcut-name').textContent === 'Archive'
      );
      const chips = [...archive.querySelectorAll('.shortcut-chip')];
      expect(chips.map((c) => c.classList.contains('off'))).toEqual([true, false]);
    });

    it('turns single-key shortcuts off and on from its switch', function () {
      const toggle = spyOn(config, 'toggle');
      const singleKeysSwitch = host.querySelector('[role=switch]');
      expect(singleKeysSwitch.getAttribute('aria-checked')).toBe('true');
      ReactTestUtils.Simulate.click(singleKeysSwitch);
      expect(toggle).toHaveBeenCalledWith('core.keymapSingleKeys');
    });

    it('saves Mailspring as no set, and None as the None set', function () {
      const set = spyOn(config, 'set');
      const picker = host.querySelector<HTMLSelectElement>(
        'select[aria-label="Default shortcut set"]'
      );
      const choose = (name: string) => {
        picker.value = [...picker.options].find((o) => o.textContent === name).value;
        ReactTestUtils.Simulate.change(picker);
      };
      choose('Mailspring');
      expect(set).toHaveBeenCalledWith('core.keymapTemplate', '');
      choose('None');
      expect(set).toHaveBeenCalledWith('core.keymapTemplate', 'None');
    });

    it('lists a row for every command, in one set of sections', function () {
      expect(host.querySelectorAll('.shortcut-sections .shortcut').length).toBe(allCommands.length);
    });

    it("clears one section's commands with that section's Clear, keeping the rest", function () {
      const clearLinks = host.querySelectorAll('.clear-section');
      ReactTestUtils.Simulate.click(clearLinks[0]);
      const expected = { 'core:star-item': ['s'] };
      for (const command of sectionCommands(0)) expected[command] = [];
      expect(sectionCommands(0)).not.toContain('core:star-item');
      expect(saved()).toEqual(expected);
    });

    it("resets one section's commands with that section's Reset, keeping the rest", function () {
      const keymap = {
        'core:star-item': ['s'],
        [sectionCommands(0)[0]]: [],
        'calendar:go-to-today': ['t'],
      };
      fs.writeFileSync(keymapPath, JSON.stringify(keymap));
      reloadKeymaps();
      const resetLinks = host.querySelectorAll('.reset-section');
      expect(resetLinks.length).toBe(2);
      ReactTestUtils.Simulate.click(resetLinks[0]);
      expect(saved()).toEqual({ 'core:star-item': ['s'], 'calendar:go-to-today': ['t'] });
    });

    it("leaves a keymap.json it can't read as it was when clearing, and says so", function () {
      const unreadable = '{ "core:star-item": ["s"] "core:reply": ["r"] }';
      fs.writeFileSync(keymapPath, unreadable);
      const showDialog = spyOn(
        require('@electron/remote').dialog,
        'showMessageBoxSync'
      ).andCallFake((win, { buttons }) => buttons.indexOf('Cancel'));
      ReactTestUtils.Simulate.click(host.querySelector('.clear-section'));
      expect(fs.readFileSync(keymapPath).toString()).toBe(unreadable);
      expect(showDialog).toHaveBeenCalled();
    });

    it('offers Reset on the commands the user keymap sets, as the file changes', function () {
      const resetsFor = () =>
        [...host.querySelectorAll('.shortcut')]
          .filter((row) => row.querySelector('.reset-shortcut'))
          .map((row) => row.querySelector('.shortcut-name').textContent);
      expect(resetsFor()).toEqual(['Star']);
      fs.writeFileSync(keymapPath, JSON.stringify({ 'core:archive-item': [] }));
      reloadKeymaps();
      expect(resetsFor()).toEqual(['Archive']);
    });

    it("resets only the page's commands from Custom shortcuts, keeping keys added by hand for others", function () {
      const keymap = { 'core:star-item': ['s'], 'calendar:go-to-today': ['t'] };
      fs.writeFileSync(keymapPath, JSON.stringify(keymap));
      reloadKeymaps();
      let answer = 'Cancel';
      spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake(
        (win, { buttons }) => buttons.indexOf(answer)
      );
      const resetButton = () =>
        [...host.querySelectorAll('button')].find((b) => b.textContent === 'Reset...');
      ReactTestUtils.Simulate.click(resetButton());
      expect(saved()).toEqual(keymap);
      answer = 'Reset';
      ReactTestUtils.Simulate.click(resetButton());
      expect(saved()).toEqual({ 'calendar:go-to-today': ['t'] });
    });

    it("warns while keymap.json can't be read, but not once it's blank", function () {
      const cantRead = () =>
        [...host.querySelectorAll('.settings-notice-warning')].some((notice) =>
          notice.textContent.includes("Mailspring can't read your shortcuts file")
        );
      expect(cantRead()).toBe(false);
      fs.writeFileSync(keymapPath, '{ not json');
      reloadKeymaps();
      expect(cantRead()).toBe(true);
      fs.writeFileSync(keymapPath, ' \n');
      reloadKeymaps();
      expect(cantRead()).toBe(false);
    });

    it("resets a keymap.json it can't read from the warning, only once you confirm", function () {
      const unreadable = '{ not json';
      fs.writeFileSync(keymapPath, unreadable);
      reloadKeymaps();
      let answer = 'Cancel';
      spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake(
        (win, { buttons }) => buttons.indexOf(answer)
      );
      ReactTestUtils.Simulate.click(host.querySelector('.reset-unreadable-keymap'));
      expect(fs.readFileSync(keymapPath).toString()).toBe(unreadable);
      answer = 'Reset';
      ReactTestUtils.Simulate.click(host.querySelector('.reset-unreadable-keymap'));
      expect(JSON.parse(fs.readFileSync(keymapPath).toString())).toEqual({});
    });
  });
});
