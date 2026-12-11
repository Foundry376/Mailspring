import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import PreferencesKeymaps from '../internal_packages/preferences/lib/tabs/preferences-keymaps';
import {
  matchesQuery,
  matchesKeys,
} from '../internal_packages/preferences/lib/tabs/keymaps/shortcut-search';

describe('matchesQuery', function () {
  it('matches everything when nothing is typed', function () {
    expect(matchesQuery('Star', ['s'], '  ', 'linux')).toBe(true);
  });

  it("matches a command's name, ignoring case", function () {
    expect(matchesQuery('Mark as Read', ['shift+i'], 'mark AS', 'linux')).toBe(true);
    expect(matchesQuery('Star', ['s'], 'reply', 'linux')).toBe(false);
  });

  it('matches a key as it is written, with mod read for the platform', function () {
    expect(matchesQuery('Reply', ['mod+r'], 'Ctrl+R', 'linux')).toBe(true);
    expect(matchesQuery('Reply', ['mod+r'], 'cmd+r', 'darwin')).toBe(true);
    expect(matchesQuery('Reply', ['mod+r'], 'control+r', 'linux')).toBe(true);
    expect(matchesQuery('Bold', ['alt+b'], 'option+b', 'darwin')).toBe(true);
    expect(matchesQuery('Reply', ['mod+r'], 'ctrl+r', 'darwin')).toBe(false);
  });

  it('matches a key typed with its modifiers in another order', function () {
    expect(matchesQuery('Indent', ['shift+command+]'], 'cmd+shift+]', 'darwin')).toBe(true);
    expect(matchesQuery('Reply All', ['mod+shift+r'], 'shift+ctrl+r', 'linux')).toBe(true);
  });
});

describe('matchesKeys', function () {
  it('finds shortcuts that include the pressed key with at least its modifiers', function () {
    expect(matchesKeys(['shift+s'], 's', 'linux')).toBe(true);
    expect(matchesKeys(['s'], 'shift+s', 'linux')).toBe(false);
    expect(matchesKeys(['ctrl+k'], 'mod+k', 'linux')).toBe(true);
    expect(matchesKeys(['g i'], 'i', 'linux')).toBe(true);
  });

  it('matches keys pressed one after another in order, each against a key of its own', function () {
    expect(matchesKeys(['g x i'], 'g i', 'linux')).toBe(true);
    expect(matchesKeys(['i g'], 'g i', 'linux')).toBe(false);
    expect(matchesKeys(['g i'], 'g g', 'linux')).toBe(false);
    expect(matchesKeys(['ctrl+g i'], 'i', 'linux', ['ctrl'])).toBe(false);
  });

  it('reads a held Cmd as the command key on macOS', function () {
    expect(matchesKeys(['mod+r'], null, 'darwin', ['meta'])).toBe(true);
  });
});

describe('Searching the Shortcuts page', function () {
  let host: HTMLDivElement;
  let dir: string;
  const keys = {
    'core:archive-item': ['e'],
    'core:star-item': ['s'],
    'core:reply': ['r', 'mod+r'],
    'core:reply-all': ['a', 'mod+shift+r'],
    'navigation:go-to-inbox': ['g i'],
    'navigation:go-to-sent': ['g t'],
  };

  beforeEach(function () {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keymap-search-'));
    fs.writeFileSync(path.join(dir, 'keymap.json'), '{}');
    spyOn(AppEnv.keymaps, 'getUserKeymapPath').andReturn(path.join(dir, 'keymap.json'));
    spyOn(AppEnv.keymaps, 'getBindingsForCommand').andCallFake((c) => keys[c] || []);
    spyOn(AppEnv.keymaps, 'getBindingsForAllCommands').andReturn(keys);
    spyOn(AppEnv.keymaps, 'getDefaultBindingsForCommand').andCallFake((c) => keys[c] || []);
    spyOn(AppEnv.keymaps, 'suspendAllKeymaps');
    spyOn(AppEnv.keymaps, 'resumeAllKeymaps');
    host = document.createElement('div');
    document.body.appendChild(host);
    ReactDOM.render(
      <PreferencesKeymaps
        config={{
          get: (key: string) => (key === 'core.keymapTemplate' ? 'Gmail' : true),
          set: () => {},
        }}
      />,
      host
    );
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const rows = () =>
    [...host.querySelectorAll('.shortcut')].map(
      (r) => r.querySelector('.shortcut-name').textContent
    );
  const sectionTitles = () =>
    [...host.querySelectorAll('.shortcut-sections .settings-group-heading')].map(
      (t) => t.textContent
    );
  const type = (text: string) => {
    const input = host.querySelector('.shortcut-search-input') as HTMLInputElement;
    ReactTestUtils.Simulate.change(input, { target: { value: text } } as any);
  };
  const findByKey = (
    key: string,
    code: number,
    mods: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean } = {}
  ) => {
    ReactTestUtils.Simulate.click(host.querySelector('.find-by-key'));
    ReactTestUtils.Simulate.keyDown(host.querySelector('.shortcut-recorder'), {
      key,
      keyCode: code,
      which: code,
      ...mods,
    });
  };

  it('narrows the list to commands whose name matches, and hides empty sections', function () {
    type('snooze');
    expect(rows()).toEqual(['Snooze']);
    expect(sectionTitles()).toEqual(['Actions']);
  });

  it('narrows the list to commands with a key that matches', function () {
    type(process.platform === 'darwin' ? 'cmd+shift+r' : 'ctrl+shift+r');
    expect(rows()).toEqual(['Reply all']);
  });

  it('hides the Clear links while searching, so they never clear rows out of sight', function () {
    expect(host.querySelectorAll('.clear-section').length).toBeGreaterThan(0);
    type('star');
    expect(host.querySelectorAll('.clear-section').length).toBe(0);
  });

  it('hides the Clear links while listing what a key runs', function () {
    findByKey('s', 83);
    expect(host.querySelectorAll('.clear-section').length).toBe(0);
  });

  it('starts Find by Key from a clean list, dropping typed text', function () {
    type('snooze');
    findByKey('s', 83);
    ReactTestUtils.Simulate.click(host.querySelector('.clear-key-query'));
    expect(rows()).toContain('Star');
    expect((host.querySelector('.shortcut-search-input') as HTMLInputElement).value).toBe('');
  });

  it('finds the commands a pressed key runs, with keymaps suspended while it listens', function () {
    findByKey('s', 83);
    expect(AppEnv.keymaps.suspendAllKeymaps).toHaveBeenCalled();
    expect(AppEnv.keymaps.resumeAllKeymaps).toHaveBeenCalled();
    expect(rows()).toEqual(['Star']);
  });

  it('finds a shortcut with two modifiers, whatever order the keymap writes them in', function () {
    const commandKey = process.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true };
    findByKey('r', 82, { ...commandKey, shiftKey: true });
    expect(rows()).toEqual(['Reply all']);
  });

  it('finds every shortcut with a modifier tapped on its own, until cleared', function () {
    const isMac = process.platform === 'darwin';
    const commandKey = isMac
      ? { key: 'Meta', keyCode: 91, which: 91 }
      : { key: 'Control', keyCode: 17, which: 17 };
    ReactTestUtils.Simulate.click(host.querySelector('.find-by-key'));
    const recorder = host.querySelector('.shortcut-recorder');
    ReactTestUtils.Simulate.keyDown(recorder, {
      ...commandKey,
      [isMac ? 'metaKey' : 'ctrlKey']: true,
    });
    ReactTestUtils.Simulate.keyUp(recorder, commandKey);
    expect(rows()).toEqual(['Reply', 'Reply all']);
    expect(host.querySelector('.shortcut-recorder')).toBe(null);
    ReactTestUtils.Simulate.click(host.querySelector('.clear-key-query'));
    expect(rows().length).toBeGreaterThan(4);
  });

  it('narrows to a two-key shortcut as its keys are pressed, then stops listening', function () {
    ReactTestUtils.Simulate.click(host.querySelector('.find-by-key'));
    const recorder = host.querySelector('.shortcut-recorder');
    ReactTestUtils.Simulate.keyDown(recorder, { key: 'g', keyCode: 71, which: 71 });
    ReactTestUtils.Simulate.keyDown(recorder, { key: 'i', keyCode: 73, which: 73 });
    expect(rows()).toEqual(['Go to Inbox']);
    expect(host.querySelector('.shortcut-recorder')).toBe(null);
  });

  it('keeps the keys found so far when focus moves away, so a narrowed row stays to be clicked', function () {
    ReactTestUtils.Simulate.click(host.querySelector('.find-by-key'));
    const recorder = host.querySelector('.shortcut-recorder');
    ReactTestUtils.Simulate.keyDown(recorder, { key: 'g', keyCode: 71, which: 71 });
    expect(rows()).toEqual(['Go to Inbox', 'Go to Sent Mail']);
    expect(host.querySelector('.shortcut-recorder')).toBe(recorder);
    ReactTestUtils.Simulate.blur(recorder);
    expect(host.querySelector('.shortcut-recorder')).toBe(null);
    expect(rows()).toEqual(['Go to Inbox', 'Go to Sent Mail']);
  });

  it('says so when nothing runs on the pressed key, and lists everything again once cleared', function () {
    findByKey('q', 81);
    expect(host.querySelector('.shortcut-no-matches').textContent).toBe('No search results');
    ReactTestUtils.Simulate.click(host.querySelector('.clear-key-query'));
    expect(rows().length).toBeGreaterThan(4);
    expect(host.querySelector('.shortcut-search-input')).not.toBe(null);
  });

  it('goes back to the search box when Find by Key is cancelled', function () {
    ReactTestUtils.Simulate.click(host.querySelector('.find-by-key'));
    ReactTestUtils.Simulate.keyDown(host.querySelector('.shortcut-recorder'), {
      key: 'Escape',
      keyCode: 27,
      which: 27,
    });
    expect(host.querySelector('.shortcut-recorder')).toBe(null);
    expect(host.querySelector('.shortcut-search-input')).not.toBe(null);
  });
});
