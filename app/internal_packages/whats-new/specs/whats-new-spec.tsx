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
    openModal = spyOn(Actions, 'openModal');
  });

  afterEach(function () {
    deactivate();
  });

  describe('activate', function () {
    it('shows the announcement once to someone who has not seen this release', function () {
      activate();
      advanceClock(2000);
      expect(Actions.openModal).toHaveBeenCalled();
      expect(config[WHATS_NEW_SEEN_KEY]).toBe(WHATS_NEW_RELEASE);

      deactivate();
      openModal.reset();
      activate();
      advanceClock(2000);
      expect(Actions.openModal).not.toHaveBeenCalled();
    });

    it('does not show when onboarding recorded the release for a new install', function () {
      config[WHATS_NEW_SEEN_KEY] = WHATS_NEW_RELEASE;
      activate();
      advanceClock(2000);
      expect(Actions.openModal).not.toHaveBeenCalled();
    });

    it('waits for another modal to close instead of replacing it', function () {
      const open = spyOn(ModalStore, 'isModalOpen').andReturn(true);
      activate();
      advanceClock(2000);
      expect(Actions.openModal).not.toHaveBeenCalled();
      open.andReturn(false);
      advanceClock(10000);
      expect(Actions.openModal).toHaveBeenCalled();
    });

    it('does nothing outside the main window', function () {
      (AppEnv.isMainWindow as jasmine.Spy).andReturn(false);
      activate();
      advanceClock(2000);
      expect(Actions.openModal).not.toHaveBeenCalled();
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
      expect(title()).toBe('Your calendar and contacts, built in');
      Simulate.click(button('Next'));
      expect(title()).toBe('Views: the perfect view for your work');
      expect(button('Try Views')).toBeDefined();
    });

    it('pages through the features with the arrow keys but not past either end', function () {
      const root = container.querySelector('.whats-new');
      Simulate.keyDown(root, { key: 'ArrowRight' });
      expect(title()).toBe('Welcome to Mailspring 2');

      Simulate.click(button("Explore what's new"));
      Simulate.keyDown(root, { key: 'ArrowLeft' });
      expect(title()).toBe('Your calendar and contacts, built in');
      Simulate.keyDown(root, { key: 'ArrowRight' });
      Simulate.keyDown(root, { key: 'ArrowRight' });
      expect(title()).toBe('Views: the perfect view for your work');
    });

    it('closes from the welcome with Not now', function () {
      spyOn(Actions, 'closeModal');
      Simulate.click(button('Not now'));
      expect(Actions.closeModal).toHaveBeenCalled();
    });
  });
});
