import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import { Actions, ModalStore } from 'mailspring-exports';
import { activate, deactivate } from '../lib/main';
import { WHATS_NEW_RELEASE, WHATS_NEW_SEEN_KEY } from '../lib/release';
import { WhatsNewModal } from '../lib/whats-new-modal';

describe('WhatsNew', function () {
  let config: Record<string, unknown>;
  let openModal: jasmine.Spy;

  beforeEach(function () {
    config = {};
    spyOn(AppEnv.config, 'get').andCallFake((key) => config[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key, value) => (config[key] = value));
    spyOn(AppEnv, 'isMainWindow').andReturn(true);
    openModal = spyOn(ModalStore, 'openModal');
  });

  afterEach(function () {
    deactivate();
  });

  describe('activate', function () {
    it('shows the announcement once to someone who has not seen this release', function () {
      activate();
      expect(openModal).toHaveBeenCalled();
      expect(config[WHATS_NEW_SEEN_KEY]).toBe(WHATS_NEW_RELEASE);

      deactivate();
      openModal.reset();
      activate();
      expect(openModal).not.toHaveBeenCalled();
    });

    it('does not show when onboarding recorded the release for a new install', function () {
      config[WHATS_NEW_SEEN_KEY] = WHATS_NEW_RELEASE;
      activate();
      expect(openModal).not.toHaveBeenCalled();
    });

    it('does nothing outside the main window', function () {
      (AppEnv.isMainWindow as jasmine.Spy).andReturn(false);
      activate();
      expect(openModal).not.toHaveBeenCalled();
    });
  });

  describe('modal', function () {
    let container: HTMLDivElement;
    const title = () => container.querySelector('#whats-new-title').textContent;
    const button = (label: string) =>
      Array.from(container.querySelectorAll('button')).find((b) => b.textContent === label);

    beforeEach(function () {
      container = document.createElement('div');
      document.body.appendChild(container);
      ReactDOM.render(<WhatsNewModal />, container);
    });

    afterEach(function () {
      ReactDOM.unmountComponentAtNode(container);
      container.remove();
    });

    it('pages from the welcome through calendar to Views', function () {
      expect(title()).toBe('Welcome to Mailspring 2');
      Simulate.click(button("Explore what's new"));
      expect(title()).toBe('First-class calendar and contacts support');
      Simulate.click(button('Next'));
      expect(title()).toBe('Views reshape Mailspring around your work');
      expect(button('Try Views')).toBeDefined();
    });

    it('pages through the features with the arrow keys but not past either end', function () {
      const root = container.querySelector('.whats-new');
      Simulate.keyDown(root, { key: 'ArrowRight' });
      expect(title()).toBe('Welcome to Mailspring 2');

      Simulate.click(button("Explore what's new"));
      Simulate.keyDown(root, { key: 'ArrowLeft' });
      expect(title()).toBe('First-class calendar and contacts support');
      Simulate.keyDown(root, { key: 'ArrowRight' });
      Simulate.keyDown(root, { key: 'ArrowRight' });
      expect(title()).toBe('Views reshape Mailspring around your work');
    });

    it('keeps the arrow keys from the shortcuts of the screen behind it, on every page', function () {
      const onDocumentKeyDown = jasmine.createSpy('onDocumentKeyDown');
      document.addEventListener('keydown', onDocumentKeyDown);
      const press = (key: string) =>
        container
          .querySelector('.whats-new')
          .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

      press('ArrowRight');
      Simulate.click(button("Explore what's new"));
      press('ArrowLeft');
      press('ArrowRight');
      press('ArrowRight');
      document.removeEventListener('keydown', onDocumentKeyDown);

      expect(title()).toBe('Views reshape Mailspring around your work');
      expect(onDocumentKeyDown).not.toHaveBeenCalled();
    });

    it('closes from the welcome with Not now', function () {
      spyOn(Actions, 'closeModal');
      Simulate.click(button('Not now'));
      expect(Actions.closeModal).toHaveBeenCalled();
    });
  });
});
