import fs from 'fs';
import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import { Actions, WorkspaceStore } from 'mailspring-exports';

import PreferencesTemplates from '../lib/preferences-templates';
import TemplateStore, { TemplateItem } from '../lib/template-store';

const template = (name: string): TemplateItem => ({
  id: `${name}.html`,
  name,
  path: `/tmp/templates/${name}.html`,
  subject: '',
});

describe('PreferencesTemplates', function () {
  let host: HTMLDivElement;
  let templates: TemplateItem[];
  let answer: string;
  let written: string[];

  const open = (name: string) => {
    const row = [...host.querySelectorAll('.settings-link-row')].find(
      (el) => el.textContent === name
    );
    Simulate.click(row);
  };

  const type = (label: string, value: string) => {
    const field = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
    Simulate.focus(field);
    field.value = value;
    Simulate.change(field);
    Simulate.blur(field);
  };

  beforeEach(function () {
    // The page scrolls its Preferences scroll region when a template opens or closes.
    const scrollRegion = document.createElement('div');
    scrollRegion.className = 'scroll-region-content';
    host = document.createElement('div');
    scrollRegion.appendChild(host);

    templates = [template('Follow Up'), template('Weekly Update')];
    written = [];
    spyOn(TemplateStore, 'items').andCallFake(() => templates);
    spyOn(TemplateStore, 'saveNewTemplate').andCallFake((name, parsed, callback) =>
      callback(template(name))
    );
    spyOn(Actions, 'deleteTemplate');
    // Other files still go through, such as the compile cache's when a component first loads.
    const isTemplate = (file) => String(file).startsWith('/tmp/templates/');
    const { readFileSync, writeFileSync } = fs;
    spyOn(fs, 'readFileSync').andCallFake((file, ...args) =>
      isTemplate(file) ? '<div>Hi</div>' : readFileSync(file, ...args)
    );
    spyOn(fs, 'writeFileSync').andCallFake((file, data, options) =>
      isTemplate(file) ? written.push(file) : writeFileSync(file, data, options)
    );
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake((...args) =>
      args[args.length - 1].buttons.indexOf(answer)
    );
    ReactDOM.render(<PreferencesTemplates />, host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  it('deletes the open template once you confirm', function () {
    open('Weekly Update');
    answer = 'Delete';
    Simulate.click(host.querySelector('.template-delete'));
    expect(Actions.deleteTemplate).toHaveBeenCalledWith('Weekly Update');
    expect(host.querySelector('.template-delete')).toBe(null);
  });

  it('keeps the template when you cancel deleting it', function () {
    open('Weekly Update');
    answer = 'Cancel';
    Simulate.click(host.querySelector('.template-delete'));
    expect(Actions.deleteTemplate).not.toHaveBeenCalled();
    expect(host.querySelector('.template-delete')).not.toBe(null);
  });

  // The store renames the item in place once the file has moved.
  it('saves a renamed template to its new file', function () {
    open('Follow Up');
    Object.assign(templates[0], template('Check In'));
    TemplateStore.trigger(TemplateStore);

    type('Subject', 'Checking in');

    expect(written).toEqual(['/tmp/templates/Check In.html']);
  });

  describe('adding a template', function () {
    beforeEach(function () {
      Simulate.click(host.querySelector('.settings-add-row'));
    });

    it('adds nothing when you go back without a change', function () {
      Simulate.blur(host.querySelector('[contenteditable]'));
      Simulate.click(host.querySelector('.settings-back-link'));
      expect(TemplateStore.saveNewTemplate).not.toHaveBeenCalled();
      expect(written).toEqual([]);
      expect(host.querySelector('.settings-add-row')).not.toBe(null);
    });

    it('creates it once named, with what you changed before, and saves later changes to it', function () {
      type('Subject', 'Hello');
      expect(TemplateStore.saveNewTemplate).not.toHaveBeenCalled();

      type('Name', 'Thanks');
      type('Subject', 'Hello again');

      const { calls } = TemplateStore.saveNewTemplate as any;
      expect(calls.length).toBe(1);
      expect(calls[0].args[0]).toBe('Thanks');
      expect(calls[0].args[1].subject).toBe('Hello');
      expect(written).toEqual(['/tmp/templates/Thanks.html']);
    });

    it('asks before going back from an unnamed template you changed', function () {
      type('Subject', 'Hello');
      answer = 'Cancel';
      Simulate.click(host.querySelector('.settings-back-link'));
      expect(host.querySelector('.settings-back-link')).not.toBe(null);

      answer = 'Discard';
      Simulate.click(host.querySelector('.settings-back-link'));
      expect(host.querySelector('.settings-add-row')).not.toBe(null);
      expect(TemplateStore.saveNewTemplate).not.toHaveBeenCalled();
    });

    it('asks before another page or section replaces it', function () {
      expect(WorkspaceStore.mayLeaveSection()).toBe(true);
      type('Subject', 'Hello');
      answer = 'Cancel';
      expect(WorkspaceStore.mayLeaveSection()).toBe(false);
      answer = 'Discard';
      expect(WorkspaceStore.mayLeaveSection()).toBe(true);
    });
  });
});
