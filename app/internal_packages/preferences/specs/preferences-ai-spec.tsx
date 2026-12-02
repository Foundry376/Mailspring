import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';
import { AIStore, LocalModelStore } from 'mailspring-exports';

import PreferencesAI from '../lib/tabs/preferences-ai';

describe('PreferencesAI', function () {
  let host: HTMLDivElement;
  let calls: [string, any][];
  let answer: string;

  const render = ({ enabled, backend }: { enabled: boolean; backend: 'local' | 'openrouter' }) => {
    spyOn(AIStore, 'isEnabled').andReturn(enabled);
    spyOn(AIStore, 'backend').andReturn({ id: backend, remote: backend === 'openrouter' } as any);
    ReactDOM.render(<PreferencesAI />, host);
  };

  const pick = (value: string) =>
    Simulate.change(host.querySelector(`input[name="aiChoice"][value="${value}"]`));

  beforeEach(function () {
    host = document.createElement('div');
    calls = [];
    spyOn(AIStore, 'setBackend').andCallFake((id) => calls.push(['backend', id]));
    spyOn(AIStore, 'setEnabled').andCallFake((on) => calls.push(['enabled', on]));
    spyOn(AIStore, 'features').andReturn([]);
    spyOn(AIStore, 'hasOpenRouterKey').andReturn(false);
    spyOn(LocalModelStore, 'status').andReturn(null);
    spyOn(LocalModelStore, 'remoteError').andReturn(null);
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andCallFake((...args) =>
      args[args.length - 1].buttons.indexOf(answer)
    );
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  // Turning AI on with this computer still chosen would start the local model's download.
  it('picks OpenRouter before turning AI on', function () {
    render({ enabled: false, backend: 'local' });
    pick('openrouter');
    expect(calls).toEqual([
      ['backend', 'openrouter'],
      ['enabled', true],
    ]);
  });

  it('picks this computer before turning AI on', function () {
    render({ enabled: true, backend: 'openrouter' });
    pick('local');
    expect(calls).toEqual([
      ['backend', 'local'],
      ['enabled', true],
    ]);
  });

  it('turns AI off once you confirm', function () {
    answer = 'Turn Off';
    render({ enabled: true, backend: 'local' });
    pick('off');
    expect(calls).toEqual([['enabled', false]]);
  });

  it('leaves AI on when you cancel turning it off', function () {
    answer = 'Cancel';
    render({ enabled: true, backend: 'local' });
    pick('off');
    expect(calls).toEqual([]);
  });
});
