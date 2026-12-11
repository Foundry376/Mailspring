import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';

import Package from '../../../src/package';
import ThemePicker from '../lib/tabs/appearance/theme-picker';

const { resourcePath } = AppEnv.getLoadSettings();
const light = new Package(`${resourcePath}/internal_packages/ui-light`);
const dark = new Package(`${resourcePath}/internal_packages/ui-dark`);
const automatic = new Package(`${resourcePath}/internal_packages/ui-automatic`);

describe('ThemePicker', function () {
  let saved: [string, string][];

  // `setting` is the theme chosen; `showing` is the one on screen, which differs under Automatic.
  const renderWith = (setting: Package, showing: Package = setting) => {
    spyOn(AppEnv.themes, 'getActiveThemeSetting').andReturn(setting);
    spyOn(AppEnv.themes, 'getActiveTheme').andReturn(showing);
    return render(<ThemePicker />);
  };

  const clickTheme = (view: ReturnType<typeof render>, displayName: string) =>
    fireEvent.click(view.getByText(displayName).closest('.theme-option'));

  beforeEach(function () {
    saved = [];
    spyOn(AppEnv.themes, 'getAvailableThemes').andReturn([light, dark, automatic]);
    spyOn(AppEnv.themes, 'getConfiguredLightThemeName').andReturn('ui-light');
    spyOn(AppEnv.themes, 'getConfiguredDarkThemeName').andReturn('ui-dark');
    spyOn(AppEnv.config, 'set').andCallFake((keyPath, value) => saved.push([keyPath, value]));
  });

  afterEach(cleanup);

  it('switches to Automatic when turned on, leaving your light and dark picks', function () {
    const view = renderWith(light);
    fireEvent.click(view.getByRole('switch'));
    expect(saved).toEqual([['core.theme', 'ui-automatic']]);
  });

  it('keeps the theme the system was showing when turned off', function () {
    const view = renderWith(automatic, dark);
    fireEvent.click(view.getByRole('switch'));
    expect(saved).toEqual([['core.theme', 'ui-dark']]);
  });

  it('uses a clicked theme while the switch is off, leaving your light and dark picks', function () {
    const view = renderWith(light);
    clickTheme(view, 'Dark');
    expect(saved).toEqual([['core.theme', 'ui-dark']]);
  });

  it('changes nothing when a theme is clicked while the switch is on', function () {
    const view = renderWith(automatic, light);
    clickTheme(view, 'Dark');
    expect(saved).toEqual([]);
  });

  it("sets your light theme from a theme's sun, leaving the theme in use", function () {
    const view = renderWith(automatic, light);
    fireEvent.click(view.getByLabelText('Use Dark when light'));
    expect(saved).toEqual([['core.appearance.lightThemeName', 'ui-dark']]);
  });

  it("sets your dark theme from a theme's moon, leaving the theme in use", function () {
    const view = renderWith(automatic, light);
    fireEvent.click(view.getByLabelText('Use Light when dark'));
    expect(saved).toEqual([['core.appearance.darkThemeName', 'ui-light']]);
  });
});
