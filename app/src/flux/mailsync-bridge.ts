import path from 'path';
import fs from 'fs';
import { ipcRenderer } from 'electron';
import { localized } from '../intl';
import _ from 'underscore';

import { Task } from './tasks/task';
import TaskQueue from './stores/task-queue';
import { IdentityStore } from './stores/identity-store';

import { Account } from './models/account';
import { AccountStore } from './stores/account-store';
import DatabaseStore from './stores/database-store';
import OnlineStatusStore from './stores/online-status-store';
import { DatabaseChangeRecord } from './stores/database-change-record';
import DatabaseObjectRegistry from '../registries/database-object-registry';
import { MailsyncProcess, MailsyncProcessExit } from '../mailsync-process';
import KeyManager from '../key-manager';
import * as Actions from './actions';
import * as Utils from './models/utils';
import { Model } from 'mailspring-exports';

const MAX_CRASH_HISTORY = 10;

const VERBOSE_UNTIL_KEY = 'core.sync.verboseUntil';
const BODY_SYNC_DAYS_KEY = 'core.sync.bodySyncDays';
// mailsync's own default and range for --body-sync-days; 0 keeps every body.
const BODY_SYNC_DAYS_DEFAULT = 90;
const BODY_SYNC_DAYS_MAX = 36500;
// How long the window must stay unchanged before the clients are relaunched with it.
export const BODY_SYNC_RESTART_DELAY = 2000;

// Model classes whose delta entries have already failed to inflate this session. The
// same defect repeats on every delta for that class, so it is reported to Sentry once.
const reportedInflationFailures = new Set<string>();

// Inflates one delta's model JSONs, dropping any entry that cannot be inflated (an
// unregistered `__cls`, a malformed row) so a single bad entry never aborts the rest of
// the batch; the delta stream has no retry, so an abort would silently desync the UI.
function convertDeltaModels(modelJSONs: any[], modelClass: string) {
  const models: Model[] = [];
  const rawJSONs: any[] = [];
  for (const json of modelJSONs) {
    try {
      const model = Utils.convertToModel(json);
      if (!model) {
        continue;
      }
      models.push(model);
      rawJSONs.push(json);
    } catch (err) {
      if (!reportedInflationFailures.has(modelClass)) {
        reportedInflationFailures.add(modelClass);
        AppEnv.reportError(err, { modelClass, json });
      }
      console.warn(`Skipping ${modelClass} delta entry that could not be inflated: ${err}`, json);
    }
  }
  return { models, rawJSONs };
}

export function isAuthFailureExit({ error }: Pick<MailsyncProcessExit, 'error'>) {
  return (
    `${error}`.includes('Response Code: 401') || // mailspring services
    `${error}`.includes('Response Code: 403') || // mailspring services
    `${error}`.includes('invalid_grant') || // Google
    `${error}`.includes('ErrorAuthentication') || // mailcore
    // The server's certificate is untrusted or changed since the user accepted it. Like a bad
    // password, retrying can't fix it: reconnecting shows the certificate for review.
    `${error}`.includes('ErrorCertificate')
  );
}

const AUTH_FAILURE_WINDOW = 30 * 60 * 1000;

type CrashTrackerAccount = { id: string; settings: Record<string, unknown>; authedAt?: unknown };

/*
This class keeps track of how often Mailsync workers crash. If a mailsync
worker exits more than 5 times in <5 minutes, or exits twice in 30 minutes because
it could not authenticate, we consider it "too many failures" and won't relaunch it until:

- the user restarts the app, clearing the history
- the user reconnects the account or changes its settings (updating password, etc.)
- the user explicitly says "Try Again" in the UI

Mailsync retries a rejected login for a couple of minutes before exiting
(LOGIN_REJECTED_RETRY_DELAYS), so authentication failures never reach 5 exits in
5 minutes, and each one already represents several rejections.
*/
export class CrashTracker {
  _timestamps: { [key: string]: number[] } = {};
  _authFailureTimestamps: { [key: string]: number[] } = {};
  _tooManyFailures: { [key: string]: boolean } = {};

  forgetCrashes(fullAccountJSON: CrashTrackerAccount) {
    const key = this._keyFor(fullAccountJSON);
    delete this._timestamps[key];
    delete this._authFailureTimestamps[key];
    delete this._tooManyFailures[key];
  }

  recordClientCrash(fullAccountJSON: CrashTrackerAccount, crash: MailsyncProcessExit) {
    console.log(`Sync worker exited.`, crash);

    this._appendCrashToHistory(fullAccountJSON, isAuthFailureExit(crash));

    // We now let crashpad do this, because Sentry was losing it's mind.
  }

  _keyFor({ id, settings, authedAt }: CrashTrackerAccount) {
    return JSON.stringify({ id, settings, authedAt });
  }

  _appendCrashToHistory(fullAccountJSON: CrashTrackerAccount, isAuthFailure: boolean) {
    const key = this._keyFor(fullAccountJSON);
    const now = Date.now();
    this._timestamps[key] = this._timestamps[key] || [];
    if (this._timestamps[key].unshift(now) > MAX_CRASH_HISTORY) {
      this._timestamps[key].length = MAX_CRASH_HISTORY;
    }
    if (isAuthFailure) {
      this._authFailureTimestamps[key] = (this._authFailureTimestamps[key] || [])
        .filter((at) => now - at < AUTH_FAILURE_WINDOW)
        .concat([now]);
    }

    // has the client crashed more than 5 times in the last 5 minutes, or failed to
    // authenticate twice in the last 30? If so, do not restart. We'll mark that the
    // account is not syncing.
    if (
      (this._timestamps[key].length >= 5 && now - this._timestamps[key][4] < 5 * 60 * 1000) ||
      (this._authFailureTimestamps[key] || []).length >= 2
    ) {
      this._tooManyFailures[key] = true;
    }
  }

  tooManyFailures(fullAccountJSON: CrashTrackerAccount) {
    const key = this._keyFor(fullAccountJSON);
    return this._tooManyFailures[key];
  }
}

export default class MailsyncBridge {
  _crashTracker = new CrashTracker();
  _clients: { [accountId: string]: MailsyncProcess } = {};
  _resettingAccountIds = new Set<string>();
  _bodySyncRestartTimer: ReturnType<typeof setTimeout> = null;
  _lastWait: number;

  constructor() {
    if (!AppEnv.isMainWindow() || AppEnv.inSpecMode()) {
      ipcRenderer.on('mailsync-bridge-message', this._onIncomingRebroadcastMessage);
      return;
    }

    ipcRenderer.on('run-calendar-sync', (_event, accountId?: string) =>
      this.sendSyncCalendarNow(accountId)
    );

    Actions.queueTask.listen(this._onQueueTask, this);
    Actions.queueTasks.listen(this._onQueueTasks, this);
    Actions.cancelTask.listen(this._onCancelTask, this);
    Actions.fetchBodies.listen(this._onFetchBodies, this);
    Actions.restartAccountSync.listen(this._onRestartAccountSync, this);

    AccountStore.listen(this.ensureClients, this);
    this._relaunchOnBodySyncDaysChange();

    AppEnv.onBeforeUnload(this._onBeforeUnload);
    AppEnv.onReadyToUnload(this._onReadyToUnload);

    process.nextTick(() => {
      this.ensureClients();
    });
  }

  // Public

  openLogs() {
    const { configDirPath } = AppEnv.getLoadSettings();
    const configDirItem = path.join(configDirPath, 'config.json');
    require('@electron/remote').shell.showItemInFolder(configDirItem); // eslint-disable-line
  }

  toggleVerboseLogging() {
    const { configDirPath } = AppEnv.getLoadSettings();
    let message = localized('Thank you for helping debug Mailspring. Mailspring will now restart.');
    let phrase = 'disabled';

    if (AppEnv.config.get(VERBOSE_UNTIL_KEY)) {
      AppEnv.config.set(VERBOSE_UNTIL_KEY, 0);
    } else {
      AppEnv.config.set(VERBOSE_UNTIL_KEY, Date.now() + 30 * 60 * 1000);
      phrase = 'enabled';
      message =
        `Verbose logging will be enabled for the next thirty minutes. This records ` +
        `all network traffic to your mail providers and will be quite slow. Restart Mailspring ` +
        `and wait for your problem to occur, and then submit mailsync-***.log files located ` +
        `in the directory: \n\n${configDirPath}.\n\nMailspring will now restart.`;
    }
    AppEnv.showErrorDialog({
      title: localized(`Verbose logging is now %@`, phrase),
      message,
    });
    require('@electron/remote').app.relaunch();
    require('@electron/remote').app.quit();
  }

  clients() {
    return this._clients;
  }

  ensureClients = _.throttle(async () => {
    const clientsWithoutAccounts = { ...this._clients };
    const keys = await KeyManager._getKeyHash();

    for (const acct of AccountStore.accounts()) {
      if (!this._clients[acct.id]) {
        // client for this account is missing, launch it!
        this._launchClient(acct, keys);
      } else {
        // client for this account exists
        delete clientsWithoutAccounts[acct.id];
      }
    }

    // Any clients left in the `clientsWithoutAccounts` after we looped
    // through and deleted one for each accountId are ones representing
    // deleted accounts.
    for (const client of Object.values(clientsWithoutAccounts)) {
      client.kill();
    }
  }, 100);

  // `account` arrives from the onboarding window, which may save it before this window's
  // AccountStore has reloaded, so it is used as given rather than looked up. An account whose
  // cache is being reset is skipped: the reset relaunches it with its saved settings when done.
  _onRestartAccountSync = async (account: Account) => {
    const keys = await KeyManager._getKeyHash();
    this._relaunchClient(account, keys);
  };

  _relaunchClient(account: Account, keys: { [key: string]: string }) {
    const running = this._clients[account.id];
    if (!running || this._resettingAccountIds.has(account.id)) {
      return;
    }
    this._launchClient(account, keys, { force: true });
    running.kill();
  }

  // mailsync reads the body sync window only at launch, so a change relaunches every running
  // client. A burst of changes (a control stepped through its values) relaunches each once,
  // with the last value.
  _relaunchOnBodySyncDaysChange() {
    return AppEnv.config.onDidChange(BODY_SYNC_DAYS_KEY, () => {
      clearTimeout(this._bodySyncRestartTimer);
      this._bodySyncRestartTimer = setTimeout(async () => {
        const keys = await KeyManager._getKeyHash();
        // The accounts are read after the keys, so one removed meanwhile is not relaunched.
        for (const account of AccountStore.accounts()) {
          this._relaunchClient(account, keys);
        }
      }, BODY_SYNC_RESTART_DELAY);
    });
  }

  async forceRelaunchClient(account: Account) {
    const keys = await KeyManager._getKeyHash();
    this._launchClient(account, keys, { force: true });
  }

  async tailClientLog(accountId: string) {
    let log = '';
    const logfile = `mailsync-${accountId}.log`;
    try {
      const logpath = path.join(AppEnv.getConfigDirPath(), logfile);
      const { size } = fs.statSync(logpath);
      const tailSize = Math.min(3000, size);
      const buffer = Buffer.alloc(tailSize);
      const fd = fs.openSync(logpath, 'r');
      fs.readSync(fd, buffer, 0, tailSize, size - tailSize);
      log = buffer.toString('utf-8');
      log = log.substr(log.indexOf('\n') + 1);
    } catch (logErr) {
      console.warn(`Could not append ${logfile} to mailsync exception report: ${logErr}`);
    }
    return log;
  }

  sendSyncMailNow() {
    console.warn('Sending `wake` to all mailsync workers...');
    for (const client of Object.values(this._clients)) {
      client.sendMessage({ type: 'wake-workers' });
    }
  }

  // Only the main window owns sync clients; other windows route through the
  // main process, which forwards `run-calendar-sync` to the main window.
  sendSyncCalendarNow(accountId?: string) {
    if (!AppEnv.isMainWindow()) {
      ipcRenderer.send('command', 'application:sync-calendar', accountId);
      return;
    }

    const clients = accountId
      ? [this._clients[accountId]].filter(Boolean)
      : Object.values(this._clients);

    for (const client of clients) {
      client.sendMessage({ type: 'sync-calendar' });
    }
  }

  sendMessageToAccount(accountId: string, json: Record<string, unknown>) {
    if (!this._clients[accountId]) {
      const { emailAddress } = AccountStore.accountForId(accountId) || { emailAddress: undefined };
      return AppEnv.showErrorDialog({
        title: localized(`Mailspring is unable to sync %@`, emailAddress),
        message: localized(
          `In order to perform actions on this mailbox, you need to resolve the sync issue. Visit Preferences > Accounts for more information.`
        ),
      });
    }
    this._clients[accountId].sendMessage(json);
  }

  isResettingCache(accountId: string) {
    return this._resettingAccountIds.has(accountId);
  }

  async resetCacheForAccount(account: Account, { silent }: { silent?: boolean } = {}) {
    // grab the existing client, if there is one
    const syncingClient = this._clients[account.id];

    // create a new client that will perform the reset
    const resetClient = new MailsyncProcess(this._getClientConfiguration());
    // Before the wait for the keychain, during which a second reset could start.
    this._resettingAccountIds.add(account.id);
    resetClient.account = (await KeyManager.insertAccountSecrets(account)).toJSON();
    resetClient.identity = IdentityStore.identity();

    // no-op - do not allow us to kill this client - we may be reseting the cache of an
    // account which does not exist anymore, but we don't want to interrupt this process
    resetClient.kill = () => {};

    this._clients[account.id] = resetClient;

    // kill the old client, ensureClients will be a no-op because the
    // client has already been replaced in our lookup table.
    if (syncingClient) {
      syncingClient.kill();
    }

    if (!silent) {
      AppEnv.showErrorDialog({
        title: localized(`Cleanup Started`),
        message: localized(
          `Mailspring is clearing its cache %@. Depending on the size of the mailbox, this may take a few seconds or a few minutes. An alert will appear when cleanup is complete.`,
          account.emailAddress
        ),
      });
    }

    try {
      const start = Date.now();

      await resetClient.resetCache();

      if (!silent) {
        AppEnv.showErrorDialog({
          title: localized(`Cleanup Complete`),
          message: localized(
            `Mailspring reset the local cache for %@ in %@ seconds. Your mailbox will now begin to sync again.`,
            account.emailAddress,
            Math.ceil((Date.now() - start) / 1000)
          ),
        });
      }
    } catch (error) {
      AppEnv.showErrorDialog({
        title: localized(`Cleanup Error`),
        message: localized(`Mailspring was unable to reset the local cache. %@`, error),
      });
    } finally {
      delete this._clients[account.id];
      // Before the action, whose listeners run at once and may call isResettingCache.
      this._resettingAccountIds.delete(account.id);
      Actions.mailsyncProcessExited(resetClient);
      process.nextTick(() => {
        this.ensureClients();
      });
    }
  }

  // Private

  _getClientConfiguration() {
    const { configDirPath, resourcePath } = AppEnv.getLoadSettings();
    const verboseUntil = AppEnv.config.get(VERBOSE_UNTIL_KEY) || 0;
    const verbose = verboseUntil && verboseUntil / 1 > Date.now();
    if (verbose) {
      console.warn(`Verbose mailsync logging is enabled until ${new Date(verboseUntil)}`);
    }
    // A value mailsync would refuse (a hand-edited config.json) would stop it from launching.
    const days = AppEnv.config.get(BODY_SYNC_DAYS_KEY);
    const bodySyncDays =
      Number.isInteger(days) && days >= 0 && days <= BODY_SYNC_DAYS_MAX
        ? days
        : BODY_SYNC_DAYS_DEFAULT;
    return { configDirPath, resourcePath, verbose, bodySyncDays };
  }

  async _launchClient(
    account: Account,
    keys: { [key: string]: string },
    { force }: { force?: boolean } = {}
  ) {
    const client = new MailsyncProcess(this._getClientConfiguration());
    this._clients[account.id] = client; // set this synchornously so we never spawn two

    const fullAccountJSON = (await KeyManager.insertAccountSecrets(account, keys)).toJSON();

    // Replaced while the secrets were read (restarts in quick succession): killing it did
    // nothing, as it had no process yet, so it must not start one that nothing tracks.
    if (this._clients[account.id] !== client) {
      return;
    }

    if (force) {
      this._crashTracker.forgetCrashes(fullAccountJSON);
    } else if (this._crashTracker.tooManyFailures(fullAccountJSON)) {
      delete this._clients[account.id];
      return;
    }

    client.account = fullAccountJSON;
    client.identity = IdentityStore.identity();
    client.sync();
    client.on('deltas', this._onIncomingMessages);
    client.on('close', ({ code, error, signal }: MailsyncProcessExit) => {
      // Also for a client already replaced (restart, reset, relaunch): it answers nothing more.
      Actions.mailsyncProcessExited(client);
      if (this._clients[account.id] !== client) {
        return;
      }

      delete this._clients[account.id];
      OnlineStatusStore.onSyncProcessExited(account.id);
      if (signal === 'SIGTERM') {
        return;
      }
      this._crashTracker.recordClientCrash(fullAccountJSON, { code, error, signal });

      if (this._crashTracker.tooManyFailures(fullAccountJSON)) {
        Actions.updateAccount(account.id, {
          syncState: isAuthFailureExit({ error })
            ? Account.SYNC_STATE_AUTH_FAILED
            : Account.SYNC_STATE_ERROR,
          syncError: { code, error, signal },
        });
      } else {
        this.ensureClients();
      }
    });

    if (fullAccountJSON.syncState !== Account.SYNC_STATE_OK) {
      // note: This call triggers ensureClients, and must go after this.clients[id] is set
      Actions.updateAccount(account.id, {
        syncState: Account.SYNC_STATE_OK,
        syncError: null,
      });
    }
  }

  _onQueueTask(task: Task) {
    if (!DatabaseObjectRegistry.isInRegistry(task.constructor.name)) {
      console.log(task);
      throw new Error(
        'You must queue a `Task` instance which is registred with the DatabaseObjectRegistry'
      );
    }
    if (!task.id) {
      console.log(task);
      throw new Error(
        'Tasks must have an ID prior to being queued. Check that your Task constructor is calling `super`'
      );
    }
    if (!task.accountId) {
      throw new Error(
        `Tasks must have an accountId. Check your instance of ${task.constructor.name}.`
      );
    }

    task.willBeQueued();

    task.status = 'local';
    (task as any).origin = new Error().stack.split('\n').slice(2).join('\n');

    this.sendMessageToAccount(task.accountId, { type: 'queue-task', task: task });
  }

  _onQueueTasks(tasks: Task[]) {
    if (!tasks || !tasks.length) {
      return;
    }
    for (const task of tasks) {
      this._onQueueTask(task);
    }
  }

  _onCancelTask(taskOrId: Task | string) {
    let task: Task;
    if (typeof taskOrId === 'string') {
      task = TaskQueue.queue().find((t) => t.id === taskOrId);
    } else {
      task = taskOrId;
    }
    if (task) {
      this.sendMessageToAccount(task.accountId, { type: 'cancel-task', taskId: task.id });
    }
  }

  _onIncomingMessages = (msgs: string[]) => {
    for (const msg of msgs) {
      if (msg.length === 0) {
        continue;
      }
      if (msg[0] !== '{') {
        if (!msg.startsWith('Waiting for')) {
          console.log(`Sync worker sent non-JSON formatted message: ${msg}`);
        }
        continue;
      }

      let json = null;
      try {
        json = JSON.parse(msg);
      } catch (err) {
        console.log(`Sync worker sent non-JSON formatted message: ${msg}. ${err}`);
        continue;
      }

      const { type, modelJSONs, modelClass } = json;
      if (!modelJSONs || !type || !modelClass) {
        console.log(`Sync worker sent a JSON formatted message with unexpected keys: ${msg}`);
        continue;
      }

      // Note: these deltas don't reflect a real model - we just stream in the process
      // state changes (online / offline) alongside the database changes.
      if (modelClass === 'ProcessState' && modelJSONs.length) {
        OnlineStatusStore.onSyncProcessStateReceived(modelJSONs[0]);
        continue;
      }
      if (modelClass === 'ProcessAccountSecretsUpdated' && modelJSONs.length) {
        KeyManager.extractAndStoreAccountSecrets(new Account(modelJSONs[0]));
        continue;
      }

      if (modelClass === 'ProcessIdentityRefreshNeeded') {
        IdentityStore.fetchIdentitySoon();
        continue;
      }
      if (modelClass === 'ProcessSearchResult') {
        modelJSONs.forEach((result) => Actions.remoteSearchResultReceived(result));
        continue;
      }

      // dispatch the message to other windows
      ipcRenderer.send('mailsync-bridge-rebroadcast-to-all', msg);

      const { models, rawJSONs } = convertDeltaModels(modelJSONs, modelClass);
      if (models.length === 0) {
        continue;
      }
      this._onIncomingChangeRecord(
        new DatabaseChangeRecord({
          type, // TODO BG move to "model" naming style, finding all uses might be tricky
          objectClass: modelClass,
          objects: models,
          objectsRawJSON: rawJSONs,
        })
      );
    }
  };

  _onIncomingChangeRecord = (record: DatabaseChangeRecord<Model>) => {
    // Allow observers of the database to handle this change
    DatabaseStore.trigger(record);

    // Run task success / error handlers if the task is now complete
    // Note: cannot use `record.objectClass` because of subclass names
    if (record.type === 'persist' && record.objects[0] instanceof Task) {
      for (const obj of record.objects) {
        const task = obj as Task;
        if (task.status !== 'complete') {
          continue;
        }
        if (task.error != null) {
          task.onError(task.error);
        } else {
          task.onSuccess();
        }
      }
    }
  };

  _onIncomingRebroadcastMessage = (event: Electron.IpcRendererEvent, msg: string) => {
    const { type, modelJSONs, modelClass } = JSON.parse(msg);
    const { models, rawJSONs } = convertDeltaModels(modelJSONs, modelClass);
    if (models.length === 0) {
      return;
    }
    DatabaseStore.trigger(
      new DatabaseChangeRecord({
        type,
        objectClass: modelClass,
        objects: models,
        objectsRawJSON: rawJSONs,
      })
    );
  };

  _onFetchBodies(messages: { id: string; accountId: string }[]) {
    const byAccountId: { [accountId: string]: string[] } = {};
    for (const msg of messages) {
      byAccountId[msg.accountId] = byAccountId[msg.accountId] || [];
      byAccountId[msg.accountId].push(msg.id);
    }
    for (const accountId of Object.keys(byAccountId)) {
      this.sendMessageToAccount(accountId, { type: 'need-bodies', ids: byAccountId[accountId] });
    }
  }

  _onBeforeUnload = (readyToUnload: () => void) => {
    // If other windows are open, delay the closing of the main window
    // by 400ms the first time beforeUnload is called so other windows
    // ave a chance to save drafts before we kill the workers.
    if (
      require('@electron/remote').getGlobal('application').windowManager.getOpenWindowCount() <= 1
    ) {
      return true;
    }
    if (this._lastWait && Date.now() - this._lastWait < 2000) {
      return true;
    }
    this._lastWait = Date.now();
    setTimeout(readyToUnload, 400);
    return false;
  };

  _onReadyToUnload = () => {
    clearTimeout(this._bodySyncRestartTimer);
    for (const client of Object.values(this._clients)) {
      client.kill();
    }
    this._clients = {};
  };
}
