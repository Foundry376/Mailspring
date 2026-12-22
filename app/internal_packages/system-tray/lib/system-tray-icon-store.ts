import path from 'path';
import { ipcRenderer } from 'electron';
import { BadgeStore } from 'mailspring-exports';

// Must be absolute real system path
// https://github.com/atom/electron/issues/1299
const { platform } = process;
const { nativeTheme } = require('@electron/remote');

/*
Current / Intended Behavior:

- If your inbox is at "Inbox Zero", we use an empty looking icon in the tray.

- If the app is in the foreground, we show a gray "full mailbox" icon.

- If the app is in the backgrorund, WHEN the count changes, we switch to showing
  a red "new mail in your mailbox" icon. (Eg: going from 4 unread to 5 unread
  will trigger it.)

- If you have unread mail, we show a blue "unread mail in your mailbox" icon. (Eg:
  new mail arrives, icon initially shows red, but when you foregrounded the app,
  it will switch to blue.)
*/
class SystemTrayIconStore {
  _windowBackgrounded = false;
  _unsubscribers: (() => void)[];
  _onNativeThemeUpdated = () => this._updateIcon();

  activate() {
    this._updateIcon();
    this._unsubscribers = [];
    this._unsubscribers.push(BadgeStore.listen(this._updateIcon));

    window.addEventListener('browser-window-show', this._onWindowFocus);
    window.addEventListener('browser-window-focus', this._onWindowFocus);
    window.addEventListener('browser-window-hide', this._onWindowBackgrounded);
    window.addEventListener('browser-window-blur', this._onWindowBackgrounded);
    this._unsubscribers.push(() => {
      window.removeEventListener('browser-window-show', this._onWindowFocus);
      window.removeEventListener('browser-window-focus', this._onWindowFocus);
      window.removeEventListener('browser-window-hide', this._onWindowBackgrounded);
      window.removeEventListener('browser-window-blur', this._onWindowBackgrounded);
      nativeTheme.removeListener('updated', this._onNativeThemeUpdated);
    });

    // If the theme changes from bright to dark mode or vice versa, we need to update the tray icon
    nativeTheme.on('updated', this._onNativeThemeUpdated);
  }

  deactivate() {
    this._unsubscribers.forEach((unsub) => unsub());
  }

  _onWindowBackgrounded = () => {
    // Set state to blurred, but don't trigger a change. The icon should only be
    // updated when the count changes
    this._windowBackgrounded = true;
  };

  _onWindowFocus = () => {
    // Make sure that as long as the window is focused we never use the alt icon
    this._windowBackgrounded = false;
    this._updateIcon();
  };

  // On Mac, icons intended to adapt to the menu bar use the -Template filename
  // convention, which Electron detects automatically via createFromPath.
  // On Windows and Linux we ship separate dark/light icon variants.
  // Returns '-dark' when we need a light icon (for dark backgrounds).
  _dark = () => {
    if (process.platform === 'win32') {
      // nativeTheme is accessed via @electron/remote; guard against the remote
      // object being GC'd during window teardown (Sentry MAILSPRING-CLIENT-49).
      try {
        return nativeTheme.shouldUseDarkColors ? '-dark' : '';
      } catch {
        return '';
      }
    }
    if (process.platform === 'linux') {
      const traySystemTheme = AppEnv.config.get('core.workspace.traySystemTheme') || 'automatic';
      if (traySystemTheme === 'dark') {
        return '-dark';
      }
      if (traySystemTheme === 'light') {
        return '';
      }
      // Automatic: On GNOME/Unity the top bar panel is always dark regardless of the
      // application theme, so nativeTheme.shouldUseDarkColors is unreliable
      // for choosing the tray icon variant. Default to the light-on-dark icon.
      const desktop = (process.env.XDG_CURRENT_DESKTOP || '').toUpperCase();
      if (desktop.includes('GNOME') || desktop.includes('UNITY')) {
        return '-dark';
      }
      try {
        return nativeTheme.shouldUseDarkColors ? '-dark' : '';
      } catch {
        return '';
      }
    }
    return '';
  };

  // On Windows, Electron builds the tray HICON from the 1x bitmap of a PNG
  // regardless of the display scale, so a PNG is always blurry above 100%.
  // A multi-size .ico lets Windows pick an exact frame for 125% / 150% / etc.
  // See assets/build-win32-ico.py.
  _iconPath = (basename: string) => {
    const ext = platform === 'win32' ? 'ico' : 'png';
    return path.join(__dirname, '..', 'assets', platform, `${basename}.${ext}`);
  };

  inboxZeroIcon = () => {
    if (platform === 'darwin') {
      return this._iconPath('MenuItem-Inbox-Zero-Template');
    }
    return this._iconPath(`MenuItem-Inbox-Zero${this._dark()}`);
  };

  inboxFullIcon = () => {
    if (platform === 'darwin') {
      return this._iconPath('MenuItem-Inbox-Full-Template');
    }
    return this._iconPath(`MenuItem-Inbox-Full${this._dark()}`);
  };

  inboxFullNewIcon = () => {
    return this._iconPath(`MenuItem-Inbox-Full-NewItems${this._dark()}`);
  };

  inboxFullUnreadIcon = () => {
    return this._iconPath(`MenuItem-Inbox-Full-UnreadItems${this._dark()}`);
  };

  // The 32px PNG of a tray icon, sharp when a page draws it at 16px on a high-density display.
  // Linux's icons have no @2x file because they are 32px already.
  highResolutionPath = (iconPath: string) =>
    platform === 'linux' ? iconPath : iconPath.replace(/\.(png|ico)$/, '@2x.png');

  _updateIcon = () => {
    const unread = BadgeStore.unread();
    const unreadString = (+unread).toLocaleString();
    const isInboxZero = BadgeStore.total() === 0;

    const newMessagesIconStyle = AppEnv.config.get('core.workspace.trayIconStyle') || 'blue';

    let iconPath = this.inboxFullIcon();
    if (isInboxZero) {
      iconPath = this.inboxZeroIcon();
    } else if (unread !== 0 && newMessagesIconStyle !== 'none') {
      if (newMessagesIconStyle === 'blue') {
        iconPath = this.inboxFullUnreadIcon();
      } else {
        iconPath = this._windowBackgrounded ? this.inboxFullNewIcon() : this.inboxFullUnreadIcon();
      }
    }
    ipcRenderer.send('update-system-tray', iconPath, unreadString);
  };
}

export default SystemTrayIconStore;
