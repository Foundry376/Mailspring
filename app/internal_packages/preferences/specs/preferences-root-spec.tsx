import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { PreferencesUIStore } from 'mailspring-exports';
import { TextField } from 'mailspring-component-kit';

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
});
