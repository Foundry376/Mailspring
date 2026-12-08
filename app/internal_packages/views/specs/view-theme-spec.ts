import { LIGHT_THEME_TOKENS, currentThemeTokens } from '../lib/theme-tokens';

describe('Views theme tokens', function () {
  it("reads the host's buttons, inputs and cards for the runtime's control classes", function () {
    const { controls } = currentThemeTokens();
    for (const control of ['button', 'button-primary', 'input', 'card']) {
      expect(controls[`${control}-background-color`]).toBeDefined();
      expect(controls[`${control}-border-radius`]).toBeDefined();
    }
    expect(controls['button-height']).toBeDefined();
    expect(controls['card-padding-top']).toBeDefined();
  });

  it('pins the same control tokens for posters as the probe produces', function () {
    const probed = Object.keys(currentThemeTokens().controls);
    expect(Object.keys(LIGHT_THEME_TOKENS.controls).sort()).toEqual(probed.sort());
  });
});
