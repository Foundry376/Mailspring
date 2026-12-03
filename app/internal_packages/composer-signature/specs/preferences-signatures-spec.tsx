import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import {
  AccountStore,
  Actions,
  FocusedPerspectiveStore,
  ISignatureSet,
  SignatureStore,
  WorkspaceStore,
} from 'mailspring-exports';

import PreferencesSignatures from '../lib/preferences-signatures';
import Templates from '../lib/templates';

const signature = (id: string, title: string) => ({
  id,
  title,
  body: `<div>${title}</div>`,
  data: { title: '', templateName: Templates[0].name, name: 'Ada' },
});

describe('PreferencesSignatures', function () {
  let host: HTMLDivElement;
  let signatures: ISignatureSet;
  let asked: boolean;
  let answer: string;

  const open = (title: string) =>
    Simulate.click(
      [...host.querySelectorAll('.settings-link-row')].find((el) => el.textContent === title)
    );
  const input = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  const change = (label: string, value: string) => {
    const field = input(label);
    Simulate.focus(field);
    field.value = value;
    Simulate.change(field);
    Simulate.blur(field);
  };
  const deleteButton = () => host.querySelector('.signature-delete');
  const saved = () => (Actions.upsertSignature as any).calls.map(({ args }) => args[0]);

  beforeEach(function () {
    // The page scrolls its Preferences scroll region when a signature opens or closes.
    const scrollRegion = document.createElement('div');
    scrollRegion.className = 'scroll-region-content';
    host = document.createElement('div');
    scrollRegion.appendChild(host);

    signatures = { work: signature('work', 'Work'), home: signature('home', 'Home') };
    spyOn(SignatureStore, 'getSignatures').andCallFake(() => signatures);
    spyOn(SignatureStore, 'getDefaults').andReturn({ 'ada@example.com': 'work' });
    spyOn(AccountStore, 'emailAddresses').andReturn(['ada@example.com', 'hello@example.com']);
    spyOn(AccountStore, 'accountForId').andReturn({ name: 'Ada', emailAddress: 'ada@example.com' });
    spyOn(FocusedPerspectiveStore, 'current').andReturn({ accountIds: ['a'] });
    spyOn(Actions, 'upsertSignature').andCallFake((sig, id) => {
      signatures = { ...signatures, [id]: sig };
      SignatureStore.trigger();
    });
    spyOn(Actions, 'removeSignature');
    // The Picture row looks up Gravatar and the company logo; never let it reach them.
    spyOn(window, 'Image').andReturn({});
    asked = false;
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake((...args) => {
      asked = true;
      return args[args.length - 1].buttons.indexOf(answer);
    });
    ReactDOM.render(<PreferencesSignatures />, host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  describe('adding a signature', function () {
    beforeEach(function () {
      Simulate.click(host.querySelector('.settings-add-row'));
    });

    it('adds nothing when you go back without a change', function () {
      Simulate.click(host.querySelector('.settings-back-link'));
      expect(Actions.upsertSignature).not.toHaveBeenCalled();
      expect(host.querySelectorAll('.settings-link-row').length).toBe(2);
    });

    it('saves it once named, with what you changed before, and later changes to it', function () {
      change('Phone', '555 0100');
      expect(Actions.upsertSignature).not.toHaveBeenCalled();

      change('Signature Name', 'Personal');
      change('Fax', '555 0199');

      const [first, second] = saved();
      expect(first.title).toBe('Personal');
      expect(first.data.email).toBe('ada@example.com');
      expect(first.body).toContain('555 0100');
      expect(second.id).toBe(first.id);
      expect(second.data.phone).toBe('555 0100');
      expect(second.body).toContain('555 0199');
    });

    it('asks before going back from an unnamed signature you changed', function () {
      change('Phone', '555 0100');
      answer = 'Cancel';
      Simulate.click(host.querySelector('.settings-back-link'));
      expect(host.querySelector('.settings-back-link')).not.toBe(null);

      answer = 'Discard';
      Simulate.click(host.querySelector('.settings-back-link'));
      expect(host.querySelector('.settings-add-row')).not.toBe(null);
      expect(Actions.upsertSignature).not.toHaveBeenCalled();
    });

    it('asks before another page or section replaces it', function () {
      expect(WorkspaceStore.mayLeaveSection()).toBe(true);
      change('Phone', '555 0100');
      answer = 'Cancel';
      expect(WorkspaceStore.mayLeaveSection()).toBe(false);
      answer = 'Discard';
      expect(WorkspaceStore.mayLeaveSection()).toBe(true);
    });
  });

  it('keeps the name when it is cleared', function () {
    open('Work');
    change('Signature Name', '');
    expect(Actions.upsertSignature).not.toHaveBeenCalled();
    expect(input('Signature Name').value).toBe('Work');
  });

  it('saves the style you choose with its HTML, and Raw HTML as no template', function () {
    open('Home');
    Simulate.click(input('Style 2'));
    expect(saved()[0].data.templateName).toBe(Templates[1].name);
    expect(saved()[0].body).toContain('Ada');

    Simulate.click(input('Raw HTML'));
    expect(saved()[1].data.templateName).toBe('');
    expect(saved()[1].body).toBe(saved()[0].body);
  });

  describe('deleting a signature', function () {
    it('asks first when an address uses it, and keeps it if you cancel', function () {
      open('Work');
      answer = 'Cancel';
      Simulate.click(deleteButton());
      expect(asked).toBe(true);
      expect(Actions.removeSignature).not.toHaveBeenCalled();
      expect(deleteButton()).not.toBe(null);
    });

    it('deletes it once you confirm, and goes back to the list', function () {
      open('Work');
      answer = 'Delete';
      Simulate.click(deleteButton());
      expect(Actions.removeSignature).toHaveBeenCalledWith(signatures.work);
      expect(deleteButton()).toBe(null);
    });

    it('deletes one no address uses without asking', function () {
      open('Home');
      Simulate.click(deleteButton());
      expect(asked).toBe(false);
      expect(Actions.removeSignature).toHaveBeenCalledWith(signatures.home);
    });
  });
});
