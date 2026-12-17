/* eslint dot-notation: 0 */
/* eslint global-require: 0 */
global.shellStartTime = Date.now();
const util = require('util');

const fs = require('fs');

// On Linux, writes to process.stdout/stderr use a synchronous fast path when
// the fd is a pipe or a plain file. If the destination goes away or becomes
// unwritable — the reader end of a pipe exits (EPIPE), or the fd is backed by
// a filesystem that's read-only or gone (EROFS, seen eg. under snap when a
// revision's squashfs mount is swapped out from under a running process, or
// EIO/ENOSPC/EBADF for similar reasons) — the write throws synchronously
// instead of emitting an event, because there's no 'error' listener on the
// stream. When this happens inside our `uncaughtException` handler (which
// itself logs via console.error), the thrown error re-enters the same
// handler, producing a crash loop. None of these codes are actionable by the
// app, so swallow them all here and let writes to a dead stdout/stderr
// silently no-op.
const IGNORABLE_STREAM_ERROR_CODES = new Set(['EPIPE', 'EROFS', 'EIO', 'ENOSPC', 'EBADF']);
for (const stream of [process.stdout, process.stderr]) {
  if (stream) {
    stream.on('error', error => {
      if (error && IGNORABLE_STREAM_ERROR_CODES.has(error.code)) {
        return;
      }
      throw error;
    });
  }
}

console.inspect = function consoleInspect(val) {
  console.log(util.inspect(val, true, 7, true));
};

const { app, session, protocol } = require('electron');
const path = require('path');
const { developerToolsAvailable } = require('../developer-tools');
const { claimSingleInstance } = require('./single-instance');

if (typeof process.setFdLimit === 'function') {
  process.setFdLimit(1024);
}

const setupConfigDir = args => {
  let dirname = 'Mailspring';
  if (args.devMode) {
    dirname = 'Mailspring-dev';
  }
  if (args.specMode) {
    dirname = 'Mailspring-spec';
  }

  // Check if a custom config dir was provided via --config-dir-path
  let configDirPath = args.configDirPath || path.join(app.getPath('appData'), dirname);

  if (process.platform === 'linux' && process.env.SNAP) {
    // for linux snap, use the sandbox directory that is persisted between snap revisions
    configDirPath = args.configDirPath || process.env.SNAP_USER_COMMON;
  }

  // crete the directory
  fs.mkdirSync(configDirPath, { recursive: true });

  // tell Electron to use this folder for local storage, etc. as well
  app.setPath('userData', configDirPath);

  return configDirPath;
};

const setupCompileCache = (configDirPath, devMode) => {
  if (devMode) {
    require('../compile-cache-ts').setHomeDirectory(configDirPath);
  } else {
    require('../compile-cache-ts-unsupported');
  }
};

const setupErrorLogger = (args = {}) => {
  const ErrorLogger = require('../error-logger');
  const errorLogger = new ErrorLogger({
    inSpecMode: args.specMode,
    inDevMode: args.devMode,
    resourcePath: args.resourcePath,
  });
  process.on('uncaughtException', (error, origin) => errorLogger.reportError(error, { origin }));
  process.on('unhandledRejection', reason => errorLogger.reportError(reason));
  return errorLogger;
};

const declareOptions = argv => {
  const optimist = require('optimist');
  const options = optimist(argv);
  options.usage(
    `Mailspring\n\nUsage: mailspring [options] [recipient] [attachment]\n\nRun Mailspring: The open source extensible email client\n\n\`mailspring mailto:johndoe@example.com\` to compose an e-mail to johndoe@example.com.\n\`mailspring ./attachment.txt\` to compose an e-mail with a text file attached.\n\`mailspring --dev\` to start the client in dev mode.\n\`mailspring --test\` to run unit tests.`
  );
  options
    .alias('d', 'dev')
    .boolean('d')
    .describe('d', 'Run in development mode.');
  options
    .alias('t', 'test')
    .boolean('t')
    .describe('t', 'Run the specified specs and exit with error code on failures.');
  options
    .boolean('safe')
    .describe(
      'safe',
      'Do not load packages from the settings `packages` or `dev/packages` folders.'
    );
  // The options --enable-crashpad and --allow-file-access-from-files are added to the command line options by electron when opening a second instance of Mailspring.
  // If they are not defined as boolean options here, they will "swallow" every argument that is passed after them. This leads to the "Send To" functionality not working
  // if mailspring is already running.
  options.boolean('enable-crashpad');
  options.boolean('allow-file-access-from-files');
  options.boolean('source-app-id');
  options
    .alias('h', 'help')
    .boolean('h')
    .describe('h', 'Print this usage message.');
  options
    .alias('l', 'log-file')
    .string('l')
    .describe('l', 'Log all test output to file.');
  options
    .alias('c', 'config-dir-path')
    .string('c')
    .describe('c', 'Override the path to the Mailspring configuration directory');
  options
    .alias('s', 'spec-directory')
    .string('s')
    .describe('s', 'Override the directory from which to run package specs');
  options
    .alias('f', 'spec-file-pattern')
    .string('f')
    .describe(
      'f',
      'Override the default file regex to determine which tests should run (defaults to "-spec.(js|jsx|es6|es)$" )'
    );
  options
    .alias('v', 'version')
    .boolean('v')
    .describe('v', 'Print the version.');
  options
    .alias('b', 'background')
    .boolean('b')
    .describe('b', 'Start Mailspring in the background');
  return options;
};

const parseCommandLine = argv => {
  const pkg = require('../../package.json');
  const version = `${pkg.version}-${pkg.commitHash}`;

  const options = declareOptions(argv.slice(1));
  const args = options.argv;

  if (args.help) {
    process.stdout.write(options.help());
    process.exit(0);
  }
  if (args.version) {
    process.stdout.write(`${version}\n`);
    process.exit(0);
  }
  // A packaged build silently ignores both flags rather than letting a release be switched
  // into development mode from the command line. See developerToolsAvailable().
  const developerBuild = developerToolsAvailable();
  const devMode = developerBuild && (args['dev'] || args['test']);
  const logFile = args['log-file'];
  const specMode = developerBuild && args['test'];
  const jUnitXmlPath = args['junit-xml'];
  const safeMode = args['safe'];
  const background = args['background'];
  const configDirPath = args['config-dir-path'];
  const specDirectory = args['spec-directory'] && path.resolve(args['spec-directory']);
  if (specDirectory && !fs.existsSync(specDirectory)) {
    process.stderr.write(`--spec-directory does not exist: ${specDirectory}\n`);
    process.exit(1);
  }
  const specFilePattern = args['spec-file-pattern'];
  const showSpecsInWindow = specMode === 'window';
  const resourcePath = path.normalize(path.resolve(path.dirname(path.dirname(__dirname))));
  let urlsToOpen = [];
  let pathsToOpen = [];

  // On Windows and Linux, mailto and file opens are passed in argv. Go through
  // the items and pluck out things that look like mailto:, mailspring:, file paths
  let ignoreNext = false;
  // args._ is all of the non-hyphenated options.
  for (const arg of args._) {
    if (ignoreNext) {
      ignoreNext = false;
      continue;
    }
    if (arg.includes('executed-from') || arg.includes('squirrel')) {
      ignoreNext = true;
      continue;
    }
    // Skip the argument if it's part of the main electron invocation.
    if (path.resolve(arg) === resourcePath) {
      continue;
    }
    if (arg.startsWith('mailto:') || arg.startsWith('mailspring:')) {
      urlsToOpen.push(arg);
    } else if (arg[0] !== '-' && arg[0] !== '?' && /[/|\\]/.test(arg)) {
      pathsToOpen.push(arg);
    }
  }

  if (args['path-environment']) {
    process.env.PATH = args['path-environment'];
  }

  return {
    version,
    devMode,
    background,
    logFile,
    specMode,
    jUnitXmlPath,
    safeMode,
    configDirPath,
    specDirectory,
    specFilePattern,
    showSpecsInWindow,
    resourcePath,
    urlsToOpen,
    pathsToOpen,
  };
};

/*
 * "Squirrel will spawn your app with command line flags on first run, updates,
 * and uninstalls."
 *
 * Read: https://github.com/electron-archive/grunt-electron-installer#handling-squirrel-events
 * Read: https://github.com/electron/electron/blob/master/docs/api/auto-updater.md#windows
 *
 * IMPORTANT: Squirrel.Windows has a 15-second timeout for hooks (10 seconds for uninstall).
 * If the app doesn't exit within that time, Squirrel cancels with OperationCanceledException.
 * We must handle events quickly and exit immediately - spawning any long-running processes
 * in detached mode so they continue after the main process exits.
 *
 * See: https://github.com/Squirrel/Squirrel.Windows/issues/501
 * See: https://github.com/Squirrel/Squirrel.Windows/issues/1145
 */
const handleStartupEventWithSquirrel = () => {
  if (process.platform !== 'win32') {
    return false;
  }

  const WindowsUpdater = require('./windows-updater');
  const squirrelCommand = process.argv[1];

  switch (squirrelCommand) {
    case '--squirrel-install':
      // Handle install with fast exit - spawns detached processes and quits immediately
      WindowsUpdater.handleSquirrelInstall(app);
      return true;
    case '--squirrel-updated':
      // Squirrel runs the NEW version with this flag after applying an update.
      // Per Squirrel.Windows conventions, we should update shortcuts and exit
      // quickly — NOT restart the app. The restart happens later when the user
      // triggers "Install Update" via the UI, which calls restartMailspring().
      // Previously this called restartMailspring() which spawned a new instance
      // that would be killed by requestSingleInstanceLock() (the original app
      // is still running), wasting time and risking Squirrel's 15s timeout.
      WindowsUpdater.handleSquirrelUpdated(app);
      return true;
    case '--squirrel-uninstall':
      // Handle uninstall with fast exit - spawns detached processes and quits immediately
      WindowsUpdater.handleSquirrelUninstall(app);
      return true;
    case '--squirrel-obsolete':
      app.quit();
      return true;
    default:
      return false;
  }
};

const start = () => {
  if (process.platform === 'win32') {
    // Must be set before setAppUserModelId so RegisterActivator writes it
    // into the Start Menu shortcut. Without this, action/reply notification
    // events are silently dropped (COM server is never registered).
    app.setToastActivatorCLSID('{E6AD16B0-2830-48E7-9DB7-439152FA917B}');
    app.setAppUserModelId('com.squirrel.mailspring.mailspring');
  }

  // Set the app name explicitly for Linux to ensure the system tray icon
  // gets a unique ID. Without this, all Electron apps share the same
  // StatusNotifierItem ID on Linux, causing their tray visibility settings
  // to be synchronized. See: https://github.com/electron/electron/issues/40936
  if (process.platform === 'linux') {
    app.setName('Mailspring');
  }


  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'mailspring',
      privileges: {
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
      }
    },
    {
      // Sandboxed Views; served per-session by view-sessions.ts. `standard` gives each
      // View its own origin (mailspring-view://<viewId>/) so its storage is isolated.
      scheme: 'mailspring-view',
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
      }
    }
  ])

  if (handleStartupEventWithSquirrel()) {
    return;
  }

  // On Windows, register the AppUserModelId with a display name so notifications
  // show "Mailspring" instead of "com.squirrel.mailspring.mailspring".
  // Also register mailto: protocol handler so Windows knows Mailspring can handle
  // mailto: links (this doesn't make it the default, just registers it as an option).
  // This handles existing installations and ensures registration completes even if
  // the Squirrel install hook's detached processes didn't finish in time.
  if (process.platform === 'win32') {
    const WindowsUpdater = require('./windows-updater');
    if (WindowsUpdater.existsSync()) {
      WindowsUpdater.registerAppUserModelId();
      // Register mailto: protocol without elevation or setting as default
      WindowsUpdater.createRegistryEntries(
        { allowEscalation: false, registerDefaultIfPossible: false },
        () => {}
      );
    }
  }

  require('@electron/remote/main').initialize();

  // Configure Chromium command line switches before app ready event.
  // These must be set before the ready event for them to take effect.
  // Reference: https://www.electronjs.org/docs/latest/api/command-line-switches
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  app.commandLine.appendSwitch('js-flags', '--harmony');

  // Since Chromium 146 (Electron 41), spellcheck ignores edits made by script, to stop pages
  // probing the user's dictionary (crbug.com/415712674, chromium 291d50cbac). Slate inserts
  // every keystroke itself, so without this the composer body is never spellchecked.
  // Appending replaces the launcher's --enable-features, which is how the Flatpak turns on the
  // secret portal its saved passwords depend on, so the launcher's features are kept.
  const launcherFeatures = app.commandLine.getSwitchValue('enable-features');
  app.commandLine.appendSwitch(
    'enable-features',
    [launcherFeatures, 'UnrestrictSpellingAndGrammarForTesting'].filter(Boolean).join(',')
  );

  const options = parseCommandLine(process.argv);
  global.errorLogger = setupErrorLogger(options);
  const configDirPath = setupConfigDir(options);
  options.configDirPath = configDirPath;

  // On macOS, setLoginItemSettings doesn't support passing custom args, so we
  // detect login-item launches via wasOpenedAtLogin and start in background.
  if (process.platform === 'darwin' && !options.background) {
    const settings = app.getLoginItemSettings();
    if (settings.wasOpenedAtLogin) {
      options.background = true;
    }
  }

  if (!options.devMode) {
    const gotTheLock = claimSingleInstance(app, process.argv, argv => {
      global.application.handleLaunchOptions(parseCommandLine(argv));
    });

    if (!gotTheLock) {
      console.log('Exiting because another instance of the app is already running.');
      app.exit(1);
      return;
    }
  }

  setupCompileCache(configDirPath, options.devMode);

  // Must precede `ready`: disableHardwareAcceleration() has no effect afterward.
  require('./hardware-acceleration-recovery').applyPersistentSoftwareRendering(
    app,
    configDirPath
  );

  const onOpenFileBeforeReady = (event, file) => {
    event.preventDefault();
    options.pathsToOpen.push(file);
  };

  const onOpenUrlBeforeReady = (event, url) => {
    event.preventDefault();
    options.urlsToOpen.push(url);
  };

  app.on('open-url', onOpenUrlBeforeReady);
  app.on('open-file', onOpenFileBeforeReady);
  app.on('ready', () => {
    app.removeListener('open-file', onOpenFileBeforeReady);
    app.removeListener('open-url', onOpenUrlBeforeReady);

    // Remove the Origin header for Microsoft OAuth requests. Native fetch in Electron
    // adds an Origin header which causes AADSTS90023 errors because Microsoft treats
    // it as a cross-origin request requiring SPA client-type registration. Desktop apps
    // should not send Origin headers for OAuth token exchange.
    const o365Filter = {
      urls: ['*://login.microsoftonline.com/*'],
    };

    session.defaultSession.extensions
      .loadExtension(
        path
          .join(options.resourcePath, 'static', 'extensions', 'chrome-i18n')
          .replace('app.asar', 'app.asar.unpacked'),
        { allowFileAccess: true }
      )
      .catch(err => console.error(`Error loading language detection extension: ${err}`));

    session.defaultSession.webRequest.onBeforeSendHeaders(o365Filter, (details, callback) => {
      delete details.requestHeaders['Origin'];
      callback({ requestHeaders: details.requestHeaders });
    });

    // Block remote JS execution in a second way in case our <meta> tag approach
    // is compromised somehow https://www.electronjs.org/docs/tutorial/security
    // This CSP string should match the one in app/static/index.html
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      if (details.url.startsWith('devtools://')) {
        return callback(details);
      }
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src * mailspring:; script-src 'self' 'unsafe-inline' chrome-extension://react-developer-tools; style-src * 'unsafe-inline' mailspring:; img-src * data: mailspring: file:; object-src none; media-src mailspring:; manifest-src none;",
          ],
        },
      });
    });

    // eslint-disable-next-line
    const Application = require(path.join(options.resourcePath, 'src', 'browser', 'application'))
      .default;
    global.application = new Application();
    global.application.start(options);

    if (!options.specMode) {
      console.log(`App load time: ${Date.now() - global.shellStartTime}ms`);
    }
  });
};

start();
