import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';

import ConfigSchemaItem from '../lib/tabs/config-schema-item';

describe('ConfigSchemaItem', function () {
  let host: HTMLDivElement;
  let config: { get: jasmine.Spy; toggle: jasmine.Spy; set: jasmine.Spy };

  const render = (configSchema: any, keyPath: string) =>
    ReactDOM.render(
      <ConfigSchemaItem configSchema={configSchema} keyPath={keyPath} config={config as any} />,
      host
    );

  beforeEach(function () {
    host = document.createElement('div');
    config = {
      get: jasmine.createSpy('get').andReturn(false),
      toggle: jasmine.createSpy('toggle'),
      set: jasmine.createSpy('set'),
    };
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  it('toggles its setting from the switch', function () {
    render({ type: 'boolean', title: 'Check messages for spelling' }, 'core.composing.spellcheck');
    Simulate.click(host.querySelector('[role="switch"]'));
    expect(config.toggle).toHaveBeenCalledWith('core.composing.spellcheck');
  });

  it('saves the choice picked in its select', function () {
    render(
      {
        type: 'string',
        title: 'Default reply behavior',
        enum: ['reply', 'reply-all'],
        enumLabels: ['Reply', 'Reply All'],
      },
      'core.sending.defaultReplyType'
    );
    const select = host.querySelector('select');
    select.value = 'reply-all';
    Simulate.change(select);
    expect(config.set).toHaveBeenCalledWith('core.sending.defaultReplyType', 'reply-all');
  });
});
