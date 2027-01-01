import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AccountStore } from 'mailspring-exports';
import { ConfigPropContainer } from 'mailspring-component-kit';

import PreferencesAppearance, { AppearanceScaleSlider } from '../lib/tabs/preferences-appearance';

describe('PreferencesAppearance', function () {
  let answer: string;
  let page: PreferencesAppearance;

  const restored = () => (AppEnv.config.unset as any).calls.map(({ args }) => args[0]);

  beforeEach(function () {
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake(
      (_win, { buttons }) => buttons.indexOf(answer)
    );
    spyOn(AppEnv.config, 'unset');
    spyOn(AppEnv.commands, 'dispatch');
    page = new PreferencesAppearance({ config: AppEnv.config, configSchema: {} } as any);
  });

  describe('Restore Defaults', function () {
    it('restores layout, theme, interface scale and tray, and leaves the rest', function () {
      spyOn(AccountStore, 'accounts').andReturn([{ provider: 'imap' }]);
      answer = 'Restore';
      page._onRestoreDefaults();

      expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('navigation:split-mode-off');
      expect(restored().sort()).toEqual([
        'core.appearance.darkThemeName',
        'core.appearance.lightThemeName',
        'core.theme',
        'core.workspace.interfaceZoom',
        'core.workspace.trayIconStyle',
        'core.workspace.traySystemTheme',
      ]);
    });

    it('gives a first Gmail account the single list setup gives it', function () {
      spyOn(AccountStore, 'accounts').andReturn([{ provider: 'gmail' }, { provider: 'imap' }]);
      answer = 'Restore';
      page._onRestoreDefaults();
      expect(AppEnv.commands.dispatch).toHaveBeenCalledWith('navigation:list-mode-off');
    });

    it('changes nothing if you cancel', function () {
      answer = 'Cancel';
      page._onRestoreDefaults();
      expect(AppEnv.config.unset).not.toHaveBeenCalled();
      expect(AppEnv.commands.dispatch).not.toHaveBeenCalled();
    });
  });
});

describe('PreferencesAppearance thread sidebar switch', function () {
  afterEach(cleanup);

  it('turns the sidebar beside open conversations off', function () {
    const Page = PreferencesAppearance as any;
    const { getByLabelText } = render(
      <ConfigPropContainer>
        <Page />
      </ConfigPropContainer>
    );
    fireEvent.click(getByLabelText('Show the sidebar beside open conversations'));
    expect(AppEnv.config.get('core.workspace.showMessageListSidebar')).toBe(false);
  });
});

describe('AppearanceScaleSlider', function () {
  let zoom: string;
  let saved: string[];
  const config = () =>
    ({ get: () => zoom, set: (_keyPath: string, value: string) => saved.push(value) }) as any;

  beforeEach(function () {
    zoom = '1.2';
    saved = [];
  });

  afterEach(cleanup);

  // Chromium sends no change event when the knob is let go where it started.
  it('applies when let go where it started, then follows the scale again', function () {
    const view = render(<AppearanceScaleSlider id="scale" config={config()} />);
    const slider = view.container.querySelector('input');
    fireEvent.input(slider, { target: { value: '1.25' } });
    fireEvent.input(slider, { target: { value: '1.2' } });
    fireEvent.pointerUp(slider);
    expect(saved).toEqual(['1.2']);

    zoom = '1';
    view.rerender(<AppearanceScaleSlider id="scale" config={config()} />);
    expect(slider.value).toBe('1');
    view.unmount();
    expect(saved).toEqual(['1.2']);
  });
});
