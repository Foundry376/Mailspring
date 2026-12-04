import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { PreferencesUIStore } from 'mailspring-exports';
import { ListensToFluxStore, TextField } from 'mailspring-component-kit';

import PreferencesRoot from '../lib/preferences-root';

describe('PreferencesRoot', function preferencesRoot() {
  afterEach(cleanup);

  const open = (contents: React.ReactNode) => {
    const Page = () => <div>{contents}</div>;
    spyOn(PreferencesUIStore, 'tabs').andReturn([{ tabId: 'Page', componentClassFn: () => Page }]);
    spyOn(PreferencesUIStore, 'selection').andReturn({ tabId: 'Page', accountId: 'a' });
    return render(<PreferencesRoot />).container;
  };

  it("focuses a page's first control", () => {
    const container = open(<button>Reset</button>);
    expect(document.activeElement).toBe(container.querySelector('button'));
  });

  it("focuses the page, where typing can't change a setting, if a TextField comes first", () => {
    const container = open(
      <>
        <TextField value="Work" placeholder="" onSave={() => {}} />
        <button>Reset</button>
      </>
    );
    expect(document.activeElement).toBe(container.querySelector('.preferences-wrap'));
  });

  it('hands the page the item Preferences was switched to', () => {
    const Page = ({ itemId }: { itemId?: string }) => <div>{itemId}</div>;
    spyOn(PreferencesUIStore, 'tabs').andReturn([{ tabId: 'Page', componentClassFn: () => Page }]);
    spyOn(PreferencesUIStore, 'selection').andReturn({
      tabId: 'Page',
      accountId: 'a',
      itemId: 'rule',
    });
    const { container } = render(<PreferencesRoot />);
    expect(container.textContent).toBe('rule');
  });

  describe('when another account opens', () => {
    const openThenSwitch = (Account: React.ComponentType<{ id: string }>) => {
      const Page = ListensToFluxStore(
        ({ id }) => (
          <div>
            <Account id={id} />
          </div>
        ),
        { stores: [], getStateFromStores: ({ accountId }) => ({ id: accountId }) }
      );
      const tab = { tabId: 'Account', componentClassFn: () => Page };
      let selection = { tabId: 'Account', accountId: 'a' };
      spyOn(PreferencesUIStore, 'tabs').andReturn([tab]);
      spyOn(PreferencesUIStore, 'selection').andCallFake(() => selection);
      const { container } = render(<PreferencesRoot />);
      selection = { ...selection, accountId: 'b' };
      act(() => {
        PreferencesUIStore.trigger();
      });
      return container;
    };

    it("focuses the new account's first control", () => {
      const container = openThenSwitch(({ id }) =>
        id === 'a' ? <button>Reconnect</button> : <select />
      );
      expect(document.activeElement).toBe(container.querySelector('select'));
    });

    it("carries nothing over from the last account's page", () => {
      const container = openThenSwitch(({ id }) => <input defaultValue={id} />);
      expect(container.querySelector('input').value).toBe('b');
    });
  });
});
