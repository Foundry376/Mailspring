import React from 'react';
import { AccountStore, localized } from 'mailspring-exports';
import { RetinaImg, RovingTabIndexToolbar } from 'mailspring-component-kit';
import * as OnboardingActions from './onboarding-actions';

const signInWebview = () => document.querySelector('webview') as Electron.WebviewTag | null;

const PageTopBar = (props: { pageDepth: number; allowMoveBack?: boolean; firstRun?: boolean }) => {
  const { pageDepth, allowMoveBack, firstRun } = props;
  const hasAccounts = AccountStore.accounts().length > 0;

  // On a first run the main window opens only when setup is finished. Once the first account
  // exists, closing this window would leave the app running without one, so from there on
  // the pages' own buttons are the way out, as they always were.
  const closeDisabled = firstRun && hasAccounts;

  const onClose = () => {
    const webview = signInWebview();
    if (pageDepth === 1 && webview && webview.canGoBack()) {
      webview.goBack();
    } else if (hasAccounts) {
      AppEnv.close();
    } else {
      AppEnv.quit();
    }
  };

  const onBack = () => {
    const webview = signInWebview();
    if (webview && webview.canGoBack()) {
      webview.goBack();
    } else {
      OnboardingActions.moveToPreviousPage();
    }
  };

  const style: any = {
    top: 0,
    left: 0,
    right: 0,
    height: 27,
    zIndex: 100,
    position: 'absolute',
    WebkitAppRegion: 'drag',
  };

  // The window has no frame on any platform, so it draws the controls the main window has:
  // the same markup as ToolbarWindowControls, styled by workspace.less on macOS and Linux and
  // by onboarding.less on Windows, where the main window's controls are the system's.
  return (
    <div className="dragRegion" style={style}>
      <RovingTabIndexToolbar
        label={localized('Window Controls')}
        className="toolbar-window-controls onboarding-window-controls"
      >
        <button
          tabIndex={-1}
          className="close"
          aria-label={localized('Close window')}
          disabled={closeDisabled}
          onClick={onClose}
        />
        <button
          tabIndex={-1}
          className="minimize"
          aria-label={localized('Minimize window')}
          onClick={() => AppEnv.minimize()}
        />
        <button
          tabIndex={-1}
          className="maximize"
          aria-label={localized('Maximize window')}
          disabled
        />
      </RovingTabIndexToolbar>
      {pageDepth > 1 && allowMoveBack && (
        <div className="back" onClick={onBack} style={{ WebkitAppRegion: 'no-drag' } as any}>
          <RetinaImg name="onboarding-back.png" mode={RetinaImg.Mode.ContentPreserve} />
        </div>
      )}
    </div>
  );
};

export default PageTopBar;
