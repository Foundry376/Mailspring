/* eslint global-require: 0 */

/*
Warning! This file is imported from the main process as well as the renderer process
*/
import { spawn, exec, ChildProcess } from 'child_process';
import { Readable } from 'stream';
import { StringDecoder } from 'string_decoder';
import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';
import fs from 'fs';
import { localized } from './intl';
import { developerToolsAvailable } from './developer-tools';
import { IIdentity, Account } from 'mailspring-exports';

import {
  GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET,
} from '../internal_packages/onboarding/lib/onboarding-constants';

let Utils = null;

export interface MailsyncProcessExit {
  code: number;
  error?: Error;
  signal: string;
}

export const LocalizedErrorStrings = {
  ErrorConnection: localized(
    'Connection Error - Unable to connect to the server / port you provided.'
  ),
  ErrorInvalidAccount: localized(
    'This account is invalid or Mailspring could not find the Inbox or All Mail folder. %@',
    'https://getmailspring.com/docs/enable-all-mail-folder-for-gmail'
  ),
  ErrorTLSNotAvailable: localized('TLS Not Available'),
  ErrorParse: localized('Parsing Error'),
  ErrorCertificate: localized('Certificate Error'),
  ErrorAuthentication: localized('Authentication Error - Check your username and password.'),
  ErrorGmailIMAPNotEnabled: localized(
    'Gmail IMAP is not enabled. Visit Gmail settings to turn it on.'
  ),
  ErrorGmailExceededBandwidthLimit: localized('Gmail bandwidth exceeded. Please try again later.'),
  ErrorGmailTooManySimultaneousConnections: localized(
    'There are too many active connections to your Gmail account. Please try again later.'
  ),
  ErrorMobileMeMoved: localized('MobileMe has moved.'),
  ErrorYahooUnavailable: localized('Yahoo is unavailable.'),
  ErrorNonExistantFolder: localized('Sorry, this folder does not exist.'),
  ErrorStartTLSNotAvailable: localized('StartTLS is not available.'),
  ErrorGmailApplicationSpecificPasswordRequired: localized(
    'A Gmail application-specific password is required.'
  ),
  ErrorOutlookLoginViaWebBrowser: localized(
    'The Outlook server said you must sign in via a web browser.'
  ),
  ErrorNeedsConnectToWebmail: localized('The server said you must sign in via your webmail.'),
  ErrorNoValidServerFound: localized('No valid server found.'),
  ErrorAuthenticationRequired: localized('Authentication required.'),
  // The DAV server entered in the account's settings, checked when connecting.
  ErrorCalendarCertificate: localized(
    `The calendar server's certificate is not trusted by this computer. Self-signed certificates are not accepted.`
  ),
  ErrorCalendarNotFound: localized(
    'No calendar was found at this address. Check the CalDAV/CardDAV server address.'
  ),
  ErrorContactsCertificate: localized(
    `The contacts server's certificate is not trusted by this computer. Self-signed certificates are not accepted.`
  ),
  ErrorContactsNotFound: localized(
    'No address book was found at this address. Check the CalDAV/CardDAV server address.'
  ),
  ErrorDAVNotFound: localized(
    'No calendars or address book were found at this address. Check the CalDAV/CardDAV server address.'
  ),

  // sending related
  ErrorSendMessageNotAllowed: localized('Sending is not enabled for this account.'),
  ErrorSendMessageIllegalAttachment: localized(
    'The message contains an illegal attachment that is not allowed by the server.'
  ),
  ErrorYahooSendMessageSpamSuspected: localized(
    "The message has been blocked by Yahoo's outbound spam filter."
  ),
  ErrorYahooSendMessageDailyLimitExceeded: localized(
    'The message has been blocked by Yahoo - you have exceeded your daily sending limit.'
  ),
  ErrorNoSender: localized('The message has been blocked because no sender is configured.'),
  ErrorInvalidRelaySMTP: localized(
    'The SMTP server would not relay a message. You may need to authenticate.'
  ),
  ErrorNoImplementedAuthMethods: localized(
    'Sorry, your SMTP server does not support basic username / password authentication.'
  ),
  ErrorIdentityMissingFields: localized(
    'Your Mailspring ID is missing required fields - you may need to reset Mailspring. %@',
    'https://getmailspring.com/docs/your-mailspring-id-is-missing-required-fields'
  ),
};

// LocalizedErrorStrings codes that, despite being "classified" by mailsync,
// can also indicate a genuine Mailspring defect rather than a server/user
// condition - a malformed-response parser regression, or corrupted local
// identity state. These should keep reaching error reporting instead of
// being treated as expected, user-actionable failures.
const AMBIGUOUS_MAILSYNC_ERRORS = new Set(['ErrorParse', 'ErrorIdentityMissingFields']);

/*
Extracts mailsync's JSON result from what it wrote to stdout.

The result is one JSON object, but the end of the stream is not reliably that object. It
arrives without a trailing newline, mailsync prints human-readable progress lines before it
(`Running Setup`), and on Linux it can emit a diagnostic - a missing libtidy is the common
one - at any point. Parsing the last line of stdout and stderr combined turns any of those
into "an unknown error has occurred mailsync: 0", so scan stdout backwards for the last
line that actually parses.
*/
export function lastJSONResponse(stdout: string): any | null {
  const lines = stdout.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line.startsWith('{')) continue;
    try {
      return JSON.parse(line);
    } catch (err) {
      // Not the result line - keep looking further back.
    }
  }
  return null;
}

// Matched without the line before it: on Windows mailsync's stderr is in text mode, so \n arrives as \r\n.
const EXCEPTION_HEADER = '*** Mailspring Sync';

/*
Drops everything before the last exception mailsync logged to stderr.

mailsync logs every exception it catches to stderr, including ones it recovers from (a
network error, or a login rejection it retries), so the whole buffer can name an error
that is not the one it exited on. The bridge classifies the exit from this text.
*/
export function lastLoggedException(stderr: string): string {
  const start = stderr.lastIndexOf(EXCEPTION_HEADER);
  return start > 0 ? stderr.slice(start) : stderr;
}

export class MailsyncProcess extends EventEmitter {
  _proc: ChildProcess = null;
  _win = null;

  // The bridge registers a client before spawning it, after the account's secrets are read
  // from the keychain; a message sent in between is lost.
  get spawned() {
    return !!this._proc;
  }

  // these must be set before you use the process
  account: Account = null;
  identity: IIdentity = null;

  verbose: boolean;
  automaticAttachmentDownloads: boolean;
  resourcePath: string;
  configDirPath: string;
  binaryPath: string;

  constructor({ configDirPath, resourcePath, verbose, automaticAttachmentDownloads = true }) {
    super();
    this.verbose = verbose;
    this.automaticAttachmentDownloads = automaticAttachmentDownloads;
    this.resourcePath = resourcePath;
    this.configDirPath = configDirPath;
    this.binaryPath = path.join(resourcePath, 'mailsync').replace('app.asar', 'app.asar.unpacked');
  }

  _showStatusWindow(mode) {
    if (this._win) return;

    let BrowserWindow;
    if (process.type === 'renderer') {
      BrowserWindow = require('@electron/remote').BrowserWindow;
    } else {
      BrowserWindow = require('electron').BrowserWindow;
    }

    this._win = new BrowserWindow({
      width: 350,
      height: 108,
      show: false,
      center: true,
      autoHideMenuBar: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      closable: false,
      fullscreenable: false,
      webPreferences: {
        nodeIntegration: false,
        javascript: false,
        contextIsolation: false,
        devTools: developerToolsAvailable(),
      },
    });
    this._win.setContentSize(350, 90);
    this._win.once('ready-to-show', () => {
      this._win.show();
    });
    this._win.loadURL(`file://${this.resourcePath}/static/db-${mode}.html`);
  }

  _closeStatusWindow() {
    if (!this._win) return;
    this._win.removeAllListeners('ready-to-show');
    this._win.setClosable(true);
    this._win.hide();
    setTimeout(() => {
      // don't know why this timeout is necessary but the app becomes unable to
      // load Electron modules in the main process if we close immediately.
      if (!this._win.isDestroyed()) this._win.close();
      this._win = null;
    });
  }

  _spawnProcess(mode) {
    // Build on a null-prototype object so the spawned engine inherits only
    // genuine environment variables, not properties a prototype-pollution bug
    // elsewhere in the process could have added to Object.prototype. See
    // GHSA-gjr7-3mj2-cr54.
    const env = Object.assign(Object.create(null), process.env, {
      CONFIG_DIR_PATH: this.configDirPath,
      GMAIL_CLIENT_ID: GMAIL_CLIENT_ID,
      GMAIL_CLIENT_SECRET: GMAIL_CLIENT_SECRET,
      IDENTITY_SERVER: 'unknown',
    });
    if (process.type === 'renderer') {
      const rootURLForServer = require('./flux/mailspring-api-request').rootURLForServer;
      env.IDENTITY_SERVER = rootURLForServer('identity');
    }

    const args = [`--mode`, mode];
    if (this.verbose) {
      args.push('--verbose');
    }
    if (!this.automaticAttachmentDownloads) {
      args.push('--manual-attachment-downloads');
    }
    if (this.account) {
      args.push('--info', this.account.emailAddress);
    }
    this._proc = spawn(this.binaryPath, args, { env });

    /* Allow us to buffer up to 1MB on stdin instead of 16k. This is necessary
    because some tasks (creating replies to drafts, etc.) can be gigantic amounts
    of HTML, many tasks can be created at once, etc, and we don't want to kill
    the channel. */
    if (this._proc.stdin) {
      this._proc.stdin.setDefaultEncoding('utf-8');
      (this._proc.stdin as any).highWaterMark = 1024 * 1024;
    }

    // stdout may not be present if an error occurred. Error handler hasn't been
    // attached yet, but will be by the caller of spawnProcess.
    if (this.account && this._proc.stdout) {
      this._proc.stdout.once('data', () => {
        const rs = new Readable();
        rs.push(`${JSON.stringify(this.account)}\n${JSON.stringify(this.identity)}\n`);
        rs.push(null);
        rs.pipe(this._proc.stdin, { end: false });
      });
    }
  }

  // Redacts known secrets from a log/error string before it's surfaced to
  // the UI, error reporting, or thrown errors. Two strategies are combined:
  //
  // 1. Key-based: replace the value of any known sensitive JSON key (e.g.
  //    "refresh_token":"abc"). This catches secrets the engine has rotated
  //    and not yet pushed back to us (e.g. ProcessAccountSecretsUpdated),
  //    where the new value is not present in this.account.
  // 2. Value-based: replace literal occurrences of the secrets currently
  //    cached on this.account, in case they appear outside JSON form.
  _stripSecrets(text: string) {
    if (!text) return text;
    let out = text;

    const SENSITIVE_JSON_KEYS = [
      'refresh_token',
      'access_token',
      'imap_password',
      'smtp_password',
      'dav_password',
    ];
    for (const key of SENSITIVE_JSON_KEYS) {
      // Match "key":"<anything-but-unescaped-quote>" allowing escaped quotes inside.
      const re = new RegExp(`("${key}"\\s*:\\s*")(?:\\\\.|[^"\\\\])+(")`, 'g');
      out = out.replace(re, '$1*********$2');
    }

    const cachedSettings = (this.account && this.account.settings) || ({} as any);
    const cachedValues = [
      cachedSettings.refresh_token,
      cachedSettings.imap_password,
      cachedSettings.smtp_password,
      cachedSettings.dav_password,
    ].filter((v): v is string => typeof v === 'string' && v.length > 0);

    for (const v of cachedValues) {
      out = out.replaceAll(v, '*********');
    }

    return out;
  }

  _spawnAndWait(mode, { onData }: { onData?: (data: any) => void } = {}) {
    return new Promise<{ response: any; buffer: Buffer }>((resolve, reject) => {
      this._spawnProcess(mode);
      // `bothChunks` is both streams together and is what we show the user when something
      // goes wrong; `outChunks` is stdout alone, which is the only place the JSON result
      // appears. Chunks are concatenated as bytes and decoded once at the end: `a += b` on
      // two Buffers coerces both through toString(), which decodes every chunk on its own
      // and mangles any multi-byte character that straddles a chunk boundary.
      const bothChunks: Buffer[] = [];
      const outChunks: Buffer[] = [];

      if (this._proc.stdout) {
        this._proc.stdout.on('data', (data: Buffer) => {
          bothChunks.push(data);
          outChunks.push(data);
          if (onData) onData(data);
        });
      }
      if (this._proc.stderr) {
        this._proc.stderr.on('data', (data: Buffer) => {
          bothChunks.push(data);
          if (onData) onData(data);
        });
      }

      this._proc.on('error', (err: Error) => {
        reject(err);
      });

      this._proc.on('close', (code, signal) => {
        const buffer = Buffer.concat(bothChunks);
        try {
          const response = lastJSONResponse(Buffer.concat(outChunks).toString('utf-8'));
          if (!response) {
            // If the Mailsync executable itself failed to run, the logs are not JSON
            // and may contain system errors (shared library issues, etc). Include this
            // in the logs so users can fix on their own or report detailed bugs.
            const rawLog = this._stripSecrets(buffer.toString());
            return reject(this._buildCrashError(code, signal, rawLog));
          }

          if (code === 0) {
            resolve({ response, buffer });
          } else {
            // Mailsync executed fine, and this is an mailsync error in JSON format
            const isRecognizedMailsyncError = Object.prototype.hasOwnProperty.call(
              LocalizedErrorStrings,
              response.error
            );
            let msg = isRecognizedMailsyncError
              ? LocalizedErrorStrings[response.error]
              : response.error;
            if (response.error_service) {
              msg = `${msg} (${response.error_service.toUpperCase()})`;
            }
            // Set for a rejected TLS handshake or certificate; arrives unlocalized.
            if (response.error_advice) {
              msg = `${msg} ${response.error_advice}`;
            }
            const error = new Error(msg);
            (error as any).rawLog = this._stripSecrets(response.log);
            (error as any).errorAdvice = response.error_advice || null;
            // Certificates that failed validation, for the user to review and accept.
            (error as any).certificates = response.certificates || null;
            (error as any).errorService = response.error_service || null;
            (error as any).errorCode = response.error;
            // Set when the engine classified the failure as this machine being unable to
            // reach the network, rather than a server refusing or rejecting us.
            (error as any).isNetworkError = response.error_offline === true;
            // Errors mailsync explicitly classified (bad credentials, unreachable
            // server, TLS/certificate problems, provider-side rate limits, etc.)
            // describe the mail server or the user's settings, not a bug in
            // Mailspring - except for the ambiguous codes above, which we still
            // want reported if they occur. Callers that report unexpected errors
            // to Sentry (e.g. oauth-signin-page's error handler) check this flag
            // to avoid flooding error tracking with expected, user-actionable
            // failures.
            (error as any).isUserError =
              isRecognizedMailsyncError && !AMBIGUOUS_MAILSYNC_ERRORS.has(response.error);
            // Every classified error thrown here shares this one call site, so
            // without an explicit fingerprint Sentry's stack-based grouping
            // collapses unrelated failures (bad credentials, TLS errors, unknown
            // mailsync error codes, etc.) into a single unactionable issue keyed
            // off whichever message happened to report first. Group by the raw
            // mailsync error code instead, which is what actually distinguishes
            // one failure mode from another (see error-logger-extensions/sentry-error-reporter.js).
            (error as any).fingerprint = [
              'mailsync-classified-error',
              response.error || 'unrecognized',
              response.error_service || 'none',
            ];
            return reject(error);
          }
        } catch (err) {
          const rawLog = this._stripSecrets(buffer.toString());
          return reject(this._buildCrashError(code, signal, rawLog));
        }
      });
    });
  }

  // Called when the mailsync child process wrote no parseable JSON result, meaning it
  // crashed outright or never ran: a segfault inside mailcore, the executable-path check
  // that exits 2, a missing shared library. The raw log is part of the message because
  // those are diagnosable by the user or by whoever reads the bug report. A process
  // terminated by a signal has a null `code`, which would otherwise read "mailsync: null".
  _buildCrashError(code: number | null, signal: NodeJS.Signals | null, rawLog: string) {
    const exitDescription = signal ? `signal ${signal}` : `${code}`;
    const error = new Error(
      `${localized(`An unknown error has occurred`)} mailsync: ${exitDescription}. ${rawLog}`
    );
    (error as any).rawLog = rawLog;
    return error;
  }

  kill() {
    console.warn('Terminating mailsync...');
    this._proc && this._proc.kill();
  }

  canReceiveCommands() {
    return !!this._proc?.pid && !!this._proc.stdin?.writable && !this._proc.killed;
  }

  sync() {
    this._spawnProcess('sync');
    let outBuffer = '';
    let errBuffer = '';
    // Pipe chunks can split a multi-byte UTF-8 character. Decoding each chunk on its
    // own replaces those bytes with U+FFFD, and the JSON line still parses, so a
    // subject, name or snippet reaches the UI silently corrupted.
    const outDecoder = new StringDecoder('utf8');
    const errDecoder = new StringDecoder('utf8');

    if (this._proc.stdout) {
      this._proc.stdout.on('data', (data) => {
        const added = outDecoder.write(data);
        try {
          outBuffer += added;
        } catch (err) {
          console.error(`Mailsync process buffer is ${outBuffer.length} chars, out of memory.`);
          outBuffer = '';
        }

        if (added.indexOf('\n') !== -1) {
          const msgs = outBuffer.split('\n');
          outBuffer = msgs.pop();
          this.emit('deltas', msgs);
        }
      });
    }
    if (this._proc.stderr) {
      this._proc.stderr.on('data', (data) => {
        try {
          errBuffer = lastLoggedException(errBuffer + errDecoder.write(data));
          // Trim to last 100KB if the buffer grows too large to avoid OOM
          if (errBuffer.length > 100 * 1024) {
            errBuffer = errBuffer.slice(-100 * 1024);
          }
        } catch (err) {
          console.error(`Mailsync stderr buffer is ${errBuffer.length} chars, out of memory.`);
          errBuffer = '';
        }
      });
    }
    // Note: we intentionally do not re-emit this as an 'error' event on `this`.
    // Nothing in the codebase attaches an 'error' listener to a MailsyncProcess
    // instance, and Node's EventEmitter throws synchronously when an 'error'
    // event has no listeners. That throw happened inside this same 'error'
    // callback on `_proc`, which aborted the remaining `_proc.on('error', ...)`
    // listener below (the one that actually cleans up and reports failure via
    // 'close') before it could run — so a transient spawn failure (e.g. EIO)
    // both crashed the app and prevented MailsyncBridge from ever marking the
    // account as errored or retrying.
    this._proc.on('error', (err: Error) => {
      console.log(`Sync worker exited with ${err}`);
    });

    let cleanedUp = false;

    // Handle EPIPE and other stdin errors that occur when the child process
    // exits while we're still trying to write to it. These errors are emitted
    // asynchronously as 'error' events on stdin rather than thrown from write(),
    // so the try/catch in sendMessage() does not catch them.
    if (this._proc.stdin) {
      this._proc.stdin.on('error', (err: Error) => {
        if (cleanedUp) return;
        cleanedUp = true;
        this._proc.kill();
        this.emit('close', { code: -2, error: err, signal: null });
      });
    }

    const onStreamCloseOrExit = (code: number, signal: string) => {
      if (cleanedUp) {
        return;
      }

      let error = null;
      let lastJSON = null;
      try {
        if (outBuffer.length) {
          // Skip debug output that starts with 'dbg::' prefix
          if (outBuffer.startsWith('dbg::')) {
            console.log('Skipping debug output from mailsync:', this._stripSecrets(outBuffer));
          } else {
            lastJSON = JSON.parse(outBuffer);
          }
        }
      } catch (parseError) {
        console.warn('Failed to parse mailsync output as JSON:', this._stripSecrets(outBuffer));
      } finally {
        if (lastJSON) {
          if (lastJSON.error) {
            error = new Error(this._stripSecrets(lastJSON.error));
          } else {
            this.emit('deltas', [outBuffer]);
          }
        }
      }

      if (errBuffer) {
        error = new Error(this._stripSecrets(errBuffer));
      }

      cleanedUp = true;
      this.emit('close', { code, error, signal } as MailsyncProcessExit);
    };

    this._proc.on('error', (error) => {
      if (cleanedUp) {
        return;
      }
      cleanedUp = true;
      this.emit('close', { code: -1, error, signal: null });
    });
    this._proc.on('close', onStreamCloseOrExit);
    this._proc.on('exit', onStreamCloseOrExit);
  }

  sendMessage(json) {
    if (!Utils) {
      Utils = require('mailspring-exports').Utils;
    }
    console.log(`Sending to mailsync ${this.account ? this.account.id : '?'}`, json);
    const msg = `${JSON.stringify(json)}\n`;
    try {
      this._proc.stdin.write(msg, 'utf-8');
    } catch (error) {
      if (error && (error.message.includes('socket has been ended') || error.code === 'EPIPE')) {
        // The process probably already exited and we missed it somehow,
        // but try to kill it anyway and then force-emit a 'close' to trigger
        // the bridge to restart us.
        this._proc.kill();
        this.emit('close', { code: -2, error, signal: null });
      }
    }
  }

  async migrate() {
    try {
      console.log('Running database migrations');
      const { buffer } = await this._spawnAndWait('migrate', {
        onData: (data) => {
          const str = data.toString().toLowerCase();
          if (str.includes('running migration')) this._showStatusWindow('migration');
          if (str.includes('running vacuum')) this._showStatusWindow('vacuum');
        },
      });
      console.log(this._stripSecrets(buffer.toString()));
      this._closeStatusWindow();
    } catch (err) {
      this._closeStatusWindow();
      throw err;
    }
  }

  resetCache() {
    return this._spawnAndWait('reset');
  }

  test() {
    return this._spawnAndWait('test');
  }

  attachToXcode() {
    const tmppath = path.join(os.tmpdir(), 'attach.applescript');
    fs.writeFileSync(
      tmppath,
      `
tell application "Xcode"
  activate
end tell

tell application "System Events"
  tell application process "Xcode"
    click (menu item "Attach to Process by PID or Name…" of menu 1 of menu bar item "Debug" of menu bar 1)
  end tell
  tell application process "Xcode"
    set value of text field 1 of sheet 1 of window 1 to "${this._proc.pid}"
  end tell
  delay 0.5
  tell application process "Xcode"
    click button "Attach" of sheet 1 of window 1
  end tell
  
end tell
    `
    );
    exec(`osascript ${tmppath}`);
  }
}
