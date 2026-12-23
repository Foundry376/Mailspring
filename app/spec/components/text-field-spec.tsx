import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';

import { TextField } from '../../src/components/text-field';

describe('TextField', function textField() {
  afterEach(cleanup);

  const renderField = (
    props: Partial<React.ComponentProps<typeof TextField>> = {},
    { inFocusableParent = true } = {}
  ) => {
    const onSave = jasmine.createSpy('onSave');
    const field = (value = 'Work') => (
      <div tabIndex={inFocusableParent ? -1 : undefined}>
        <TextField value={value} placeholder="" onSave={onSave} {...props} />
      </div>
    );
    const { container, rerender, unmount } = render(field());
    const changeValue = (value: string) => rerender(field(value));
    const input = container.querySelector('input');
    const parent = input.parentElement;
    // Chromium sends no focus or blur events while the spec window is in the background.
    spyOn(input, 'blur').andCallFake(() => fireEvent.blur(input));
    spyOn(parent, 'focus').andCallFake(() => fireEvent.blur(input));
    const type = (value: string) => {
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value } });
    };
    return { input, parent, onSave, type, changeValue, unmount };
  };

  it('saves on blur', () => {
    const { input, onSave, type } = renderField();
    type('Home');
    fireEvent.blur(input);
    expect(onSave.calls.length).toBe(1);
    expect(onSave).toHaveBeenCalledWith('Home');
  });

  it('saves on Enter', () => {
    const { input, onSave, type } = renderField();
    type('Home');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave.calls.length).toBe(1);
    expect(onSave).toHaveBeenCalledWith('Home');
  });

  it('saves nothing when the text is unchanged', () => {
    const { input, onSave, type } = renderField();
    type('Home');
    type('Work');
    fireEvent.blur(input);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the typed text while it saves, unless onSave returns other text', () => {
    const asTyped = renderField();
    asTyped.type('Home');
    fireEvent.blur(asTyped.input);
    expect(asTyped.input.value).toBe('Home');

    const onSave = jasmine.createSpy('onSave').andReturn('');
    const changed = renderField({ onSave });
    changed.type('Home');
    fireEvent.blur(changed.input);
    expect(changed.input.value).toBe('');

    changed.type('Home');
    fireEvent.blur(changed.input);
    expect(onSave.calls.length).toBe(2);
  });

  it('compares edits with the text just saved, shown until the value changes', () => {
    const { input, onSave, type, changeValue } = renderField();
    ['Home', 'Work'].forEach((text) => {
      type(text);
      fireEvent.blur(input);
    });
    expect((onSave as any).calls.map(({ args }) => args)).toEqual([['Home'], ['Work']]);

    changeValue('School');
    expect(input.value).toBe('School');
  });

  [true, false].forEach((inFocusableParent) => {
    const where = inFocusableParent ? 'inside' : 'outside';

    it(`puts the value back on Esc, then saves later typing, ${where} a focusable parent`, () => {
      const { input, parent, onSave, type } = renderField({}, { inFocusableParent });
      type('Home');
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(input.value).toBe('Work');
      expect(onSave).not.toHaveBeenCalled();
      expect((parent.focus as jasmine.Spy).calls.length).toBe(inFocusableParent ? 1 : 0);
      expect((input.blur as jasmine.Spy).calls.length).toBe(inFocusableParent ? 0 : 1);

      type('School');
      fireEvent.blur(input);
      expect(onSave.calls.length).toBe(1);
      expect(onSave).toHaveBeenCalledWith('School');
    });
  });

  it('calls onBlur after saving, and after Esc without saving', () => {
    const onBlur = jasmine.createSpy('onBlur');
    const { input, onSave, type } = renderField({ onBlur });
    onSave.andCallFake(() => expect(onBlur).not.toHaveBeenCalled());
    type('Home');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSave.calls.length).toBe(1);
    expect(onBlur.calls.length).toBe(1);

    type('School');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSave.calls.length).toBe(1);
    expect(onBlur.calls.length).toBe(2);
  });

  describe('when removed while being edited', () => {
    it('saves the text with saveOnUnmount', () => {
      const { onSave, type, unmount } = renderField({ saveOnUnmount: true });
      type('Home');
      unmount();
      expect(onSave.calls.length).toBe(1);
      expect(onSave).toHaveBeenCalledWith('Home');
    });

    it('saves nothing with saveOnUnmount after a blur or Esc', () => {
      const blurred = renderField({ saveOnUnmount: true });
      blurred.type('Home');
      fireEvent.blur(blurred.input);
      blurred.unmount();
      expect(blurred.onSave.calls.length).toBe(1);

      const reverted = renderField({ saveOnUnmount: true });
      reverted.type('Home');
      fireEvent.keyDown(reverted.input, { key: 'Escape' });
      reverted.unmount();
      expect(reverted.onSave).not.toHaveBeenCalled();
    });

    it('saves nothing without saveOnUnmount', () => {
      const { onSave, type, unmount } = renderField();
      type('Home');
      unmount();
      expect(onSave).not.toHaveBeenCalled();
    });
  });
});
