import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { ConfigPropContainer } from 'mailspring-component-kit';

import PreferencesGeneral from '../lib/tabs/preferences-general';

describe('PreferencesGeneral', function () {
  afterEach(cleanup);

  it('saves the message bodies choice as a number of days', function () {
    // A select's value is a string, and mailsync is passed 90 for anything but a whole number.
    const Page = PreferencesGeneral as any;
    const { getByLabelText } = render(
      <ConfigPropContainer>
        <Page />
      </ConfigPropContainer>
    );
    const select = getByLabelText('Message bodies to keep offline') as HTMLSelectElement;
    expect(select.value).toEqual('90');

    fireEvent.change(select, { target: { value: '365' } });
    expect(AppEnv.config.get('core.sync.bodySyncDays')).toBe(365);
    expect(select.value).toEqual('365');

    fireEvent.change(select, { target: { value: '0' } });
    expect(AppEnv.config.get('core.sync.bodySyncDays')).toBe(0);
  });
});
