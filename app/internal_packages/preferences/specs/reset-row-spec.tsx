import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';

import { ResetRow } from '../lib/tabs/reset-row';

describe('ResetRow', function () {
  let host: HTMLDivElement;
  let onReset: jasmine.Spy;

  const clickReset = (dialogChoice: number) => {
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andReturn(dialogChoice);
    Simulate.click(host.querySelector('button'));
  };

  beforeEach(function () {
    host = document.createElement('div');
    onReset = jasmine.createSpy('onReset');
    ReactDOM.render(<ResetRow label="Cache" onReset={onReset} />, host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  it('resets once you confirm', function () {
    clickReset(1);
    expect(onReset).toHaveBeenCalled();
  });

  it('leaves everything as it was when you cancel', function () {
    clickReset(0);
    expect(onReset).not.toHaveBeenCalled();
  });
});
