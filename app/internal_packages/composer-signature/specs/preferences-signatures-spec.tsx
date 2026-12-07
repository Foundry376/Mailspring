import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import {
  AccountStore,
  Actions,
  FocusedPerspectiveStore,
  ISignatureSet,
  SignatureStore,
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
  const deleteButton = () => host.querySelector('.settings-page-button');
  const saved = () => (Actions.upsertSignature as any).calls.map(({ args }) => args[0]);
  let menu: Array<{ label: string; click: () => void }>;
  const pickAddress = (email: string) => {
    Simulate.click(
      [...host.querySelectorAll('.settings-add-row')].find((el) => el.textContent === 'Add Address')
    );
    menu.find((item) => item.label === email).click();
  };
  const button = (text: string) =>
    [...host.querySelectorAll('button')].find((el) => el.textContent.startsWith(text));

  beforeEach(function () {
    // The page scrolls its Preferences scroll region when a signature opens or closes.
    const scrollRegion = document.createElement('div');
    scrollRegion.className = 'scroll-region-content';
    host = document.createElement('div');
    scrollRegion.appendChild(host);

    signatures = { work: signature('work', 'Work'), home: signature('home', 'Home') };
    spyOn(SignatureStore, 'getSignatures').andCallFake(() => signatures);
    // team@ still points at a signature that's been deleted.
    spyOn(SignatureStore, 'getDefaults').andReturn({
      'ada@example.com': 'work',
      'hello@example.com': 'work',
      'team@example.com': 'gone',
    });
    spyOn(AccountStore, 'aliases').andReturn([
      { email: 'ada@example.com' },
      { email: 'hello@example.com' },
      { email: 'team@example.com' },
    ]);
    spyOn(AccountStore, 'accountForId').andReturn({ name: 'Ada', emailAddress: 'ada@example.com' });
    spyOn(FocusedPerspectiveStore, 'current').andReturn({ accountIds: ['a'] });
    spyOn(Actions, 'upsertSignature').andCallFake((sig, id) => {
      signatures = { ...signatures, [id]: sig };
      SignatureStore.trigger();
    });
    spyOn(Actions, 'removeSignature');
    spyOn(Actions, 'setDefaultSignature');
    spyOn(require('@electron/remote').Menu, 'buildFromTemplate').andCallFake((template) => {
      menu = template;
      return { popup: () => {} };
    });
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

    it('saves it as Untitled at the first change, and later changes to it', function () {
      change('Phone', '555 0100');
      change('Fax', '555 0199');

      const [first, second] = saved();
      expect(first.title).toBe('Untitled');
      expect(first.data.email).toBe('ada@example.com');
      expect(first.body).toContain('555 0100');
      expect(second.id).toBe(first.id);
      expect(second.data.phone).toBe('555 0100');
      expect(second.body).toContain('555 0199');
    });

    it('numbers Untitled when another signature has it', function () {
      change('Phone', '555 0100');
      Simulate.click(host.querySelector('.settings-back-link'));
      Simulate.click(host.querySelector('.settings-add-row'));
      change('Phone', '555 0199');
      expect(saved().map((s) => s.title)).toEqual(['Untitled', 'Untitled 1']);
    });

    it('saves the Theme Color you choose into its HTML', function () {
      const custom = input('Custom');
      custom.value = '#7f4fd4';
      Simulate.change(custom);
      Simulate.blur(custom);
      expect(saved()[0].data.tintColor).toBe('#7f4fd4');
      expect(saved()[0].body).toContain('#7f4fd4');
    });

    it('saves the blue the custom color starts on as soon as it is chosen', function () {
      Simulate.click(input('Custom'));
      expect(saved()[0].data.tintColor).toBe('#419bf9');
    });

    it('saves nothing when the style it already has is chosen', function () {
      Simulate.click(input('Style 1'));
      expect(Actions.upsertSignature).not.toHaveBeenCalled();
    });

    it('saves it under the name you give it first', function () {
      change('Signature Name', 'Personal');
      expect(saved().map((s) => s.title)).toEqual(['Personal']);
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

  it('keeps a Theme Color already set when the custom color is opened', function () {
    signatures.home.data = { ...signatures.home.data, tintColor: '#7f4fd4' } as any;
    open('Home');
    Simulate.click(input('Custom'));
    expect(Actions.upsertSignature).not.toHaveBeenCalled();
  });

  describe('choosing its addresses', function () {
    it('takes an address off the signature, leaving it with none', function () {
      open('Work');
      Simulate.click(host.querySelector('[aria-label="Remove hello@example.com"]'));
      expect(Actions.setDefaultSignature).toHaveBeenCalledWith('hello@example.com', null);
    });

    it('adds an address no signature uses straight away', function () {
      open('Home');
      pickAddress('team@example.com');
      expect(Actions.setDefaultSignature).toHaveBeenCalledWith('team@example.com', 'home');
    });

    it('asks before taking an address from another signature', function () {
      open('Home');
      pickAddress('ada@example.com');
      expect(Actions.setDefaultSignature).not.toHaveBeenCalled();
      expect(host.querySelector('.signature-callout').textContent).toContain('Work');

      Simulate.click(button('Cancel'));
      expect(host.querySelector('.signature-callout')).toBe(null);
      expect(Actions.setDefaultSignature).not.toHaveBeenCalled();

      pickAddress('ada@example.com');
      Simulate.click(button('Use Instead'));
      expect(Actions.setDefaultSignature).toHaveBeenCalledWith('ada@example.com', 'home');
    });

    it('saves a new signature before giving it an address', function () {
      Simulate.click(host.querySelector('.settings-add-row'));
      pickAddress('team@example.com');
      const [created] = saved();
      expect(created.title).toBe('Untitled');
      expect(Actions.setDefaultSignature).toHaveBeenCalledWith('team@example.com', created.id);
    });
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
