import { app, ipcMain } from 'electron';
import { onFromMailspringWindows } from './trusted-ipc';

/**
 * Why we resend the badge on Linux (last checked January 2027, Electron 45.6.1)
 *
 * On Linux, `app.setBadgeCount` broadcasts a `com.canonical.Unity.LauncherEntry` signal over
 * D-Bus. The dock only remembers what it hears while it is running. Ubuntu Dock and Dash to
 * Dock are GNOME Shell extensions, which GNOME turns off at the lock screen, so after an unlock
 * (or a dock restart) they show no badge until somebody sends the count again.
 *
 * That used to be handled for us. The dock claims the D-Bus name `com.canonical.Unity` whenever
 * it starts, and libunity, which Electron used through version 43, watched for that name and
 * resent its state. Electron 44 replaced libunity with its own D-Bus code, which sends each
 * update once and never again:
 *  - libunity removed: https://github.com/electron/electron/pull/51649
 *  - Badges restored without it: https://github.com/electron/electron/pull/52739
 *
 * Electron can't tell us when to resend either. The `lock-screen` and `unlock-screen` events of
 * `powerMonitor` only fire on macOS and Windows (Linux support is requested in
 * https://github.com/electron/electron/issues/38088), and `resume` doesn't fire when the screen
 * is locked and unlocked without a suspend. So we resend on a timer, and a lost badge comes back
 * within `LINUX_RESEND_INTERVAL` of the dock returning.
 *
 * Revisit this when Electron changes:
 *  - If Electron resends the badge when `com.canonical.Unity` gets a new owner (see
 *    shell/browser/linux/launcher_entry.cc), delete the timer. This is the complete fix.
 *  - If `unlock-screen` starts firing on Linux, resending then would be quicker than the timer,
 *    but would still miss a dock that restarts without the screen being locked.
 */
const LINUX_RESEND_INTERVAL = 30 * 1000;

/**
 * Shows the unread count on the macOS Dock icon and on Linux docks that support it. The Windows
 * equivalent is the overlay icon in windows-taskbar-manager.ts.
 */
class BadgeManager {
  private _platform: string;
  private _resendTimer: ReturnType<typeof setInterval> | null = null;

  constructor(platform: string) {
    this._platform = platform;

    onFromMailspringWindows(ipcMain, 'set-badge-value', (_event, value: string) => {
      this._setBadge(value);
    });
  }

  /**
   * @param value What BadgeStore wants displayed: a count, "999+", or "" for no badge.
   */
  private _setBadge(value: string) {
    if (app.dock) {
      app.dock.setBadge(value);
      return;
    }

    const count = parseInt(value, 10) || 0;
    app.setBadgeCount(count);

    clearInterval(this._resendTimer);
    this._resendTimer = null;
    if (this._platform === 'linux' && count > 0) {
      this._resendTimer = setInterval(() => app.setBadgeCount(count), LINUX_RESEND_INTERVAL);
    }
  }
}

export default BadgeManager;
