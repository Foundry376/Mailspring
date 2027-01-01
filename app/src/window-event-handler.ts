/* eslint global-require: 0 */
import { shell, ipcRenderer } from 'electron';
import url from 'url';
import { localized } from './intl';
import { developerToolsAvailable } from './developer-tools';
import DOMUtils from './dom-utils';
import { escapeURIOnce } from './uri-utils';

let ComponentRegistry = null;

const isIFrame = (node: EventTarget) => {
  return node instanceof HTMLElement && node.tagName === 'IFRAME';
};

// Zoom In / Zoom Out step the same setting as the Scaling slider in Preferences > Appearance
// (WorkspaceStore applies it with webFrame.setZoomFactor), within the slider's range. A value
// already outside that range (set in config.json) is never pushed further out, nor snapped back.
const INTERFACE_ZOOM_KEY = 'core.workspace.interfaceZoom';
const INTERFACE_ZOOM_STEP = 0.1;
const INTERFACE_ZOOM_MIN = 0.8;
const INTERFACE_ZOOM_MAX = 1.4;

export const nextInterfaceZoom = (current: number, delta: number) => {
  const base = Number.isFinite(current) ? current : 1;
  const next = Math.round((base + delta) * 100) / 100;
  if (delta > 0) return Math.max(base, Math.min(INTERFACE_ZOOM_MAX, next));
  return Math.min(base, Math.max(INTERFACE_ZOOM_MIN, next));
};

const stepInterfaceZoom = (delta: number) => {
  const current = Number(AppEnv.config.get(INTERFACE_ZOOM_KEY));
  AppEnv.config.set(INTERFACE_ZOOM_KEY, nextInterfaceZoom(current, delta));
};

// Handles low-level events related to the window.
export default class WindowEventHandler {
  unloadCallbacks = [];
  unloadCompleteCallbacks = [];
  _openExternalErrorShown = false;

  constructor() {
    setTimeout(() => this.showDevModeMessages(), 1);

    ipcRenderer.on('update-available', (event, detail) => AppEnv.updateAvailable(detail));

    ipcRenderer.on('browser-window-focus', () => {
      document.body.classList.remove('is-blurred');
      window.dispatchEvent(new Event('browser-window-focus'));
    });

    ipcRenderer.on('browser-window-blur', () => {
      document.body.classList.add('is-blurred');
      window.dispatchEvent(new Event('browser-window-blur'));
    });

    ipcRenderer.on('browser-window-hide', () => {
      window.dispatchEvent(new Event('browser-window-hide'));
    });

    ipcRenderer.on('browser-window-show', () => {
      window.dispatchEvent(new Event('browser-window-show'));
    });

    ipcRenderer.on('command', (event, command, ...args) => {
      AppEnv.commands.dispatch(command, args[0]);
    });

    window.onbeforeunload = (e: BeforeUnloadEvent) => {
      if (AppEnv.inSpecMode()) {
        return undefined;
      }
      // Don't hide the window here if we don't want the renderer process to be
      // throttled in case more work needs to be done before closing

      // In Electron, returning any value other than undefined cancels the close.
      if (this.runUnloadCallbacks()) {
        // Good to go! Window will be closing...
        AppEnv.storeWindowDimensions();
        AppEnv.saveWindowStateAndUnload();
        return undefined;
      }
      e.preventDefault();
      return false;
    };

    AppEnv.commands.add(document.body, 'window:toggle-full-screen', () => {
      AppEnv.toggleFullScreen();
    });

    AppEnv.commands.add(document.body, 'window:zoom-in', () => {
      stepInterfaceZoom(INTERFACE_ZOOM_STEP);
    });

    AppEnv.commands.add(document.body, 'window:zoom-out', () => {
      stepInterfaceZoom(-INTERFACE_ZOOM_STEP);
    });

    AppEnv.commands.add(document.body, 'window:zoom-reset', () => {
      AppEnv.config.set(INTERFACE_ZOOM_KEY, 1);
    });

    AppEnv.commands.add(document.body, 'window:close', () => {
      AppEnv.close();
    });

    AppEnv.commands.add(document.body, 'window:reload', () => {
      AppEnv.reload();
    });

    if (developerToolsAvailable()) {
      AppEnv.commands.add(document.body, 'window:toggle-dev-tools', () => {
        AppEnv.toggleDevTools();
      });
    }

    AppEnv.commands.add(document.body, 'window:open-mailsync-logs', () => {
      AppEnv.mailsyncBridge.openLogs();
    });

    AppEnv.commands.add(document.body, 'window:sync-mail-now', () => {
      AppEnv.mailsyncBridge.sendSyncMailNow();
    });

    AppEnv.commands.add(document.body, 'window:attach-to-xcode', () => {
      const client = Object.values(AppEnv.mailsyncBridge.clients()).pop();
      if (client) {
        client.attachToXcode();
      }
    });

    AppEnv.commands.add(document.body, 'window:toggle-component-regions', () => {
      ComponentRegistry = ComponentRegistry || require('./registries/component-registry').default;
      ComponentRegistry.toggleComponentRegions();
    });

    AppEnv.commands.add(document.body, 'window:create-package', () => {
      AppEnv.packages.createPackageManually();
    });
    AppEnv.commands.add(document.body, 'window:install-package', () => {
      AppEnv.packages.installPackageManually();
    });

    const webContents = AppEnv.getCurrentWindow().webContents;

    let _UndoStore = null;
    const getUndoStore = () => {
      if (!_UndoStore) _UndoStore = require('./flux/stores/undo-redo-store').default;
      return _UndoStore;
    };

    AppEnv.commands.add(document.body, {
      'core:copy': (e: CustomEvent) =>
        isIFrame(e.target) ? webContents.copy() : document.execCommand('copy'),
      'core:cut': (e: CustomEvent) =>
        isIFrame(e.target) ? webContents.cut() : document.execCommand('cut'),
      'core:paste': () => webContents.paste(),
      'core:paste-and-match-style': () => webContents.pasteAndMatchStyle(),
      'core:undo': (e: CustomEvent) =>
        DOMUtils.isTextInput(e.target) ? webContents.undo() : getUndoStore().undo(),
      'core:redo': (e: CustomEvent) =>
        DOMUtils.isTextInput(e.target) ? webContents.redo() : getUndoStore().redo(),
      'core:select-all': (e: CustomEvent) =>
        isIFrame(e.target) || DOMUtils.isTextInput(e.target)
          ? webContents.selectAll()
          : AppEnv.commands.dispatch('multiselect-list:select-all'),
    });

    ipcRenderer.on('gesture-scroll', (event, type: string) => {
      if (type === 'gestureScrollBegin') {
        window.dispatchEvent(new Event('gesture-scroll-begin'));
      }
      if (type === 'gestureScrollEnd') {
        window.dispatchEvent(new Event('gesture-scroll-end'));
      }
    });

    // "Pinch to zoom" on the Mac gets translated by the system into a
    // "scroll with ctrl key down". To prevent the page from zooming in,
    // prevent default when the ctrlKey is detected.
    document.addEventListener('mousewheel', (event: WheelEvent) => {
      if (event.ctrlKey) {
        event.preventDefault();
      }
    });

    // The mouse back button reaches the page as an auxclick with button 3.
    // BrowserWindow's 'app-command' event doesn't fire for it on every Windows
    // mouse driver.
    document.addEventListener('auxclick', (event: MouseEvent) => {
      if (event.button === 3) {
        AppEnv.commands.dispatch('core:pop-sheet'); // same as Escape
      }
    });

    document.addEventListener('drop', this.onDrop);

    document.addEventListener('click', (event: MouseEvent) => {
      if ((event.target as HTMLElement).closest('[href]')) {
        this.openLink(event);
        event.preventDefault();
      }
    });

    // Handle context menu for all editable areas with native spellcheck
    webContents.on('context-menu', (event, params) => {
      // Only handle if we're in an editable area
      if (!params.isEditable) {
        return;
      }

      const { Menu, MenuItem } = require('@electron/remote');
      const menu = new Menu();

      // Add spelling suggestions if there's a misspelled word
      if (params.misspelledWord) {
        if (params.dictionarySuggestions && params.dictionarySuggestions.length > 0) {
          for (const suggestion of params.dictionarySuggestions) {
            menu.append(
              new MenuItem({
                label: suggestion,
                click: () => webContents.replaceMisspelling(suggestion),
              })
            );
          }
        } else {
          menu.append(new MenuItem({ label: localized('No Guesses Found'), enabled: false }));
        }
        menu.append(new MenuItem({ type: 'separator' }));

        menu.append(
          new MenuItem({
            label: localized('Learn Spelling'),
            click: () => {
              webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord);
            },
          })
        );
        menu.append(new MenuItem({ type: 'separator' }));
      }

      // Add standard edit menu items using editFlags from Electron
      menu.append(
        new MenuItem({
          label: localized('Cut'),
          enabled: params.editFlags.canCut,
          click: () => webContents.cut(),
        })
      );
      menu.append(
        new MenuItem({
          label: localized('Copy'),
          enabled: params.editFlags.canCopy,
          click: () => webContents.copy(),
        })
      );
      menu.append(
        new MenuItem({
          label: localized('Paste'),
          enabled: params.editFlags.canPaste,
          click: () => webContents.paste(),
        })
      );
      menu.append(
        new MenuItem({
          label: localized('Paste and Match Style'),
          enabled: params.editFlags.canPaste,
          click: () => webContents.pasteAndMatchStyle(),
        })
      );

      menu.popup({});
    });

    // Prevent form submits from changing the current window's URL
    document.addEventListener('submit', (event) => {
      if ((event.target as HTMLElement).nodeName === 'FORM') {
        event.preventDefault();
      }
    });
  }

  // Called on beforeUnload, callback return value
  // can stop / postpone the window from closing
  addUnloadCallback(callback) {
    this.unloadCallbacks.push(callback);
  }

  // Called when all beforeUnload callbacks have
  // been called and have returned
  addReadyToUnloadCallback(callback) {
    this.unloadCompleteCallbacks.push(callback);
  }

  removeUnloadCallback(callback) {
    this.unloadCallbacks = this.unloadCallbacks.filter((cb) => cb !== callback);
  }

  runUnloadCallbacks() {
    let hasReturned = false;

    let unloadCallbacksRunning = 0;
    const unloadCallbackComplete = () => {
      unloadCallbacksRunning -= 1;
      if (unloadCallbacksRunning === 0 && hasReturned) {
        this.runUnloadFinished();
      }
    };

    for (const callback of this.unloadCallbacks) {
      const returnValue = callback(unloadCallbackComplete);
      if (returnValue === false) {
        unloadCallbacksRunning += 1;
      } else if (returnValue !== true) {
        console.warn(
          `You registered an "onBeforeUnload" callback that does not return either exactly true or false. It returned ${returnValue}`,
          callback
        );
      }
    }

    // In Electron, returning false cancels the close.
    hasReturned = true;
    if (unloadCallbacksRunning === 0) {
      for (const callback of this.unloadCompleteCallbacks) {
        callback();
      }
      return true;
    }
    return false;
  }

  runUnloadFinished() {
    for (const callback of this.unloadCompleteCallbacks) {
      callback();
    }
    setTimeout(() => {
      if (require('@electron/remote').getGlobal('application').isQuitting()) {
        require('@electron/remote').app.quit();
      } else if (AppEnv.isReloading) {
        AppEnv.isReloading = false;
        AppEnv.reload();
      } else {
        AppEnv.close();
      }
    }, 0);
  }

  // Important: even though we don't do anything here, we need to catch the
  // drop event to prevent the browser from navigating the to the "url" of the
  // file and completely leaving the app.
  onDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  resolveHref(el: EventTarget) {
    if (!el || !(el instanceof HTMLElement)) {
      return null;
    }
    const closestHrefEl = el.closest('[href]');
    return closestHrefEl ? closestHrefEl.getAttribute('href') : null;
  }

  openLink({
    href,
    target,
    currentTarget,
    metaKey,
  }: {
    href?: string;
    target?: EventTarget;
    currentTarget?: EventTarget;
    metaKey?: boolean;
  }) {
    let resolved = href || this.resolveHref(target || currentTarget);
    if (!resolved) {
      return;
    }
    if (target instanceof HTMLElement && target.closest('.no-open-link-events')) {
      return;
    }

    let { protocol } = url.parse(resolved);
    if (!protocol) {
      protocol = 'http:';
      resolved = `http://${resolved}`;
    }

    if (['mailto:', 'mailspring:'].includes(protocol)) {
      // We sometimes get mailto URIs that are not escaped properly, or have been only partially escaped.
      // (T1927) Be sure to escape them once, and completely, before we try to open them. This logic
      // *might* apply to http/https as well but it's unclear.
      require('@electron/remote').getGlobal('application').openUrl(escapeURIOnce(resolved));
    } else if (['http:', 'https:', 'tel:'].includes(protocol)) {
      shell.openExternal(resolved, { activate: !metaKey }).catch((err: Error) => {
        if (!this._openExternalErrorShown) {
          this._openExternalErrorShown = true;
          AppEnv.showErrorDialog({
            title: localized('Failed to Open Link'),
            message: localized(
              'Mailspring was unable to open the link in your browser.\n\n%@',
              err.message
            ),
          });
        } else {
          console.error(`Failed to open link: ${err.message}`);
        }
      });
    }
    return;
  }

  showDevModeMessages() {
    if (!AppEnv.isMainWindow()) {
      return;
    }

    if (!AppEnv.inDevMode()) {
      console.log(
        "%c Welcome to Mailspring! If you're exploring the source or building a " +
          "plugin, you should enable debug flags. It's slower, but " +
          'gives you better exceptions, the debug version of React, ' +
          'and more. Choose %c Developer > Run with Debug Flags %c ' +
          'from the menu. Also, check out http://Foundry376.github.io/Mailspring/ ' +
          'for documentation and sample code!',
        'background-color: antiquewhite;',
        'background-color: antiquewhite; font-weight:bold;',
        'background-color: antiquewhite; font-weight:normal;'
      );
    }
  }
}
