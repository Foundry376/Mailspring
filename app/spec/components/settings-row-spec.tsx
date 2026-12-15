import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';

import { SettingsRow } from '../../src/components/settings-group';
import { TextField } from '../../src/components/text-field';

describe('SettingsRow', function settingsRow() {
  afterEach(cleanup);

  const field = <TextField value="Work" placeholder="" onSave={() => {}} />;

  // True if the press focused the row's field.
  const press = (selector: string, children: React.ReactNode, init?: MouseEventInit) => {
    const { container } = render(
      <SettingsRow label="Name" hint="Shown to others">
        {children}
      </SettingsRow>
    );
    const input = container.querySelector<HTMLInputElement>('input');
    // Chromium sends no focus events while the spec window is in the background.
    const focus = input && spyOn(input, 'focus');
    fireEvent.mouseDown(container.querySelector(selector), init);
    return { input, focused: !!focus && focus.calls.length > 0 };
  };

  it('edits its text field, from the end, when the label is pressed', () => {
    const { input, focused } = press('.settings-row-label', field);
    expect(focused).toBe(true);
    expect(input.selectionStart).toBe('Work'.length);
  });

  it('edits its text field when the space around it or the hint is pressed', () => {
    expect(press('.settings-row', field).focused).toBe(true);
    cleanup();
    expect(press('.settings-row-hint', field).focused).toBe(true);
  });

  it('selects the whole text when double-clicked', () => {
    const { input } = press('.settings-row-label', field, { detail: 2 });
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe('Work'.length);
  });

  it('leaves presses on the field itself to the browser, which places the caret', () => {
    expect(press('input', field).focused).toBe(false);
  });

  it("leaves presses on the row's other controls alone", () => {
    const withButton = (
      <>
        {field}
        <button>
          <svg />
        </button>
      </>
    );
    expect(press('svg', withButton).focused).toBe(false);
  });

  it('ignores other mouse buttons', () => {
    expect(press('.settings-row-label', field, { button: 2 }).focused).toBe(false);
  });

  it('does nothing in a row without a text field', () => {
    expect(press('.settings-row-label', <input type="checkbox" />).focused).toBe(false);
  });
});
