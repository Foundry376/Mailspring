import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { WorkspaceStore } from 'mailspring-exports';

import ModeToggle from '../lib/mode-toggle';

describe('ModeToggle', function () {
  beforeEach(function () {
    spyOn(WorkspaceStore, 'isThreadFocused').andReturn(true);
  });

  afterEach(cleanup);

  it('shows while a thread is open', function () {
    const { getByRole } = render(<ModeToggle />);
    expect(getByRole('button', { hidden: true }).hidden).toBe(false);
  });

  it('is hidden while Preferences has the sidebar turned off', function () {
    AppEnv.config.set('core.workspace.showMessageListSidebar', false);
    const { getByRole } = render(<ModeToggle />);
    expect(getByRole('button', { hidden: true }).hidden).toBe(true);
  });
});
