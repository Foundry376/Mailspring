import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { Actions } from 'mailspring-exports';
import { ConfigPropContainer } from 'mailspring-component-kit';

import PreferencesMail from '../lib/tabs/preferences-mail';

describe('PreferencesMail', function () {
  afterEach(cleanup);

  it("turns off each account's folders below All Accounts", function () {
    const Page = PreferencesMail as any;
    const { getByLabelText } = render(
      <ConfigPropContainer>
        <Page />
      </ConfigPropContainer>
    );
    fireEvent.click(getByLabelText("Show each account's folders / labels below All Accounts"));
    expect(AppEnv.config.get('core.workspace.showAccountFoldersInUnifiedSidebar')).toBe(false);
  });

  describe('Default Container Folder', function () {
    const typeFolder = () => {
      // AccountStore writes its own copy over the config whenever it saves accounts, so a value
      // that skips this action would be lost.
      spyOn(Actions, 'updateContainerFolderDefault');
      const Page = PreferencesMail as any;
      const { getByLabelText, unmount } = render(
        <ConfigPropContainer>
          <Page />
        </ConfigPropContainer>
      );
      const input = getByLabelText('Default Container Folder');
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: 'Mail/Lists' } });
      return { input, unmount };
    };

    it('saves through AccountStore', function () {
      fireEvent.blur(typeFolder().input);
      expect(Actions.updateContainerFolderDefault).toHaveBeenCalledWith('Mail/Lists');
    });

    it('saves what was typed when the page changes first', function () {
      typeFolder().unmount();
      expect(Actions.updateContainerFolderDefault).toHaveBeenCalledWith('Mail/Lists');
    });
  });
});
