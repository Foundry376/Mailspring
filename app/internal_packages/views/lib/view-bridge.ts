import _ from 'underscore';
import { z } from 'zod';
import {
  Rx,
  AccountStore,
  CategoryStore,
  DatabaseStore,
  LocalModelStore,
  Message,
  Thread,
} from 'mailspring-exports';
import { audited } from '../../../src/services/mail-access/audit';
import { currentThemeTokens, onThemeChange } from './theme-tokens';
import { ViewError } from './bridge/errors';
import { CREDENTIAL_HANDLERS } from './bridge/credentials';
import ThreadListContextMenu from '../../thread-list/lib/thread-list-context-menu';
import { ViewGrant, grantForView, requirePermission } from './bridge/grant';
import {
  BridgeContext,
  Handler,
  HANDLERS,
  LIMITS,
  listAccounts,
  loadThreads,
  mailQuery,
  messagesFindQuery,
  messagesPage,
  parse,
  parseGroupBy,
  threadsFindQuery,
  threadsPage,
} from './bridge/handlers';
import { countMessages } from './bridge/counts';
import {
  eventQuery,
  eventsForExtraction,
  freeBusy,
  parseRange,
  serializeEvents,
} from './bridge/events';
import { calendarsQuery, listCalendars } from './bridge/calendar';
import {
  ExtractJob,
  Schema,
  cancelJobsForView,
  runEventExtractJob,
  runExtractJob,
  setViewVisible,
  validateSchema,
} from './bridge/extract';
import { fillThreadSnippets } from './bridge/serializers';
import { generationHandlers } from './bridge/generate';
import { modelStatusForViews } from './local-model/view-status';
import { HOST_HANDLERS_IN_MOCK, MockSource } from './mock/mock-bridge';

// Channel names shared with runtime/bridge.preload.js.
export const CALL_CHANNEL = 'mailspring-view:call';
export const REPLY_CHANNEL = 'mailspring-view:reply';
export const EVENT_CHANNEL = 'mailspring-view:event';
export const HELLO_CHANNEL = 'mailspring-view:hello';

const MAX_SUBSCRIPTIONS = 16;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_REQUEST_BYTES = 1024 * 1024;
// Token bucket per View: sustained calls per second, and the burst a page load may need.
const CALLS_PER_SECOND = 200;
const CALL_BURST = 400;
const WARN_INTERVAL_MS = 60 * 1000;
const SUBSCRIPTION_THROTTLE_MS = 250;
// After a print dialog closes, a View can't open another for this long, so a View that calls
// ui.print in a loop can't trap the user in back-to-back system dialogs.
const PRINT_COOLDOWN_MS = 1000;
// Each ui.compose or ui.reply opens a composer window and saves a draft that syncs to the
// server, so a View that calls them in a loop could bury the user in windows and drafts.
const COMPOSE_COOLDOWN_MS = 2000;
// Counts re-run a GROUP BY over every matching message, so they wait for a burst of sync
// changes to settle before refreshing.
const COUNTS_DEBOUNCE_MS = 2000;

interface Subscription {
  dispose: () => void;
  /** The latest snapshot withheld while the View is hidden. */
  pending?: any;
}

export interface ViewBridgeOptions {
  /** Extra methods merged over the built-ins, e.g. `ui.setHeight` for sidebar Views. */
  handlers?: { [method: string]: Handler };
  /** Where the View sits, for the theme there. */
  container?: HTMLElement;
  /**
   * Told about every call that fails, for the View's diagnostics. `method` is null when the View
   * called a method that doesn't exist, so a made-up name never reaches a record.
   */
  onCallError?: (
    method: string | null,
    error: { code: string; message: string; permission?: string }
  ) => void;
  /**
   * Renders the View from mock data: every data method answers from `mock` instead of the
   * user's mail, and of `handlers` only the ones in HOST_HANDLERS_IN_MOCK are kept.
   */
  mock?: MockSource;
}

function sizeChecked(payload: any) {
  if (JSON.stringify(payload).length > MAX_RESPONSE_BYTES) {
    throw new ViewError(
      'limit',
      'This response is larger than 4 MB. Lower the limit or request fewer ids.'
    );
  }
  return payload;
}

/**
 * Host side of one View's bridge. Receives calls from the guest's preload over the
 * webview's `ipc-message` event, dispatches them to the method table (bridge/handlers.ts
 * plus the stateful methods below), and replies or pushes events with `webview.send`.
 * Disposing it tears down every subscription and extraction job the View started.
 */
export class ViewBridge {
  grant: ViewGrant;
  private webview: Electron.WebviewTag;
  private options: ViewBridgeOptions;
  // Incremented whenever the guest starts a new page. Async work started by an older page
  // checks it before registering anything, so nothing outlives the page that asked for it.
  private generation = 0;
  // The nonce the guest's preload announced for its current document. Calls carrying any
  // other nonce come from a page that is being torn down and are ignored.
  private page: string | null = null;
  private ctx: BridgeContext;
  private handlers: { [method: string]: Handler };
  private subscriptions = new Map<string, Subscription>();
  private jobs = new Map<string, ExtractJob>();
  private visible = true;
  private callTokens = CALL_BURST;
  private callTokensAt = Date.now();
  private lastWarnAt = new Map<string, number>();
  private unlistenTheme: () => void;
  private printing = false;
  private printedAt = 0;
  private composedAt = 0;

  constructor(viewId: string, webview: Electron.WebviewTag, options: ViewBridgeOptions = {}) {
    this.webview = webview;
    this.options = options;
    this.grant = options.mock ? options.mock.grant : grantForView(viewId);
    this.ctx = {
      viewId,
      grant: this.grant,
      emit: (event, payload) => this.emit(event, payload),
    };
    this.handlers = options.mock
      ? this.mockHandlers(options.mock)
      : {
          ...HANDLERS,
          ...CREDENTIAL_HANDLERS,
          ...this.statefulHandlers(),
          ...generationHandlers({
            grant: () => this.grant,
            generation: () => this.generation,
            visible: () => this.visible,
            jobs: this.jobs,
          }),
          ...(options.handlers || {}),
        };
    webview.addEventListener('ipc-message', this.onIPCMessage);
    this.unlistenTheme =
      options.mock && options.mock.theme
        ? () => {}
        : onThemeChange(() => this.emit('theme', this.theme()), options.container);
  }

  private theme() {
    return currentThemeTokens(this.options.container);
  }

  private mockHandlers(mock: MockSource) {
    const kept = {};
    for (const method of HOST_HANDLERS_IN_MOCK) {
      if (this.options.handlers && this.options.handlers[method]) {
        kept[method] = this.options.handlers[method];
      }
    }
    return { ...mock.handlers(), ...kept };
  }

  dispose() {
    this.webview.removeEventListener('ipc-message', this.onIPCMessage);
    this.unlistenTheme();
    this.dropPageState();
    this.reportVisible(true);
  }

  /**
   * Called when the guest starts loading a new page (reload, hot reload, or a new revision).
   * Everything the previous page started is torn down before the new page can call in, so
   * the runtime's subscription and job ids only need to be unique within one page. The grant
   * is re-read because a new revision may declare different permissions.
   */
  resetPage() {
    this.dropPageState();
    this.page = null;
    this.visible = true;
    this.reportVisible(true);
    this.callTokens = CALL_BURST;
    this.callTokensAt = Date.now();
    if (!this.options.mock) {
      this.grant = grantForView(this.ctx.viewId);
      this.ctx.grant = this.grant;
    }
  }

  private dropPageState() {
    this.generation += 1;
    if (this.options.mock) this.options.mock.resetPage();
    for (const sub of this.subscriptions.values()) sub.dispose();
    this.subscriptions.clear();
    for (const job of this.jobs.values()) job.cancelled = true;
    this.jobs.clear();
    if (this.options.mock) return;
    cancelJobsForView(this.ctx.viewId).catch(() => {
      // The extraction service may not be running; there is nothing queued to drop then.
    });
  }

  // Visibility orders the extraction queue for the View's real jobs, which a mock render of
  // the same View must not reorder or cancel.
  private reportVisible(visible: boolean) {
    if (!this.options.mock) setViewVisible(this.ctx.viewId, visible);
  }

  /**
   * Pushes an event to the View. Emitting `visibility` also pauses subscription pushes while
   * the View is hidden and sends each subscription's latest snapshot when it reappears.
   */
  emit(event: string, payload: any) {
    if (event === 'visibility') this.setVisible(!!(payload && payload.visible));
    this.send(EVENT_CHANNEL, { event, payload });
  }

  private setVisible(visible: boolean) {
    if (visible === this.visible) return;
    this.visible = visible;
    this.reportVisible(visible);
    if (!visible) return;
    for (const sub of this.subscriptions.values()) {
      if (sub.pending !== undefined) {
        this.send(EVENT_CHANNEL, { event: 'subscription', payload: sub.pending });
        sub.pending = undefined;
      }
    }
  }

  private send(channel: string, payload: any) {
    try {
      this.webview.send(channel, payload);
    } catch {
      // The guest is gone or navigating; its subscriptions are torn down in dispose().
    }
  }

  private pushSnapshot(subId: string, data: any, hasMore?: boolean) {
    const sub = this.subscriptions.get(subId);
    if (!sub) return;
    let payload: any;
    try {
      payload = sizeChecked({ subId, data, hasMore: !!hasMore });
    } catch (err) {
      this.emit('subscription.error', { subId, error: err.toJSON() });
      return;
    }
    if (this.visible) {
      this.send(EVENT_CHANNEL, { event: 'subscription', payload });
    } else {
      sub.pending = payload;
    }
  }

  // ── Subscriptions ─────────────────────────────────────────────────────────

  private observableFor(
    kind: string,
    params: any
  ): Rx.Observable<{ data: any; hasMore?: boolean }> {
    const { grant } = this;
    switch (kind) {
      case 'threads': {
        const q = mailQuery(grant, 'threads', params.query);
        return Rx.Observable.fromQuery(threadsFindQuery(grant, q)).flatMapLatest(
          (threads: Thread[]) => {
            const { items, hasMore } = threadsPage(grant, q, threads);
            return Rx.Observable.fromPromise(
              fillThreadSnippets(items).then(() => ({ data: items, hasMore }))
            );
          }
        );
      }
      case 'messages': {
        const q = mailQuery(grant, 'messages', params.query);
        return Rx.Observable.fromQuery(messagesFindQuery(grant, q)).map((messages: Message[]) => {
          const { items, hasMore } = messagesPage(grant, q, messages);
          return { data: items, hasMore };
        });
      }
      case 'counts': {
        const q = mailQuery(grant, 'messages', params.query);
        const dims = parseGroupBy(params.groupBy);
        const changes = Rx.Observable.create((observer) =>
          Rx.Disposable.create(
            DatabaseStore.listen((change) => {
              if (change && ['Message', 'Thread'].includes(change.objectClass)) {
                observer.onNext(null);
              }
            })
          )
        ).debounce(COUNTS_DEBOUNCE_MS);
        return Rx.Observable.just(null)
          .merge(changes)
          .flatMapLatest(() => Rx.Observable.fromPromise(countMessages(grant, q, dims)))
          .map((rows) => ({ data: rows }));
      }
      case 'events': {
        requirePermission(grant, 'calendar.read');
        const range = parseRange(params);
        return Rx.Observable.combineLatest(
          Rx.Observable.fromQuery(eventQuery(range)),
          Rx.Observable.fromQuery(calendarsQuery()),
          (events, calendars) => ({ data: serializeEvents(grant, events, calendars, range) })
        );
      }
      case 'freeBusy': {
        requirePermission(grant, 'calendar.read');
        const range = parseRange({ ...params, includeDeclined: false });
        return Rx.Observable.combineLatest(
          Rx.Observable.fromQuery(eventQuery(range)),
          Rx.Observable.fromQuery(calendarsQuery()),
          (events, calendars) => ({
            data: freeBusy(serializeEvents(grant, events, calendars, range), range),
          })
        );
      }
      case 'calendars': {
        requirePermission(grant, 'calendar.read');
        return Rx.Observable.fromQuery(calendarsQuery()).map((calendars) => ({
          data: listCalendars(grant, calendars),
        }));
      }
      case 'accounts': {
        return Rx.Observable.fromStore<any>(AccountStore)
          .merge(Rx.Observable.fromStore<any>(CategoryStore))
          .map(() => ({ data: listAccounts(grant) }));
      }
      default:
        throw new ViewError('invalid', `Unknown subscription kind "${kind}".`);
    }
  }

  private statefulHandlers(): { [method: string]: Handler } {
    return {
      subscribe: (ctx, params) => {
        const { subId, kind } = parse(
          z.object({ subId: z.string().min(1), kind: z.string() }),
          params
        );
        // A page reusing an id replaces its own subscription; ids from earlier pages are
        // already gone (resetPage).
        const existing = this.subscriptions.get(subId);
        if (existing) {
          existing.dispose();
          this.subscriptions.delete(subId);
        }
        if (this.subscriptions.size >= MAX_SUBSCRIPTIONS) {
          throw new ViewError(
            'limit',
            `A View can hold at most ${MAX_SUBSCRIPTIONS} subscriptions.`
          );
        }
        const observable = this.observableFor(kind, params.params || {});
        const push = _.throttle(
          ({ data, hasMore }) => this.pushSnapshot(subId, data, hasMore),
          SUBSCRIPTION_THROTTLE_MS
        );
        // Registered before subscribing: a query the pool already runs (e.g. the same range
        // for events and freeBusy) replays its last result synchronously inside subscribe(),
        // and pushSnapshot drops snapshots for ids it doesn't know yet.
        let disposable: Rx.IDisposable | null = null;
        this.subscriptions.set(subId, {
          dispose: () => {
            push.cancel();
            if (disposable) disposable.dispose();
          },
        });
        try {
          disposable = observable.subscribe(push, (err) => {
            this.emit('subscription.error', {
              subId,
              error: { code: 'internal', message: err.message },
            });
          });
        } catch (err) {
          this.subscriptions.delete(subId);
          throw err;
        }
        return { subId };
      },

      unsubscribe: (ctx, { subId }) => {
        const sub = this.subscriptions.get(subId);
        if (sub) {
          sub.dispose();
          this.subscriptions.delete(subId);
        }
        return {};
      },

      'ai.extract': async (ctx, params) => {
        const { jobId, schema, ids, query, events, instructions } = parse(
          z.object({
            jobId: z.string().min(1),
            schema: z.any(),
            ids: z.array(z.string()).optional(),
            query: z.any().optional(),
            events: z.any().optional(),
            instructions: z.string().max(2000).optional(),
          }),
          params
        );
        requirePermission(this.grant, 'ai');
        requirePermission(this.grant, events !== undefined ? 'calendar.read' : 'mail.bodies');
        let validSchema;
        try {
          validSchema = validateSchema(schema);
        } catch (err) {
          throw new ViewError('invalid', err.message);
        }
        const generation = this.generation;
        if (events !== undefined) {
          return this.startEventExtract(jobId, events, validSchema, instructions, generation);
        }
        let targetIds = ids;
        if (!targetIds) {
          if (query === undefined) throw new ViewError('invalid', 'Pass ids or query.');
          const q = mailQuery(this.grant, 'messages', query);
          const messages = await messagesFindQuery(this.grant, q);
          targetIds = messagesPage(this.grant, q, messages).items.map((m) => m.id);
        }
        const job: ExtractJob = { cancelled: false };
        if (generation !== this.generation) return { jobId, total: 0 };
        this.jobs.set(jobId, job);
        runExtractJob(
          this.grant,
          targetIds,
          validSchema,
          job,
          (progress) => {
            if (job.cancelled) return;
            this.emit('ai.progress', {
              jobId,
              ...progress,
              ...modelStatusForViews(LocalModelStore.status()),
            });
            if (progress.status !== 'running') this.jobs.delete(jobId);
          },
          { instructions }
        ).catch((err) => {
          this.jobs.delete(jobId);
          this.emit('ai.progress', {
            jobId,
            results: [],
            processed: 0,
            total: targetIds.length,
            status: 'error',
            error: { code: 'internal', message: err.message },
          });
        });
        return { jobId, total: Math.min(targetIds.length, 2000) };
      },

      'ai.cancel': (ctx, { jobId }) => {
        const job = this.jobs.get(jobId);
        if (job) job.cancelled = true;
        this.jobs.delete(jobId);
        return {};
      },

      'theme.get': () => this.theme(),

      // Opens the system print dialog for the View's page. The View lays itself out for paper
      // with print CSS (`@page`, Tailwind's `print:`); `landscape` presets the orientation.
      'ui.print': async (ctx, params) => {
        const { landscape } = parse(z.object({ landscape: z.boolean().optional() }), params);
        if (this.printing || Date.now() - this.printedAt < PRINT_COOLDOWN_MS) {
          throw new ViewError('limit', 'A print dialog was just open. Try again in a moment.');
        }
        this.printing = true;
        try {
          await this.webview.print({ landscape: !!landscape, printBackground: true });
        } finally {
          this.printing = false;
          this.printedAt = Date.now();
        }
        return {};
      },

      'ui.compose': (ctx, params) =>
        this.composeAfterCooldown(() => HANDLERS['ui.compose'](ctx, params)),
      'ui.reply': (ctx, params) =>
        this.composeAfterCooldown(() => HANDLERS['ui.reply'](ctx, params)),

      // Keystrokes go to whichever WebContents has focus, so while the guest keeps it the
      // keymaps never see Escape or other shortcuts aimed at the thread. Only the root sheet
      // goes inert (and drops focus) when a sheet is pushed, and a page View is not the root.
      'ui.showThread': async (ctx, params) => {
        const result = await HANDLERS['ui.showThread'](ctx, params);
        this.webview.blur();
        return result;
      },

      'ui.threadMenu': async (ctx, params) => {
        const { threadIds, anchor } = parse(
          z.object({
            threadIds: z.array(z.string()).min(1).max(LIMITS.ids),
            anchor: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
          }),
          params
        );
        const generation = this.generation;
        const threads = await loadThreads(this.grant, threadIds);
        if (generation !== this.generation) return {};
        new ThreadListContextMenu({
          threadIds,
          accountIds: [...new Set(threads.map((t) => t.accountId))],
          source: 'Context Menu: View',
        }).displayMenu(anchor ? this.windowPoint(anchor) : undefined);
        return {};
      },
    };
  }

  private async composeAfterCooldown(open: () => any) {
    if (Date.now() - this.composedAt < COMPOSE_COOLDOWN_MS) {
      throw new ViewError('limit', 'A composer was just opened. Try again in a moment.');
    }
    this.composedAt = Date.now();
    return open();
  }

  private async startEventExtract(
    jobId: string,
    rangeParams: any,
    schema: Schema,
    instructions: string | undefined,
    generation: number
  ) {
    const params = rangeParams || {};
    const only = Array.isArray(params.eventIds) ? new Set(params.eventIds) : null;
    const events = (await eventsForExtraction(this.grant, parseRange(params))).filter(
      (e) => !only || only.has(e.eventId)
    );
    if (generation !== this.generation) return { jobId, total: 0 };
    const job: ExtractJob = { cancelled: false };
    this.jobs.set(jobId, job);
    runEventExtractJob(
      this.grant,
      events,
      schema,
      job,
      (progress) => {
        if (job.cancelled) return;
        this.emit('ai.progress', {
          jobId,
          ...progress,
          ...modelStatusForViews(LocalModelStore.status()),
        });
        if (progress.status !== 'running') this.jobs.delete(jobId);
      },
      { instructions }
    ).catch((err) => {
      this.jobs.delete(jobId);
      this.emit('ai.progress', {
        jobId,
        results: [],
        processed: 0,
        total: events.length,
        status: 'error',
        error: { code: 'internal', message: err.message },
      });
    });
    return { jobId, total: events.length };
  }

  /**
   * Converts a point in the guest's CSS pixels to the window coordinates Menu.popup takes,
   * clamped to the webview so a View can't place a menu elsewhere in the window. The guest
   * and the host each have their own zoom (the host's is the interface zoom).
   */
  private windowPoint({ x, y }: { x: number; y: number }) {
    const rect = this.webview.getBoundingClientRect();
    const hostZoom = require('electron').webFrame.getZoomFactor();
    const guestZoom = this.webview.getZoomFactor();
    const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max);
    return {
      x: (rect.left + clamp((x * guestZoom) / hostZoom, rect.width)) * hostZoom,
      y: (rect.top + clamp((y * guestZoom) / hostZoom, rect.height)) * hostZoom,
    };
  }

  // ── Dispatch ──────────────────────────────────────────────────────────────

  private takeCallToken() {
    const now = Date.now();
    this.callTokens = Math.min(
      CALL_BURST,
      this.callTokens + ((now - this.callTokensAt) / 1000) * CALLS_PER_SECOND
    );
    this.callTokensAt = now;
    if (this.callTokens < 1) return false;
    this.callTokens -= 1;
    return true;
  }

  // Failures here are usually caused by what the View sent, so they go to the console (once a
  // minute per method) rather than to Sentry, where a looping View could flood the project.
  private warn(method: string, err: Error) {
    const now = Date.now();
    if (now - (this.lastWarnAt.get(method) || 0) < WARN_INTERVAL_MS) return;
    this.lastWarnAt.set(method, now);
    console.warn(`View ${this.ctx.viewId}: ${method} failed`, err);
  }

  private onIPCMessage = async (event: Electron.IpcMessageEvent) => {
    if (event.channel === HELLO_CHANNEL) {
      // The preload's first message on every document. Nothing the new page asked for can
      // exist yet, so anything still registered belongs to the page it replaces.
      const { page } = event.args[0] || ({} as any);
      if (typeof page !== 'string' || page === this.page) return;
      if (this.page !== null) this.dropPageState();
      this.page = page;
      return;
    }
    if (event.channel !== CALL_CHANNEL) return;
    const { page, id, method, params } = event.args[0] || ({} as any);
    // Calls from a document that is being replaced get no reply: it would arrive at the new
    // document, whose preload ignores replies stamped with another page's nonce anyway.
    if (page !== this.page) return;
    const generation = this.generation;
    const reply = (payload: any) => {
      if (generation === this.generation) this.send(REPLY_CHANNEL, { page, ...payload });
    };
    try {
      if (!this.takeCallToken()) {
        throw new ViewError('limit', 'Too many bridge calls. Slow down and retry.');
      }
      if ((JSON.stringify(params) || '').length > MAX_REQUEST_BYTES) {
        throw new ViewError('limit', 'Bridge calls are limited to 1 MB of parameters.');
      }
      const handler =
        typeof method === 'string' && Object.prototype.hasOwnProperty.call(this.handlers, method)
          ? this.handlers[method]
          : null;
      if (!handler) throw new ViewError('invalid', `${method} is not a bridge method.`);
      const run = () => Promise.resolve(handler(this.ctx, params || {}));
      // Subscription bookkeeping and theme reads are too frequent to be useful in the log.
      const result =
        this.options.mock ||
        method === 'unsubscribe' ||
        method === 'theme.get' ||
        method === 'ui.setHeight' ||
        method === 'view.diagnostic' ||
        // Audited inside the handler, without the URL's query string.
        method === 'credentials.fetch'
          ? await run()
          : await audited(`view:${this.ctx.viewId}`, method, params, run);
      reply({ id, result: sizeChecked(result === undefined ? null : result) });
    } catch (err) {
      if (!(err instanceof ViewError)) this.warn(String(method), err);
      const error =
        err instanceof ViewError ? err.toJSON() : { code: 'internal', message: err.message };
      if (this.options.onCallError && generation === this.generation) {
        const known =
          typeof method === 'string' && Object.prototype.hasOwnProperty.call(this.handlers, method);
        this.options.onCallError(known ? method : null, error);
      }
      reply({ id, error });
    }
  };
}
