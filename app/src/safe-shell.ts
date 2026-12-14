import { ipcRenderer, shell } from 'electron';

export const OpenExternalChannel = 'open-external';

// Windows lets an app take the foreground only when the process that launched it owns the
// foreground window or received the last input: Mailspring's main process, never a renderer.
// Electron's `shell` calls ShellExecuteEx in whichever process uses it, so a link opened from
// a renderer loaded in the browser but left it behind Mailspring. Renderers ask the main
// process instead, which resolves with the error message (or null) for us to reject with.
function openExternalFromMainProcess(url: string, options?: Electron.OpenExternalOptions) {
  return ipcRenderer
    .invoke(OpenExternalChannel, url, options)
    .then((errorMessage: string | null) => {
      if (errorMessage) throw new Error(errorMessage);
    });
}

const openExternal =
  process.type === 'renderer' ? openExternalFromMainProcess : shell.openExternal.bind(shell);

// `shell.openExternal` rejects with an OS-level error (eg. "Failed to open:
// No application is associated with the specified file..." / MK_E_UNAVAILABLE
// on Windows) when there's no application registered to handle the URL. That
// error has no useful JS stack (it's constructed in native code, or in the IPC
// reply above), so when a caller doesn't add its own `.catch`, it surfaces as an
// unhandled promise rejection that Sentry reports with no way to tell which of
// our many `shell.openExternal` call sites, or what URL, was involved (see
// MAILSPRING-CLIENT-6E).
//
// We capture the caller's stack synchronously (before the async call runs) and
// attach it to the error, then re-throw so existing `.catch` handlers keep
// working exactly as before — this only makes the error more informative.
shell.openExternal = (url: string, options?: Electron.OpenExternalOptions) => {
  const callSite: { stack?: string } = {};
  Error.captureStackTrace(callSite, shell.openExternal);

  return openExternal(url, options).catch((err: Error) => {
    try {
      const frames = (callSite.stack || '').split('\n').slice(1).join('\n');
      err.stack = `${err.name || 'Error'}: ${err.message}\n${frames}`;
    } catch {
      // err.stack isn't writable on this particular error; leave it as-is
      // rather than let this diagnostic path mask the original rejection.
    }
    // Re-throw unchanged: existing `.catch` handlers (eg. the link-open
    // error dialog) already report this; the global unhandled-rejection
    // handler logs/reports anything nobody else catches, now with a stack.
    throw err;
  });
};

// `shell.openPath` resolves (rather than rejects) with a string containing
// the error message when it fails, so it can't produce an unhandled
// rejection. Callers that don't check the resolved value (most of them)
// currently fail completely silently; log it so failures are at least
// visible in the console/log file.
const originalOpenPath = shell.openPath.bind(shell);
shell.openPath = (path: string) => {
  return originalOpenPath(path).then((result) => {
    if (result) {
      console.error(`shell.openPath could not open "${path}": ${result}`);
    }
    return result;
  });
};
