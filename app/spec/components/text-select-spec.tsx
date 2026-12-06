import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { TextSelect } from 'mailspring-component-kit';

describe('TextSelect', function () {
  let onChange: jasmine.Spy;

  const menu = () => document.querySelector('select');
  const choose = (value: string) => {
    menu().focus();
    fireEvent.change(menu(), { target: { value } });
  };
  const options = (
    <>
      <option value="cc">Cc</option>
      <option value="bcc">Bcc</option>
    </>
  );

  beforeEach(function () {
    onChange = jasmine.createSpy('onChange');
  });

  afterEach(cleanup);

  // So typing can't choose something else, and a page's own keys, such as Esc, still reach it.
  it('hands focus to its nearest parent that takes it after a choice', function () {
    render(
      <div tabIndex={-1} className="panel">
        <TextSelect value="cc" onChange={onChange}>
          {options}
        </TextSelect>
      </div>
    );
    choose('bcc');
    expect(onChange).toHaveBeenCalled();
    expect(document.activeElement).toBe(document.querySelector('.panel'));
  });

  it('leaves focus on the page when no parent takes it', function () {
    render(
      <TextSelect value="cc" onChange={onChange}>
        {options}
      </TextSelect>
    );
    choose('bcc');
    expect(onChange).toHaveBeenCalled();
    expect(document.activeElement).toBe(document.body);
  });
});
