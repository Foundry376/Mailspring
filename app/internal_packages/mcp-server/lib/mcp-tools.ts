import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  McpServer,
  RegisteredTool,
  ResourceTemplate,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  Account,
  AccountStore,
  AttachmentStore,
  Calendar,
  CalendarUtils,
  CategoryStore,
  DatabaseStore,
  DestroyEventTask,
  Thread,
  Message,
  Contact,
  Event,
  FeatureUsageStore,
  File,
  Folder,
  ICSEventHelpers,
  Label,
  DraftFactory,
  DraftStore,
  SyncbackDraftTask,
  SendDraftTask,
  SyncbackMetadataTask,
  SyncbackEventTask,
  SendActionsStore,
  SignatureStore,
  ChangeStarredTask,
  ChangeLabelsTask,
  ChangeFolderTask,
  McpToolContext,
  McpToolDefinition,
  McpToolRegistry,
  SyncbackCategoryTask,
  TaskFactory,
  TaskQueue,
  Actions,
  SanitizeTransformer,
  InlineStyleTransformer,
  imapUtf7,
  SearchQueryParser,
  Utils,
} from 'mailspring-exports';
import { MetadataComposerToggleButton } from 'mailspring-component-kit';
import {
  AccessCategory,
  checkAccessLevel,
  checkAccountAccess,
  checkFolderAccess,
  isAccountAllowed,
  isFolderAllowed,
  isThreadAllowed,
  isMessageAllowed,
  allowedMessages,
  isMessageVisible,
  getAllowedAccountIds,
  assertThreadsAllowed,
  mcpGrant,
} from './mcp-access-control';
import {
  serializeFile,
  serializeThreadSummary,
  serializeThreadDetail,
  serializeMessageDetail,
  serializeCalendar,
  serializeEventOccurrence,
} from './mcp-serializers';
import {
  EventOccurrence,
  occurrenceForId,
  occurrenceForRecurrenceId,
  occurrencesForEvents,
  occurrenceSlot,
  occurrenceStartUnix,
  occurrenceTimes,
} from '../../main-calendar/lib/core/calendar-data-source';
import { queueNewCalendarEvent } from '../../main-calendar/lib/core/calendar-helpers';
import { ENABLED_METADATA as OPEN_TRACKING_ENABLED } from '../../open-tracking/lib/open-tracking-constants';
import { ENABLED_METADATA as LINK_TRACKING_ENABLED } from '../../link-tracking/lib/link-tracking-constants';
import { removeTrackingPixels } from '../../remove-tracking-pixels/lib/main';
import {
  deleteOccurrences,
  EventPropertyEdit,
  modifyEventChange,
  seriesMaster,
} from '../../main-calendar/lib/core/recurring-event-actions';
import {
  type AuditEntry,
  addAuditEntry,
  audited,
  clearAuditLog,
  getAuditLog,
  onAuditLogChanged,
} from '../../../src/services/mail-access/audit';
import {
  MAX_DRAFT_ATTACHMENT_BYTES,
  totalAttachmentBytes,
} from '../../../src/flux/stores/attachment-store';
import { threadQuery } from '../../../src/services/mail-access/queries';
import {
  FilterError,
  filterNamesTrashOrSpam,
  validateFilter,
} from '../../../src/services/mail-access/filter';
import { countMessages, DIMS } from '../../../src/services/mail-access/counts';
import { applySignature, currentSignature } from '../../../src/services/draft-signature';
import { currentIdentity } from '../../../src/services/mail-access/identity';
import { wrapPlaintext } from '../../../src/components/composer-editor/plaintext';
import { fetchMissingBodies } from '../../../src/services/mail-access/bodies';
import { searchMailServers } from '../../../src/services/search/server-search';
import { excludingTrashAndSpam } from '../../../src/services/search/trash-and-spam';

const BODY_FETCH_NOTE =
  "A body that hasn't been downloaded from the mail server yet (common for older mail) is " +
  'fetched first, which can take several seconds; one that still could not be fetched is ' +
  'returned as null with `bodyDownloaded: false`.';

// A server can take 10 s or more to answer (Yahoo, live 2026-10-25).
const SERVER_SEARCH_TIMEOUT_MS = 15 * 1000;

/**
 * Runs `query` on each account's mail server as the search bar does, which downloads the bodies
 * of older matching mail so the local query can match them. Resolves once every server is done
 * or SERVER_SEARCH_TIMEOUT_MS has passed, with notes on the accounts it didn't fully search. A
 * server still searching then goes on downloading bodies for later searches to find.
 */
async function searchMailServersFirst(query: string, accountIds: string[]) {
  let ast;
  try {
    ast = SearchQueryParser.parse(query);
  } catch {
    return [];
  }
  const search = searchMailServers(ast, accountIds);
  let timer: NodeJS.Timeout;
  const timeout = new Promise((resolve) => (timer = setTimeout(resolve, SERVER_SEARCH_TIMEOUT_MS)));
  await Promise.race([search.done, timeout]);
  clearTimeout(timer);
  search.detach();
  const results = await search.done;

  const notes: string[] = [];
  for (const accountId of accountIds) {
    const label = AccountStore.accountForId(accountId)?.emailAddress || accountId;
    const result = results.find((r) => r.accountId === accountId);
    if (result?.status === 'skipped') {
      notes.push(`${label}: the mail server could not be searched, so only stored mail was.`);
    } else if (result?.status === 'detached') {
      notes.push(
        `${label}: the mail server is still searching, so older mail may show up in later searches.`
      );
    } else if (!result || result.status !== 'done' || result.error) {
      notes.push(`${label}: the mail server search did not finish, so older mail may be missing.`);
    }
    // A folder MCP may not see goes unnamed, as its threads go unlisted.
    const folders = (result?.errors || [])
      .filter(({ folderId }) => isFolderAllowed(accountId, folderId))
      .map(({ folderId }) => CategoryStore.byId(accountId, folderId)?.displayName || folderId);
    if (folders.length) {
      notes.push(
        `${label}: some folders could not be searched on the server: ${folders.join(', ')}.`
      );
    }
  }
  return notes;
}

const FILTER_DESCRIPTION =
  'Structured JSON filter, an alternative to `query` that avoids search-syntax parsing. Each ' +
  'object has exactly one key. Combinators: {and:[...]}, {or:[...]}, {not:{...}}. Message ' +
  'fields (a thread matches if any of its messages does): {from: addr|addr[]}, {to: ...} ' +
  '(to/cc/bcc), {participant: ...}, {direction:"sent"|"received"}, {hasAttachment:bool}, ' +
  '{listUnsubscribe:bool}. Thread fields: {in: role|folderId|name} (roles: inbox, sent, ' +
  'drafts, trash, spam, archive, all), {text:"words"} (full-text, every word must appear, ' +
  'stemmed), {subject:"substring"}, {unread:bool}, {starred:bool}, {account:id}, ' +
  '{date:{after?:ISO, before?:ISO}}, {search:"search-bar syntax"}. An addr is a full address ' +
  '("a@b.com") or a domain ("uber.com", matching subdomains too). Example: ' +
  '{and:[{from:["uber.com","lyft.com"]},{date:{after:"2026-01-01"}}]}';

// Plugin IDs used by the built-in open-tracking and link-tracking packages
// (see app/internal_packages/open-tracking/package.json and link-tracking/package.json).
const OPEN_TRACKING_ID = 'open-tracking';
const LINK_TRACKING_ID = 'link-tracking';

// Plugin ID used by the built-in send-later package
// (see app/internal_packages/send-later/package.json).
const SEND_LATER_ID = 'send-later';

interface SendLaterMetadata {
  expiration?: Date;
  actionKey?: string;
  isUndoSend?: boolean;
}

interface OpenTrackingMetadata {
  uid: string;
  open_count: number;
  open_data: { recipient: string; timestamp: number }[];
}

interface LinkTrackingMetadata {
  uid: string;
  links: {
    url: string;
    redirect_url: string;
    click_count: number;
    click_data: { recipient: string; timestamp: number }[];
  }[];
}

function messageTrackingSummary(message: Message) {
  const openMeta = message.metadataForPluginId(OPEN_TRACKING_ID) as OpenTrackingMetadata | null;
  const linkMeta = message.metadataForPluginId(LINK_TRACKING_ID) as LinkTrackingMetadata | null;

  const opens = openMeta
    ? {
        count: openMeta.open_count || 0,
        events: (openMeta.open_data || []).map((o) => ({
          recipient: o.recipient,
          timestamp: o.timestamp,
        })),
      }
    : null;

  const links = linkMeta
    ? {
        links: (linkMeta.links || []).map((l) => ({
          url: l.url,
          clickCount: l.click_count || 0,
          events: (l.click_data || []).map((c) => ({
            recipient: c.recipient,
            timestamp: c.timestamp,
          })),
        })),
      }
    : null;

  return { opens, links };
}

// ── Attachment viewing (get_attachment) ──────────────────────────────────

// Upper bound on attachment bytes returned inline (as UTF-8 text or an MCP
// image content block) in a tool result. Larger files — like all binary
// files — are never inlined; the tool returns a resource_link plus the local
// path instead, so tool results stay small enough to hand to a model.
const MAX_INLINE_ATTACHMENT_BYTES = 200 * 1024;

// URI scheme for the MCP resource that serves raw attachment bytes to
// clients that explicitly read it (via resources/read). Tool results carry
// only a resource_link with one of these URIs — never base64 payloads.
const ATTACHMENT_URI_SCHEME = 'attachment';

function attachmentResourceUri(messageId: string, fileId: string): string {
  return `${ATTACHMENT_URI_SCHEME}://${encodeURIComponent(messageId)}/${encodeURIComponent(fileId)}`;
}

// The sync engine writes attachment files to disk as part of fetching a
// message's body. When the body hasn't been synced yet we request it and
// poll for the file to appear; a large attachment on a slow connection
// needs a generous deadline. When the body is already local, the file
// should appear almost immediately (or never will), so give up quickly.
const ATTACHMENT_DOWNLOAD_TIMEOUT_MS = 30 * 1000;
const ATTACHMENT_RECHECK_TIMEOUT_MS = 5 * 1000;
const ATTACHMENT_POLL_INTERVAL_MS = 500;

// Fallback types for files without a usable contentType: files attached to
// local drafts are created with `contentType: null`, and some providers
// declare everything as application/octet-stream.
const EXTENSION_MIME_TYPES: { [ext: string]: string } = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'application/javascript',
  json: 'application/json',
  xml: 'application/xml',
  yml: 'text/yaml',
  yaml: 'text/yaml',
  ics: 'text/calendar',
  eml: 'message/rfc822',
  pdf: 'application/pdf',
};

// Formats MCP clients can render from an image content block. SVG is
// deliberately absent — it's XML and is far more useful to a client as text.
const VIEWABLE_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

const TEXT_MIME_TYPES = new Set([
  'application/json',
  'application/javascript',
  'application/x-javascript',
  'application/xml',
  'application/xhtml+xml',
  'image/svg+xml',
  'message/rfc822',
]);

function mimeTypeForFile(file: File): string {
  // contentType may carry parameters (e.g. "text/plain; charset=utf-8").
  const declared = (file.contentType || '').split(';')[0].trim().toLowerCase();
  if (declared && declared !== 'application/octet-stream') return declared;
  return EXTENSION_MIME_TYPES[file.displayExtension()] || 'application/octet-stream';
}

function isTextMimeType(mimeType: string): boolean {
  return (
    mimeType.startsWith('text/') ||
    mimeType.endsWith('+json') ||
    mimeType.endsWith('+xml') ||
    TEXT_MIME_TYPES.has(mimeType)
  );
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch {
    return false;
  }
}

// Where the sync engine saved this attachment on disk, or null if it hasn't
// been downloaded yet. Mirrors AttachmentStore._prepareAndResolveFilePath:
// when the exact path is missing but the file's directory holds exactly one
// entry, the sync engine saved the file under an altered name — use it.
async function attachmentPathOnDisk(file: File): Promise<string | null> {
  const filePath = AttachmentStore.pathForFile(file);
  if (!filePath) return null;
  if (await fileExists(filePath)) return filePath;
  try {
    const dir = path.dirname(filePath);
    const items = (await fs.promises.readdir(dir)).filter((i) => i !== '.DS_Store');
    if (items.length === 1) return path.join(dir, items[0]);
  } catch {
    // The directory doesn't exist — the file hasn't been downloaded.
  }
  return null;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Attaching local files to drafts (create_draft, reply_to_thread) ──────
//
// Mailspring must not let a client read files it couldn't read itself: an attachment can be read
// back with get_attachment, and the draft syncs to the provider's Drafts folder. So an agent may
// attach only a file whose SHA-256 it supplies, which it can get only by reading the file through
// its own tools and its client's permission prompts. Until a file's hash matches, every refusal
// reads the same and takes at least ATTACHMENT_REFUSAL_MS, longer than reading and hashing 25MB
// takes on a typical disk, so a path's existence, type and size stay hidden too. The wait also
// slows guessing a small file's contents one call at a time. The hash Mailspring computes is
// never returned or logged.

const ATTACHMENT_REFUSAL_MS = 500;

type LocalAttachment = { path: string; sha256: string };

const ATTACHMENTS_USAGE =
  "To attach local files, pass each file's absolute path and its SHA-256, which you compute first with your own tools: `shasum -a 256 <path>` (macOS, Linux) or `Get-FileHash <path>` (Windows).";

const DRAFT_ATTACHMENTS_PARAM = z
  .array(
    z.object({
      path: z.string().describe('Absolute path of a local file'),
      sha256: z
        .string()
        .regex(/^[0-9a-fA-F]{64}$/)
        .describe(
          'Hex SHA-256 of the file, e.g. from `shasum -a 256 <path>` (macOS, Linux) or `Get-FileHash <path>` (Windows)'
        ),
    })
  )
  .optional()
  .describe(
    "Local files to attach, up to 25MB in total. A file whose contents don't match its sha256 is refused, and so is the whole call."
  );

function attachmentRefused(filePath: string) {
  return `Couldn't attach '${filePath}'. An attachment must be a readable regular file whose contents match the sha256 given, and a draft's attachments can't add up to more than 25MB.`;
}

// The file is read once, through one open handle, and the bytes hashed are the bytes written. A
// path swapped for a symlink to another file after the hash check would otherwise be copied with
// Mailspring's own access, so hashing the original and copying it later is not safe. Nothing
// reaches the files directory unless the hash matches. Returns null if the file can't be attached.
async function attachVerifiedFile({ path: filePath, sha256 }: LocalAttachment, maxBytes: number) {
  const fits = (stats: fs.Stats) => stats.isFile() && stats.size <= maxBytes;

  // Checked on the path first so a device or FIFO is normally never opened, and again on the
  // handle, which is what is read. Non-blocking, so a FIFO swapped in between can't hang the open.
  const pathStats = await fs.promises.stat(filePath).catch(() => null);
  if (!pathStats || !fits(pathStats)) return null;
  const handle = await fs.promises
    .open(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK)
    .catch(() => null);
  if (!handle) return null;

  try {
    const stats = await handle.stat();
    if (!fits(stats)) return null;
    // Read only the size measured, so a file still growing can't push the read past the budget.
    const bytes = Buffer.alloc(stats.size);
    let read = 0;
    while (read < bytes.length) {
      const { bytesRead } = await handle.read(bytes, read, bytes.length - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    const contents = bytes.subarray(0, read);

    const digest = crypto.createHash('sha256').update(contents).digest();
    if (!crypto.timingSafeEqual(digest, Buffer.from(sha256, 'hex'))) return null;
    return await AttachmentStore.createFileForDraftFromBytes(path.basename(filePath), contents);
  } catch (err) {
    return null;
  } finally {
    await handle.close().catch(() => {});
  }
}

// Adds the files to the draft before it is first saved. One file that can't be attached fails
// the whole call and removes the files already written, so no draft is half-built. Each file gets
// its own audit entry, because the tool's entry is truncated long before its attachments.
async function attachLocalFiles(
  toolName: string,
  draft: Message,
  attachments: LocalAttachment[]
): Promise<string | null> {
  // A UNC or device path (\\host\share) is absolute too, and touching it makes Windows connect
  // to a host the agent picked and offer it the user's NTLM credentials, before any hash check.
  const notLocal = attachments.find((a) => !path.isAbsolute(a.path) || /^[\\/]{2}/.test(a.path));
  if (notLocal) {
    return `Attachment path '${notLocal.path}' must be an absolute path on this computer`;
  }

  const files: File[] = [];
  for (const attachment of attachments) {
    const start = Date.now();
    const budget = MAX_DRAFT_ATTACHMENT_BYTES - totalAttachmentBytes(draft.files.concat(files));
    const file = await attachVerifiedFile(attachment, budget);
    addAuditEntry({
      source: 'mcp',
      toolName: `${toolName}: attach`,
      params: attachment.path.slice(0, 200),
      resultSummary: file ? 'ok' : 'refused',
      durationMs: Date.now() - start,
    });
    if (!file) {
      AttachmentStore.deleteFilesOwnedByDraft(files);
      await delay(start + ATTACHMENT_REFUSAL_MS - Date.now());
      return attachmentRefused(attachment.path);
    }
    files.push(file);
  }
  draft.files = draft.files.concat(files);
  return null;
}

type CategoryKind = 'folder' | 'label';

// Creating or renaming a folder is a round trip to the mail server; past this the tool
// reports the change as pending rather than holding the agent's request open.
const CATEGORY_TASK_TIMEOUT_MS = 30000;

function capitalize(str: string) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// Gmail accounts organize mail with labels and every other provider with folders, the
// same split move_to_folder and set_labels follow.
function checkAccountCategoryKind(accountId: string, kind: CategoryKind): string | null {
  const account = AccountStore.accountForId(accountId);
  if (!account) return `Account '${accountId}' not found`;
  if (account.usesLabels() === (kind === 'label')) return null;
  return kind === 'label'
    ? `Account '${accountId}' uses folders, not labels. Use create_folder instead.`
    : `Account '${accountId}' is a Gmail account and uses labels, not folders. Use create_label instead.`;
}

// Renaming a parent changes the path, and so the ID, of every folder nested inside it. An
// excluded child would come back under an ID the exclusion list doesn't contain.
function checkNoExcludedDescendants(
  accountId: string,
  category: { id: string; path: string; displayName: string }
): string | null {
  const excludedIds = mcpGrant().excludedFolderIds[accountId] || [];
  const nested = excludedIds
    .map((id) => CategoryStore.byId(accountId, id))
    .find(
      (c) =>
        c && /^[./\\]/.test(c.path.slice(category.path.length)) && c.path.startsWith(category.path)
    );
  if (!nested) return null;
  return `Access denied: '${category.displayName}' contains a folder that is excluded from MCP access, so it can't be renamed.`;
}

async function runCategoryTask(accountId: string, task: SyncbackCategoryTask) {
  Actions.queueTask(task);
  const finished = await Promise.race([
    TaskQueue.waitForPerformRemote(task),
    delay(CATEGORY_TASK_TIMEOUT_MS).then(() => null),
  ]);
  if (!finished) {
    return textResult({
      status: 'pending',
      message: 'The mail server has not confirmed the change yet. Check list_folders shortly.',
    });
  }
  if (!finished.created) {
    const reason = finished.error ? `: ${JSON.stringify(finished.error)}` : '';
    return errorResult(`The mail server refused the change${reason}`);
  }
  const { id, path } = finished.created;
  const name = CategoryStore.byId(accountId, id)?.displayName || imapUtf7.decode(path);
  return textResult({ id, name, path });
}

// ── Calendar helpers ──────────────────────────────────────────────────────

// Bounds a list_events call the way Views bound theirs (views/lib/bridge/events.ts): expanding
// a daily series over decades would stall the window and swamp the agent's context.
const MAX_EVENT_RANGE_DAYS = 400;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `new Date('2026-12-17')` is UTC midnight, the previous evening west of Greenwich. A date
 * without a time means that day in the user's zone, as the calendar reads it.
 */
function parseDateInput(value: string): Date | null {
  const date = new Date(DATE_ONLY.test(value) ? `${value}T00:00` : value);
  return isNaN(date.getTime()) ? null : date;
}

/** A calendar on an account MCP may see; a hidden one reads as missing, as excluded mail does. */
async function findAllowedCalendar(calendarId: string): Promise<Calendar | null> {
  const calendar = await DatabaseStore.find<Calendar>(Calendar, calendarId);
  return calendar && isAccountAllowed(calendar.accountId) ? calendar : null;
}

const notNull = <T>(value: T | null): value is T => value !== null;

/** Anyone besides the organizer on any VEVENT of a calendar object, whom a change would email. */
function icsHasGuests(ics: string): boolean {
  const { root } = CalendarUtils.parseICSString(ics);
  const vevents = root.name === 'vevent' ? [root] : root.getAllSubcomponents('vevent');
  const email = (value: unknown) => CalendarUtils.emailFromParticipantURI(String(value || ''));
  return vevents.some((vevent) => {
    const organizer = email(vevent.getFirstPropertyValue('organizer'));
    return vevent
      .getAllProperties('attendee')
      .some((a) => !organizer || !Utils.emailIsEquivalent(email(a.getFirstValue()), organizer));
  });
}

interface WritableOccurrence {
  /** The stored event the id names: a one-off, a series' master, or an exception row. */
  row: Event;
  /** The series' master, which holds every occurrence; the row itself for a one-off. */
  master: Event;
  occurrence: EventOccurrence;
  isSeries: boolean;
}

/**
 * The event behind an occurrence id, if MCP may change it: on a visible, writable calendar, and
 * with nobody else on any of its occurrences. A change to an event with guests emails them (an
 * update, a cancellation or, on a guest's copy, a reply), and these tools never send mail. Every
 * occurrence counts, whatever the scope: even cancelling one rewrites the master.
 */
async function findWritableOccurrence(id: string): Promise<WritableOccurrence | string> {
  const row = await DatabaseStore.find<Event>(Event, CalendarUtils.parseOccurrenceId(id).eventId);
  const calendar = row && (await findAllowedCalendar(row.calendarId));
  const occurrence = calendar && occurrenceForId(row, id);
  if (!calendar || !occurrence) return `Event '${id}' not found`;
  if (calendar.readOnly) return `Calendar '${calendar.name}' is read-only`;
  const master = await seriesMaster(row);
  if (!master) return `The series of event '${id}' was not found`;
  if (icsHasGuests(master.ics) || icsHasGuests(row.ics)) {
    return 'This event has guests, and changing it would email them. Change it in Mailspring instead.';
  }
  const isSeries = row.isRecurrenceException() || ICSEventHelpers.isRecurringEvent(row.ics);
  return { row, master, occurrence, isSeries };
}

const SCOPE_DESCRIPTION =
  "'occurrence' for only the one `id` names, 'series' for every occurrence of a recurring event. A one-off event has one occurrence, so either names it.";

/** Midnight of the day an instant falls on, where an all-day occurrence starts. */
const dayStart = (unix: number) => new Date(unix * 1000).setHours(0, 0, 0, 0) / 1000;

export type { AuditEntry };
export { getAuditLog, clearAuditLog, onAuditLogChanged };

function textResult(data: any) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function errorResult(message: string) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  };
}

type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'resource_link'; uri: string; name: string; description?: string; mimeType?: string };
type ToolResult = { content: ToolContent[]; isError?: boolean };

async function withAudit(
  toolName: string,
  params: Record<string, any>,
  fn: () => Promise<ToolResult>
) {
  try {
    return await audited('mcp', toolName, params, fn, (result) =>
      result.isError ? 'error' : 'ok'
    );
  } catch (err) {
    return errorResult((err as Error).message);
  }
}

// Thin wrapper around `withAudit` + `checkAccessLevel` so every tool gets
// audit logging and the read/write/send gate for free, without repeating
// `let err = checkAccessLevel(...); if (err) return errorResult(err);` at
// the top of every handler. Account/folder authorization still happens
// inside each handler (via mcp-access-control's predicates and
// mcp-serializers) since it depends on params or fetched data that vary per
// tool and can't be expressed declaratively here.
function defineTool(
  server: McpServer,
  name: string,
  description: string,
  schema: z.ZodRawShape,
  accessCategory: AccessCategory,
  handler: (args: any) => Promise<ToolResult>
): RegisteredTool {
  return server.tool(name, description, schema, (args: any) =>
    withAudit(name, args, async () => {
      const err = checkAccessLevel(accessCategory);
      if (err) return errorResult(err);
      return handler(args);
    })
  );
}

const PLUGIN_TOOL_CONTEXT: McpToolContext = { isAccountAllowed, isThreadAllowed, isMessageVisible };

/**
 * Offers the tools in McpToolRegistry on one session's server, and keeps doing so: a tool a
 * plugin registers or removes while a client is connected appears or disappears for that
 * client, which the SDK announces with `notifications/tools/list_changed`. Call it after
 * registerTools, so that a plugin tool named like a built-in one is the one refused.
 * Returns the function that stops following the registry, for when the session ends.
 */
export function registerPluginTools(server: McpServer): () => void {
  const offered = new Map<McpToolDefinition, RegisteredTool>();
  const refused = new Set<McpToolDefinition>();
  const sync = () => {
    const wanted = McpToolRegistry.tools();
    for (const [tool, registered] of offered) {
      if (wanted.includes(tool)) continue;
      registered.remove();
      offered.delete(tool);
    }
    for (const tool of wanted) {
      if (offered.has(tool) || refused.has(tool)) continue;
      try {
        const schema = tool.schema ? tool.schema(z) : {};
        offered.set(
          tool,
          defineTool(server, tool.name, tool.description, schema, tool.access, async (args) =>
            textResult((await tool.handler(args, PLUGIN_TOOL_CONTEXT)) ?? null)
          )
        );
      } catch (err) {
        refused.add(tool);
        console.warn(
          `[MCP Server] Not offering plugin tool '${tool.name}': ${(err as Error).message}`
        );
      }
    }
  };
  sync();
  return McpToolRegistry.listen(sync);
}

// Serves raw attachment bytes to clients that explicitly dereference an
// attachment:// resource_link returned by get_attachment. This is MCP's
// mechanism for binary content: tool results stay payload-free (a link plus
// metadata) and a client opts in to the bytes via resources/read, where the
// spec carries them as a blob. The same account/folder authorization as
// get_attachment applies, and reads land in the audit log.
export function registerResources(server: McpServer) {
  server.registerResource(
    'attachment',
    new ResourceTemplate(`${ATTACHMENT_URI_SCHEME}://{messageId}/{fileId}`, { list: undefined }),
    {
      title: 'Email attachment',
      description: 'Raw bytes of an email attachment. Discover URIs via the get_attachment tool.',
    },
    async (uri, variables) => {
      const start = Date.now();
      const audit = (resultSummary: string) =>
        addAuditEntry({
          source: 'mcp',
          toolName: 'resources/read',
          params: uri.href.slice(0, 200),
          resultSummary,
          durationMs: Date.now() - start,
        });

      try {
        // Variables come from the SDK's template match on the raw URI, so
        // they preserve the ids' case (unlike uri.host, which URL lowercases).
        const messageId = decodeURIComponent(String(variables.messageId));
        const fileId = decodeURIComponent(String(variables.fileId));

        const message = await DatabaseStore.find<Message>(Message, messageId);
        if (!(await isMessageVisible(message))) {
          throw new Error(`Message '${messageId}' not found`);
        }
        const file = (message.files || []).find((f) => f.id === fileId);
        if (!file) {
          throw new Error(`Message '${messageId}' has no attachment with id '${fileId}'`);
        }
        const filePath = await attachmentPathOnDisk(file);
        if (!filePath) {
          throw new Error(
            `Attachment '${file.displayName()}' has not been downloaded — call the get_attachment tool first.`
          );
        }

        const buffer = await fs.promises.readFile(filePath);
        audit('ok');
        return {
          contents: [
            { uri: uri.href, mimeType: mimeTypeForFile(file), blob: buffer.toString('base64') },
          ],
        };
      } catch (err) {
        audit(`error: ${(err as Error).message}`.slice(0, 100));
        throw err;
      }
    }
  );
}

// Agent-written HTML gets the same treatment as pasted HTML: sanitized because it is
// untrusted, then styles inlined because the composer drops <style> blocks and some
// recipients' mail clients ignore them. Plaintext drafts skip this, as mailto bodies do:
// they are always displayed as text, and HTML-escaping would send entities literally.
async function prepareAgentHTML(html: string) {
  return InlineStyleTransformer.run(SanitizeTransformer.runSync(html));
}

const TRACKING_USAGE =
  "Open and link tracking follow the user's composer defaults unless trackOpens or trackLinks is given. The result's `tracking` says which were turned on.";

const SIGNATURE_USAGE =
  "The user's signature for the sending address, if they have one, is added below the body unless `signature` is false, so don't write one.";

const DRAFT_SIGNATURE_PARAM = z
  .boolean()
  .optional()
  .default(true)
  .describe(
    "Add the user's signature (default: true). Use false when the user asks for none, or when " +
      'the body is complete without one, such as a marketing email. Plain-text drafts never get one.'
  );

const DRAFT_TRACKING_PARAMS = {
  trackOpens: z
    .boolean()
    .optional()
    .describe(
      "Track when recipients open the message. Omit to use the user's default. Stays off for plain-text drafts and when the user's Mailspring plan has no open tracking left."
    ),
  trackLinks: z
    .boolean()
    .optional()
    .describe(
      "Track clicks on links in the message. Omit to use the user's default. Stays off for plain-text drafts and when the user's Mailspring plan has no link tracking left."
    ),
};

type TrackingChoices = { trackOpens?: boolean; trackLinks?: boolean };

// The composer's tracking toggles add this metadata when they mount, and an agent's draft never
// opens a composer. Like the toggles, it follows the user's default unless told otherwise, and
// only while the plugin is running (it needs a Mailspring ID) and the user's plan has quota left.
// The toggles aren't shown on plain-text drafts. Sending inserts the pixel and rewrites links.
function applyTrackingMetadata(draft: Message, { trackOpens, trackLinks }: TrackingChoices) {
  const apply = (pluginId: string, requested: boolean | undefined, enabledValue: object) => {
    const on =
      (requested ?? MetadataComposerToggleButton.isEnabledByDefault(pluginId)) &&
      !draft.plaintext &&
      AppEnv.packages.isPackageActive(pluginId) &&
      FeatureUsageStore.isUsable(pluginId);
    if (on) draft.directlyAttachMetadata(pluginId, enabledValue);
    return on;
  };
  return {
    opens: apply(OPEN_TRACKING_ID, trackOpens, OPEN_TRACKING_ENABLED),
    links: apply(LINK_TRACKING_ID, trackLinks, LINK_TRACKING_ENABLED),
  };
}

// Why an agent can't edit the draft now, or null. A composer's send is known to DraftStore in
// the window that started it, and any other once TaskQueue has seen its task.
function draftEditRefusal(draft: Message) {
  const { headerMessageId } = draft;
  if (
    DraftStore.isSendingDraft(headerMessageId) ||
    DraftStore.isAwaitingAddsToSend(headerMessageId) ||
    TaskQueue.queue().some(
      (task) => task instanceof SendDraftTask && task.headerMessageId === headerMessageId
    )
  ) {
    return `Draft '${headerMessageId}' is being sent and can no longer be changed`;
  }
  if ((draft.metadataForPluginId(SEND_LATER_ID) as SendLaterMetadata | null)?.expiration) {
    return `Draft '${headerMessageId}' is scheduled to be sent. Call cancel_scheduled_send before changing it.`;
  }
  return null;
}

// ── Choosing the sender (create_draft, reply_to_thread, update_draft) ──

const DRAFT_FROM_PARAM = z
  .string()
  .min(1)
  .optional()
  .describe(
    "The sender's email address: the account's own address or one of its aliases (get_identity " +
      "lists the user's addresses). Omit it for the address Mailspring would pick, as in the " +
      "composer's From field."
  );

// The identities the account can send from: its default one first, as _fromContactForReply
// starts from it, then its own address and its configured aliases. An address SendDraftTask
// attributes to another account (by AccountStore.accountForEmail) is left out, since a draft
// in this account couldn't be sent from it.
function senderIdentities(account: Account) {
  return [
    account.defaultMe(),
    account.me(),
    ...account.aliases.map((a) => account.meUsingAlias(a)),
  ].filter((c) => AccountStore.accountForEmail(c.email)?.id === account.id);
}

// Compared without regard to case, like _fromContactForReply. When identities share an address,
// the account's default one wins, then the first configured.
function senderIdentity(account: Account, email: string) {
  const norm = (e: string) => (e || '').trim().toLowerCase();
  return senderIdentities(account).find((c) => norm(c.email) === norm(email)) || null;
}

function senderInAccount(account: Account, email: string): { sender?: Contact; error?: string } {
  const sender = senderIdentity(account, email);
  if (sender) return { sender };
  const choices = [...new Set(senderIdentities(account).map((c) => c.email.toLowerCase()))];
  return {
    error:
      `'${email}' is not an address of account '${account.id}' (${account.emailAddress}). ` +
      `Use one of: ${choices.join(', ')}.`,
  };
}

// A reply's body is the agent's text followed by the quote reply_to_thread started it with,
// rebuilt from the original message rather than separated from the old body.
async function revisedDraftBody(draft: Message, body: string) {
  const text = draft.plaintext ? body : await prepareAgentHTML(body);
  if (!draft.replyToHeaderMessageId) return { text };
  const original = await DatabaseStore.findBy<Message>(Message, {
    headerMessageId: draft.replyToHeaderMessageId,
    accountId: draft.accountId,
    draft: false,
  }).include(Message.attributes.body);
  if (!(await isMessageVisible(original))) {
    return {
      error: `The message this draft replies to is no longer available, so its body can't be rebuilt with the quote. Change the subject or recipients only, or start a new reply with reply_to_thread.`,
    };
  }
  const [withBody] = await fetchMissingBodies([original]);
  if (withBody.body === null) {
    return {
      error: `The message this draft replies to hasn't been downloaded from the mail server, so its body can't be rebuilt with the quote. Try again shortly, or change the subject or recipients only.`,
    };
  }
  const quote = await DraftFactory.quotedReplyBody(withBody, !draft.plaintext);
  const revised = new Message({
    accountId: draft.accountId,
    from: draft.from,
    body: `${text}\n\n${draft.plaintext ? wrapPlaintext(quote) : quote}`,
  });
  // As for a new reply: our own pixel in the quote would count as opens of the original.
  removeTrackingPixels(revised);
  return { text: revised.body };
}

// The body update_draft should save, or undefined to leave it alone. A new sender brings its own
// signature, as choosing one in the composer's From field does. A new body keeps the signature the
// draft has, which may not be the sender's default. `signed` overrides both: true for the sender's
// default signature, false for none.
function signedDraftBody(draft: Message, { from, body }: Partial<Message>, signed?: boolean) {
  const sender = (from ?? draft.from)[0]?.email;
  const isNewSender = sender !== draft.from[0]?.email;
  const isUnchanged = !isNewSender && body === undefined && signed === undefined;
  if (draft.plaintext || isUnchanged) return body;

  let signature = null;
  if (signed ?? isNewSender) {
    signature = SignatureStore.signatureForEmail(sender);
  } else if (signed === undefined) {
    signature = currentSignature(draft.body);
  }
  return applySignature(body ?? draft.body, signature);
}

export function registerTools(server: McpServer) {
  // ── Read Tools ──

  defineTool(
    server,
    'list_accounts',
    'List all email accounts configured in Mailspring',
    {},
    'read',
    async () => {
      const allAccounts = AccountStore.accounts();
      const allowedIds = new Set(getAllowedAccountIds(allAccounts.map((a) => a.id)));
      const accounts = allAccounts
        .filter((a) => allowedIds.has(a.id))
        .map((a) => ({
          id: a.id,
          name: a.name,
          email: a.emailAddress,
          provider: a.provider,
          usesLabels: a.usesLabels(),
        }));
      return textResult(accounts);
    }
  );

  defineTool(
    server,
    'list_folders',
    'List all folders/labels for an email account. Each entry includes a `role` — a provider-agnostic identifier (e.g. "inbox", "sent", "drafts", "trash", "spam", "archive", "all", "important", "snoozed") for standard folders, or null for user-created ones. Use `role` rather than `name` to find a standard folder like Sent or Trash, since the display name varies by provider (e.g. "Sent Mail" vs "Sent Items" vs Gmail\'s SENT label).',
    { accountId: z.string().describe('The account ID to list folders for') },
    'read',
    async ({ accountId }) => {
      const err = checkAccountAccess(accountId);
      if (err) return errorResult(err);
      const categories = CategoryStore.categories(accountId)
        .filter((c) => isFolderAllowed(accountId, c.id))
        .map((c) => ({
          id: c.id,
          name: c.displayName || c.name,
          role: (c as any).role || null,
          path: (c as any).path || c.name,
        }));
      return textResult(categories);
    }
  );

  defineTool(
    server,
    'search_mail',
    'Search for email threads using query syntax. Keywords: from:<email>, to:<email>, subject:<text>, in:<folder> (matches a folder/label\'s standard role when it has one, e.g. "in:sent", "in:inbox", "in:trash", "in:drafts", "in:spam", "in:archive" — this works across providers without needing to look up folder names first; falls back to matching the folder/path name for custom folders/labels), is:unread|read|starred|unstarred, has:attachment, before:<date>/since:<date>/after:<date> (accepts natural language like "yesterday", "2 days ago", "last week", or an exact date like "2018/05/31"). Combine terms with AND (the default between adjacent terms), OR, and NOT; use parentheses to group and "quoted phrases" for exact matches. Examples: \'in:sent project alpha\', \'from:alice is:unread\', \'(to:bob OR to:carol) has:attachment\'. As in Mailspring\'s search bar, trash and spam are left out unless the query or `filter` names them (e.g. "in:trash", "in:spam", {in: "trash"}); only a query that names them also searches them on the server. Mailspring stores message bodies for recent mail only, so a `query` first runs on each account\'s mail server, which downloads the bodies of older matching mail; this waits up to 15 s, and a server still searching then goes on downloading for later searches. A second text block names any account whose server could not be fully searched.',
    {
      query: z
        .string()
        .optional()
        .describe('Search query string. Optional when `filter` is given.'),
      filter: z.record(z.string(), z.any()).optional().describe(FILTER_DESCRIPTION),
      accountId: z.string().optional().describe('Optional account ID to scope the search'),
      limit: z.number().optional().default(150).describe('Max results to return (default 150)'),
      offset: z
        .number()
        .optional()
        .default(0)
        .describe('Number of results to skip for pagination (default 0)'),
    },
    'read',
    async ({ query, filter, accountId, limit, offset }) => {
      if (accountId) {
        const err = checkAccountAccess(accountId);
        if (err) return errorResult(err);
      }
      if (!query && !filter) return errorResult('Provide `query`, `filter`, or both.');

      const accountIds = getAllowedAccountIds(AccountStore.accounts().map((a) => a.id)).filter(
        (id) => !accountId || id === accountId
      );
      let search: string | undefined;
      let dbQuery;
      try {
        const where = filter ? validateFilter(filter) : undefined;
        // The query the search bar would run for the same text. A filter that names trash or
        // spam asks for them as the query would.
        if (query?.trim()) {
          search =
            where &&
            filterNamesTrashOrSpam(where, {
              accountIds,
              excludedCategoryIds: Object.values(mcpGrant().excludedFolderIds).flat(),
            })
              ? query.trim()
              : excludingTrashAndSpam(query);
        }
        dbQuery = threadQuery(mcpGrant(), {
          search,
          filter: where,
          accountId,
          limit: limit || 150,
          offset: offset || 0,
          background: !!filter,
        });
      } catch (err) {
        if (err instanceof FilterError) return errorResult(err.message);
        throw err;
      }

      const notes = search ? await searchMailServersFirst(search, accountIds) : [];
      // dbQuery was only built above: it runs on `await`, once the servers have stored the
      // bodies they found.
      const threads = await dbQuery;
      // Folder-level exclusion can't be pushed into this query cheaply (it's
      // not a simple equality match against a thread's categories), so it's
      // applied here as a post-fetch filter via the shared serializer. This
      // means a page can return fewer than `limit` results when folders are
      // excluded — a known, accepted tradeoff.
      const results = threads
        .map((t) => serializeThreadSummary(t, { includeMessageCount: true }))
        .filter((r): r is Record<string, any> => r !== null);
      const result = textResult(results);
      if (notes.length) result.content.push({ type: 'text', text: notes.join('\n') });
      return result;
    }
  );

  defineTool(
    server,
    'count_mail',
    'Count messages grouped by one or two dimensions, computed in SQL (fast over large mailboxes). ' +
      'Use it for top senders/recipients, volume over time and per-folder breakdowns instead of ' +
      'paging through search results. Rows are sorted by count, descending, and ' +
      'carry `first`/`last` message dates. Person dimensions (sender, recipient) include a display ' +
      'name in `labels` and an `isMe` flag; category and account rows include readable names.',
    {
      groupBy: z
        .array(z.enum(DIMS as [string, ...string[]]))
        .min(1)
        .max(2)
        .describe(
          'Dimensions: sender, recipient, category, account, thread, day (local YYYY-MM-DD; sum days for weeks or months)'
        ),
      query: z.string().optional().describe('Search query string, as in search_mail'),
      filter: z.record(z.string(), z.any()).optional().describe(FILTER_DESCRIPTION),
      accountId: z.string().optional().describe('Optional account ID to scope the count'),
      limit: z.number().optional().default(100).describe('Max rows to return (default 100)'),
    },
    'read',
    async ({ groupBy, query, filter, accountId, limit }) => {
      if (accountId) {
        const err = checkAccountAccess(accountId);
        if (err) return errorResult(err);
      }
      try {
        const rows = await countMessages(
          mcpGrant(),
          {
            search: query,
            filter: filter ? validateFilter(filter) : undefined,
            accountId,
            limit: undefined,
            background: true,
          },
          groupBy as any
        );
        return textResult(rows.slice(0, limit || 100));
      } catch (err) {
        if (err instanceof FilterError) return errorResult(err.message);
        throw err;
      }
    }
  );

  defineTool(
    server,
    'get_identity',
    "The user's own accounts and their addresses, including configured aliases. Use it to tell " +
      'the user apart from the people they correspond with, and to choose the `from` address of ' +
      'a draft.',
    {},
    'read',
    async () => textResult(currentIdentity(mcpGrant()))
  );

  defineTool(
    server,
    'list_threads',
    'List threads in a specific folder/label. To find a standard folder like Sent or Trash, call list_folders first and pick the entry whose `role` matches ("inbox", "sent", "drafts", "trash", "spam", "archive", "all", "important", "snoozed") — the exact folder name varies by provider, so don\'t guess it from `name`.',
    {
      folderId: z
        .string()
        .describe('The folder/label ID (from list_folders — match by `role` for standard folders)'),
      accountId: z.string().describe('The account ID'),
      limit: z.number().optional().default(25).describe('Max results (default 25)'),
      offset: z.number().optional().default(0).describe('Offset for pagination'),
      unread: z.boolean().optional().describe('Filter to unread only'),
    },
    'read',
    async ({ folderId, accountId, limit, offset, unread }) => {
      const err = checkFolderAccess(accountId, folderId);
      if (err) return errorResult(err);

      let dbQuery = DatabaseStore.findAll<Thread>(Thread)
        .where([Thread.attributes.categories.contains(folderId)])
        .order(Thread.attributes.lastMessageReceivedTimestamp.descending())
        .limit(limit || 25)
        .offset(offset || 0);

      if (unread !== undefined) {
        dbQuery = dbQuery.where({ unread });
      }

      const threads = await dbQuery;
      const results = threads
        .map((t) => serializeThreadSummary(t))
        .filter((r): r is Record<string, any> => r !== null);
      return textResult(results);
    }
  );

  defineTool(
    server,
    'get_thread',
    `Get a thread with all its messages, full body content, and attachment metadata (each message's \`files\` array; retrieve one with get_attachment). ${BODY_FETCH_NOTE}`,
    { threadId: z.string().describe('The thread ID') },
    'read',
    async ({ threadId }) => {
      const thread = await DatabaseStore.find<Thread>(Thread, threadId);
      // Deliberately the same "not found" message whether the thread
      // doesn't exist or is blocked by account/folder rules — distinguishing
      // the two would confirm the existence of data the caller can't see.
      if (!thread || !isThreadAllowed(thread)) return errorResult(`Thread '${threadId}' not found`);

      const messages = await DatabaseStore.findAll<Message>(Message, { threadId })
        .include(Message.attributes.body)
        .order(Message.attributes.date.ascending());
      // Filtered first so bodies are only requested for messages the caller can see.
      const allowed = await fetchMissingBodies(messages.filter((m) => isMessageAllowed(m)));

      const result = serializeThreadDetail(thread, allowed);
      if (!result) return errorResult(`Thread '${threadId}' not found`);
      return textResult(result);
    }
  );

  defineTool(
    server,
    'get_message',
    `Get a single message with full body content and attachment metadata (\`files\` array; retrieve one with get_attachment). ${BODY_FETCH_NOTE}`,
    { messageId: z.string().describe('The message ID') },
    'read',
    async ({ messageId }) => {
      const message = await DatabaseStore.find<Message>(Message, messageId).include(
        Message.attributes.body
      );
      if (!(await isMessageVisible(message))) {
        return errorResult(`Message '${messageId}' not found`);
      }

      const [withBody] = await fetchMissingBodies([message]);
      const result = serializeMessageDetail(withBody);
      if (!result) return errorResult(`Message '${messageId}' not found`);
      return textResult(result);
    }
  );

  defineTool(
    server,
    'get_attachment',
    "View the contents of an email attachment. Find the attachment's fileId in the `files` array returned by get_message or get_thread (use search_mail's has:attachment to find mail with attachments). Every result starts with a JSON metadata block (filename, contentType, size, plus the file's local `path` and its MCP `resourceUri` — this server only accepts connections from the same machine, so the path is directly readable by local tools). Text-based attachments (text/*, JSON, XML, SVG, ICS, EML) up to 200KB include their content in the JSON as UTF-8 `data`; images (PNG/JPEG/GIF/WebP) up to 200KB are additionally returned as an MCP image content block so they can be viewed directly; any other type or size returns no inline payload — instead the result ends with a resource_link content block whose URI can be fetched via resources/read, or the file can be read straight from `path`. If the attachment hasn't been downloaded from the mail server yet it is fetched first, which can take several seconds.",
    {
      messageId: z.string().describe('The ID of the message the attachment belongs to'),
      fileId: z.string().describe("The attachment's file ID (from the message's `files` array)"),
    },
    'read',
    async ({ messageId, fileId }) => {
      // Body is included so the download wait below can distinguish
      // "body never synced" from "body synced but file missing".
      const message = await DatabaseStore.find<Message>(Message, messageId).include(
        Message.attributes.body
      );
      if (!(await isMessageVisible(message))) {
        return errorResult(`Message '${messageId}' not found`);
      }

      const file = (message.files || []).find((f) => f.id === fileId);
      if (!file) {
        return errorResult(`Message '${messageId}' has no attachment with id '${fileId}'`);
      }
      if (!AttachmentStore.pathForFile(file)) {
        return errorResult(
          `Attachment '${fileId}' has an unsafe filename and cannot be resolved on disk`
        );
      }

      let filePath = await attachmentPathOnDisk(file);
      if (!filePath) {
        // Attachments are written to disk when the sync engine fetches the
        // message body, so request the body and wait for the file to appear.
        Actions.fetchBodies([message]);
        const deadline =
          Date.now() +
          (message.body ? ATTACHMENT_RECHECK_TIMEOUT_MS : ATTACHMENT_DOWNLOAD_TIMEOUT_MS);
        while (!filePath && Date.now() < deadline) {
          await delay(ATTACHMENT_POLL_INTERVAL_MS);
          filePath = await attachmentPathOnDisk(file);
        }
      }
      if (!filePath) {
        return errorResult(
          `Attachment '${file.displayName()}' is not available locally and could not be downloaded. Open the message in Mailspring to download it, then try again.`
        );
      }

      const { size } = await fs.promises.stat(filePath);
      const mimeType = mimeTypeForFile(file);
      const metadata = {
        id: file.id,
        filename: file.displayName(),
        contentType: mimeType,
        size,
        isInline: !!file.contentId,
        messageId: message.id,
        threadId: message.threadId,
        accountId: message.accountId,
        // The server only accepts loopback connections (see mcp-http-server),
        // so every client runs on this machine and can use the path directly.
        path: filePath,
        resourceUri: attachmentResourceUri(message.id, file.id),
      };

      if (size <= MAX_INLINE_ATTACHMENT_BYTES) {
        if (isTextMimeType(mimeType)) {
          const buffer = await fs.promises.readFile(filePath);
          return textResult({ ...metadata, data: buffer.toString('utf8') });
        }
        if (VIEWABLE_IMAGE_MIME_TYPES.has(mimeType)) {
          const buffer = await fs.promises.readFile(filePath);
          return {
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(
                  { ...metadata, note: 'The image follows this JSON as an image content block.' },
                  null,
                  2
                ),
              },
              { type: 'image' as const, data: buffer.toString('base64'), mimeType },
            ],
          };
        }
      }

      // Binary and oversized attachments are deliberately never base64'd into
      // the tool result — the payload would inflate by ~33% and reach the
      // model as unusable text. Following the pattern other MCP servers use
      // for binary content, return a resource_link (fetchable on demand via
      // resources/read) alongside the local path in the metadata.
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(
              {
                ...metadata,
                note: 'Content is not returned inline for this type/size. Read the file at `path` with local tools, or fetch `resourceUri` via resources/read.',
              },
              null,
              2
            ),
          },
          {
            type: 'resource_link' as const,
            uri: metadata.resourceUri,
            name: file.displayName(),
            mimeType,
          },
        ],
      };
    }
  );

  // ── Tracking Tools (open-tracking / link-tracking plugins) ──

  defineTool(
    server,
    'get_message_tracking',
    'Get open-tracking and link-tracking data for a single sent message: total open count, per-recipient open timestamps, and per-link click counts with per-recipient click timestamps.',
    { messageId: z.string().describe('The message ID') },
    'read',
    async ({ messageId }) => {
      const message = await DatabaseStore.find<Message>(Message, messageId);
      if (!(await isMessageVisible(message))) {
        return errorResult(`Message '${messageId}' not found`);
      }

      const { opens, links } = messageTrackingSummary(message);
      if (!opens && !links) {
        return errorResult(`Message '${messageId}' has no open-tracking or link-tracking data`);
      }

      return textResult({
        id: message.id,
        threadId: message.threadId,
        subject: message.subject,
        date: message.date,
        accountId: message.accountId,
        opens,
        links,
      });
    }
  );

  defineTool(
    server,
    'list_tracked_messages',
    'List sent messages that have open-tracking and/or link-tracking enabled, along with their open/click data. Use sentAfter/sentBefore to bound by send date (e.g. "everything sent this month") and openedAfter to filter by when the open/click activity itself happened (e.g. "opened today"). Answers questions like "which of my emails have been opened today" or "every email I sent this month with link tracking".',
    {
      accountId: z.string().optional().describe('Restrict to a single account'),
      trackingType: z
        .enum(['opens', 'links', 'either'])
        .optional()
        .default('either')
        .describe('Only include messages with open-tracking, link-tracking, or either (default)'),
      sentAfter: z.string().optional().describe('ISO 8601 date - only messages sent after this'),
      sentBefore: z.string().optional().describe('ISO 8601 date - only messages sent before this'),
      openedAfter: z
        .string()
        .optional()
        .describe(
          'ISO 8601 date - only include messages with an open or link-click event at/after this time (filters on activity time, not send date)'
        ),
      minOpens: z
        .number()
        .optional()
        .describe('Only include messages with at least this many total opens'),
      minClicks: z
        .number()
        .optional()
        .describe('Only include messages with at least this many total link clicks'),
      limit: z.number().optional().default(50).describe('Max results to return (default 50)'),
      offset: z.number().optional().default(0).describe('Offset for pagination'),
    },
    'read',
    async ({
      accountId,
      trackingType,
      sentAfter,
      sentBefore,
      openedAfter,
      minOpens,
      minClicks,
      limit,
      offset,
    }) => {
      if (accountId) {
        const err = checkAccountAccess(accountId);
        if (err) return errorResult(err);
      }

      const sentAfterDate = sentAfter ? new Date(sentAfter) : undefined;
      if (sentAfterDate && isNaN(sentAfterDate.getTime())) {
        return errorResult(`Invalid sentAfter date: '${sentAfter}'`);
      }
      const sentBeforeDate = sentBefore ? new Date(sentBefore) : undefined;
      if (sentBeforeDate && isNaN(sentBeforeDate.getTime())) {
        return errorResult(`Invalid sentBefore date: '${sentBefore}'`);
      }
      const openedAfterTs = openedAfter ? new Date(openedAfter).getTime() / 1000 : undefined;
      if (openedAfterTs !== undefined && isNaN(openedAfterTs)) {
        return errorResult(`Invalid openedAfter date: '${openedAfter}'`);
      }

      const pluginIds =
        trackingType === 'opens'
          ? [OPEN_TRACKING_ID]
          : trackingType === 'links'
            ? [LINK_TRACKING_ID]
            : [OPEN_TRACKING_ID, LINK_TRACKING_ID];

      let dbQuery = DatabaseStore.findAll<Message>(Message)
        .where([Message.attributes.draft.equal(false)])
        .where(Message.attributes.pluginMetadata.containsAny(pluginIds))
        .distinct()
        .order(Message.attributes.date.descending());

      if (accountId) {
        dbQuery = dbQuery.where({ accountId });
      } else {
        const allowedIds = getAllowedAccountIds(AccountStore.accounts().map((a) => a.id));
        dbQuery = dbQuery.where(Message.attributes.accountId.in(allowedIds));
      }
      if (sentAfterDate)
        dbQuery = dbQuery.where(Message.attributes.date.greaterThan(sentAfterDate));
      if (sentBeforeDate) dbQuery = dbQuery.where(Message.attributes.date.lessThan(sentBeforeDate));

      const messages = await dbQuery;

      // Metadata contents (open/click timestamps) aren't queryable in SQL,
      // so activity-based filters — and folder-level access filtering — are
      // applied in-memory after the bounded fetch above.
      let candidates = (await allowedMessages(messages)).map((m) => ({
        message: m,
        tracking: messageTrackingSummary(m),
      }));

      candidates = candidates.filter(({ tracking }) => {
        if (minOpens !== undefined && (!tracking.opens || tracking.opens.count < minOpens)) {
          return false;
        }
        if (minClicks !== undefined) {
          const totalClicks = tracking.links
            ? tracking.links.links.reduce((sum, l) => sum + l.clickCount, 0)
            : 0;
          if (totalClicks < minClicks) return false;
        }
        if (openedAfterTs !== undefined) {
          const hasRecentOpen =
            !!tracking.opens && tracking.opens.events.some((e) => e.timestamp >= openedAfterTs);
          const hasRecentClick =
            !!tracking.links &&
            tracking.links.links.some((l) => l.events.some((e) => e.timestamp >= openedAfterTs));
          if (!hasRecentOpen && !hasRecentClick) return false;
        }
        return true;
      });

      const total = candidates.length;
      const page = candidates.slice(offset || 0, (offset || 0) + (limit || 50));

      const results = page.map(({ message, tracking }) => ({
        id: message.id,
        threadId: message.threadId,
        subject: message.subject,
        to: (message.to || []).map((c) => ({ name: c.name, email: c.email })),
        date: message.date,
        accountId: message.accountId,
        opens: tracking.opens,
        links: tracking.links,
      }));

      return textResult({ total, messages: results });
    }
  );

  defineTool(
    server,
    'get_top_links',
    'Rank links from link-tracking-enabled sent messages by total click count, across a time range. Answers questions like "what are my highest performing links" or "which links get clicked the most".',
    {
      accountId: z.string().optional().describe('Restrict to a single account'),
      sentAfter: z
        .string()
        .optional()
        .describe('ISO 8601 date - only consider messages sent after this'),
      sentBefore: z
        .string()
        .optional()
        .describe('ISO 8601 date - only consider messages sent before this'),
      limit: z
        .number()
        .optional()
        .default(10)
        .describe('Max number of links to return (default 10)'),
    },
    'read',
    async ({ accountId, sentAfter, sentBefore, limit }) => {
      if (accountId) {
        const err = checkAccountAccess(accountId);
        if (err) return errorResult(err);
      }

      const sentAfterDate = sentAfter ? new Date(sentAfter) : undefined;
      if (sentAfterDate && isNaN(sentAfterDate.getTime())) {
        return errorResult(`Invalid sentAfter date: '${sentAfter}'`);
      }
      const sentBeforeDate = sentBefore ? new Date(sentBefore) : undefined;
      if (sentBeforeDate && isNaN(sentBeforeDate.getTime())) {
        return errorResult(`Invalid sentBefore date: '${sentBefore}'`);
      }

      let dbQuery = DatabaseStore.findAll<Message>(Message)
        .where([Message.attributes.draft.equal(false)])
        .where(Message.attributes.pluginMetadata.contains(LINK_TRACKING_ID))
        .distinct()
        .order(Message.attributes.date.descending());

      if (accountId) {
        dbQuery = dbQuery.where({ accountId });
      } else {
        const allowedIds = getAllowedAccountIds(AccountStore.accounts().map((a) => a.id));
        dbQuery = dbQuery.where(Message.attributes.accountId.in(allowedIds));
      }
      if (sentAfterDate)
        dbQuery = dbQuery.where(Message.attributes.date.greaterThan(sentAfterDate));
      if (sentBeforeDate) dbQuery = dbQuery.where(Message.attributes.date.lessThan(sentBeforeDate));

      const messages = await dbQuery;

      const linkRows: {
        url: string;
        clickCount: number;
        uniqueRecipients: number;
        messageId: string;
        threadId: string;
        subject: string;
        date: Date;
        accountId: string;
      }[] = [];

      for (const message of await allowedMessages(messages)) {
        const { links } = messageTrackingSummary(message);
        if (!links) continue;
        for (const link of links.links) {
          linkRows.push({
            url: link.url,
            clickCount: link.clickCount,
            uniqueRecipients: new Set(link.events.map((e) => e.recipient)).size,
            messageId: message.id,
            threadId: message.threadId,
            subject: message.subject,
            date: message.date,
            accountId: message.accountId,
          });
        }
      }

      linkRows.sort((a, b) => b.clickCount - a.clickCount);

      return textResult(linkRows.slice(0, limit || 10));
    }
  );

  // ── Draft Tools ──
  // Only create and change drafts: they never send, move or flag existing mail.

  defineTool(
    server,
    'create_draft',
    `Create a new email draft (does not send it). ${SIGNATURE_USAGE} ${ATTACHMENTS_USAGE} ${TRACKING_USAGE}`,
    {
      to: z
        .array(z.object({ name: z.string().optional(), email: z.string() }))
        .describe('Recipients'),
      cc: z
        .array(z.object({ name: z.string().optional(), email: z.string() }))
        .optional()
        .describe('CC recipients'),
      bcc: z
        .array(z.object({ name: z.string().optional(), email: z.string() }))
        .optional()
        .describe('BCC recipients'),
      subject: z.string().describe('Email subject'),
      body: z.string().describe('Email body (HTML)'),
      accountId: z
        .string()
        .optional()
        .describe(
          'Account ID to send from (uses default if omitted, or the account `from` belongs to)'
        ),
      from: DRAFT_FROM_PARAM,
      signature: DRAFT_SIGNATURE_PARAM,
      attachments: DRAFT_ATTACHMENTS_PARAM,
      ...DRAFT_TRACKING_PARAMS,
    },
    'write',
    async ({
      to,
      cc,
      bcc,
      subject,
      body,
      accountId,
      from,
      signature,
      attachments,
      trackOpens,
      trackLinks,
    }) => {
      // createDraft falls back to the default account for an unknown id, which would send
      // from an account the agent didn't ask for.
      if (accountId && !AccountStore.accountForId(accountId)) {
        return errorResult(`Account '${accountId}' not found`);
      }

      // Without an accountId, `from` picks the account: the one it is an address of, among
      // those MCP may use.
      let sender: Contact | undefined;
      if (from !== undefined) {
        // Checked first, so the error below can't list the addresses of an account MCP can't use.
        const accessErr = accountId && checkAccountAccess(accountId);
        if (accessErr) return errorResult(accessErr);
        const owner = AccountStore.accountForEmail(from.trim());
        const account = accountId
          ? AccountStore.accountForId(accountId)
          : owner && isAccountAllowed(owner.id)
            ? owner
            : null;
        if (!account) {
          return errorResult(
            `'${from}' is not an address of any account. Call get_identity for the addresses and aliases you can send from.`
          );
        }
        const chosen = senderInAccount(account, from);
        if (chosen.error) return errorResult(chosen.error);
        sender = chosen.sender;
        accountId = account.id;
      }

      // Decided once and pinned on the draft, so the await below can't race createDraft's
      // own check of the Alt key.
      const html = DraftFactory.useHTML();
      const fields: any = {
        to: to.map((c) => new Contact({ name: c.name || '', email: c.email })),
        subject,
        plaintext: !html,
        body: html ? await prepareAgentHTML(body) : body,
      };
      if (cc) fields.cc = cc.map((c) => new Contact({ name: c.name || '', email: c.email }));
      if (bcc) fields.bcc = bcc.map((c) => new Contact({ name: c.name || '', email: c.email }));
      if (accountId) fields.accountId = accountId;
      if (sender) fields.from = [sender];

      const draft = await DraftFactory.createDraft(fields);

      // Checked once here, after DraftFactory resolves the effective
      // account (whether explicitly passed or defaulted via the user's
      // sending preference), so a disabled default account can't be used
      // silently just by omitting `accountId`. Nothing has been persisted
      // yet at this point, so bailing out here is side-effect-free.
      const accountErr = checkAccountAccess(draft.accountId);
      if (accountErr) return errorResult(accountErr);

      DraftStore.prepareNewDraft(draft);
      if (!signature) draft.body = applySignature(draft.body, null);

      if (attachments) {
        const attachErr = await attachLocalFiles('create_draft', draft, attachments);
        if (attachErr) return errorResult(attachErr);
      }

      const tracking = applyTrackingMetadata(draft, { trackOpens, trackLinks });
      draft.pristine = false;
      const task = new SyncbackDraftTask({ draft });
      Actions.queueTask(task);
      await TaskQueue.waitForPerformLocal(task);

      return textResult({
        headerMessageId: draft.headerMessageId,
        accountId: draft.accountId,
        from: draft.from[0]?.email,
        subject: draft.subject,
        files: draft.files.map(serializeFile),
        tracking,
      });
    }
  );

  defineTool(
    server,
    'reply_to_thread',
    `Create a reply draft to the latest message in a thread. ${SIGNATURE_USAGE} ${ATTACHMENTS_USAGE} ${TRACKING_USAGE}`,
    {
      threadId: z.string().describe('Thread ID to reply to'),
      body: z.string().describe('Reply body (HTML)'),
      type: z
        .enum(['reply', 'reply-all'])
        .optional()
        .default('reply')
        .describe('Reply type (default: reply)'),
      from: DRAFT_FROM_PARAM.describe(
        "The sender's email address: an address of the thread's account or one of its aliases " +
          "(get_identity lists the user's addresses). Omit it to reply from the address the " +
          'message was sent to, as the composer does.'
      ),
      signature: DRAFT_SIGNATURE_PARAM,
      attachments: DRAFT_ATTACHMENTS_PARAM,
      ...DRAFT_TRACKING_PARAMS,
    },
    'write',
    async ({ threadId, body, type, from, signature, attachments, trackOpens, trackLinks }) => {
      const thread = await DatabaseStore.find<Thread>(Thread, threadId);
      if (!thread || !isThreadAllowed(thread)) return errorResult(`Thread '${threadId}' not found`);

      // The reply quotes its target, so it can't be a message in a folder excluded from MCP access.
      const message = await DraftFactory.latestMessageForReply(threadId, isMessageAllowed);
      if (!message) return errorResult('No visible message found in thread');

      // A reply stays in its thread's account, so only that account's addresses can send it.
      let sender: Contact | undefined;
      if (from !== undefined) {
        const account = AccountStore.accountForId(message.accountId);
        if (!account) return errorResult(`Account '${message.accountId}' not found`);
        const chosen = senderInAccount(account, from);
        if (chosen.error) return errorResult(chosen.error);
        sender = chosen.sender;
      }

      const draft = await DraftFactory.createDraftForReply({
        message,
        thread,
        type: type as 'reply' | 'reply-all',
      });
      if (sender) draft.from = [sender];
      const reply = draft.plaintext ? body : await prepareAgentHTML(body);
      draft.body = `${reply}\n\n${draft.body}`;
      DraftStore.prepareNewDraft(draft);
      if (!signature) draft.body = applySignature(draft.body, null);
      draft.pristine = false;

      if (attachments) {
        const attachErr = await attachLocalFiles('reply_to_thread', draft, attachments);
        if (attachErr) return errorResult(attachErr);
      }

      const tracking = applyTrackingMetadata(draft, { trackOpens, trackLinks });
      const task = new SyncbackDraftTask({ draft });
      Actions.queueTask(task);
      await TaskQueue.waitForPerformLocal(task);

      return textResult({
        headerMessageId: draft.headerMessageId,
        accountId: draft.accountId,
        threadId: draft.threadId,
        from: draft.from[0]?.email,
        files: draft.files.map(serializeFile),
        tracking,
      });
    }
  );

  defineTool(
    server,
    'update_draft',
    "Change an unsent draft's sender, subject, recipients or body. To revise a draft, for example when the user wants it worded differently, use this instead of calling create_draft or reply_to_thread again, which would leave the old draft behind. Attachments and tracking are kept. A draft scheduled with Send Later is refused until cancel_scheduled_send is called, and so is a draft being sent.",
    {
      headerMessageId: z.string().describe('The headerMessageId of the draft'),
      from: DRAFT_FROM_PARAM.describe(
        "New sender's email address: an address of the draft's account or one of its aliases " +
          "(get_identity lists the user's addresses). The signature becomes this address's, if it " +
          'has one, unless `signature` is false. To send from another account, create a new draft.'
      ),
      signature: z
        .boolean()
        .optional()
        .describe(
          "false removes the draft's signature, true sets it to the sending address's default. " +
            'Omit to keep the current one, or none, unless `from` changes. Plain-text drafts never ' +
            'get one.'
        ),
      subject: z.string().optional().describe('New subject'),
      to: z
        .array(z.object({ name: z.string().optional(), email: z.string() }))
        .optional()
        .describe('New recipients, replacing the current ones'),
      cc: z
        .array(z.object({ name: z.string().optional(), email: z.string() }))
        .optional()
        .describe('New CC recipients, replacing the current ones'),
      bcc: z
        .array(z.object({ name: z.string().optional(), email: z.string() }))
        .optional()
        .describe('New BCC recipients, replacing the current ones'),
      body: z
        .string()
        .optional()
        .describe(
          "New body, replacing all of the draft's own text, including unsaved edits in an open composer. The draft's signature is kept below it, so don't write one. HTML, or plain text for a plain-text draft. A reply's quote of the message it replies to is rebuilt below it. Not accepted for a forward."
        ),
    },
    'write',
    async ({ headerMessageId, from, signature, subject, to, cc, bcc, body }) => {
      if ([from, signature, subject, to, cc, bcc, body].every((value) => value === undefined)) {
        return errorResult(
          'Give at least one of from, signature, subject, to, cc, bcc or body to change'
        );
      }
      const notFound = `Draft with headerMessageId '${headerMessageId}' not found`;
      const found = await DatabaseStore.findBy<Message>(Message, { headerMessageId, draft: true });
      if (!(await isMessageVisible(found))) return errorResult(notFound);
      const refusal = draftEditRefusal(found);
      if (refusal) return errorResult(refusal);
      if (body !== undefined && found.forwardedHeaderMessageId) {
        return errorResult(
          "A forward's body can't be changed, since it holds the forwarded message. Change the subject or recipients only."
        );
      }

      // The session a composer edits, if one is open in this window, so neither overwrites the
      // other: the composer shows these changes, and keeps its own unsaved ones to other fields.
      const session = await DraftStore.sessionForClientId(headerMessageId);
      if (!session.draft()) return errorResult(notFound);

      const contacts = (list: { name?: string; email: string }[]) =>
        list.map((c) => new Contact({ name: c.name || '', email: c.email }));
      const changes: Partial<Message> = {};
      if (from !== undefined) {
        const { accountId } = session.draft();
        const account = AccountStore.accountForId(accountId);
        if (!account) return errorResult(`Account '${accountId}' not found`);
        const chosen = senderInAccount(account, from);
        if (chosen.error) return errorResult(chosen.error);
        changes.from = [chosen.sender];
      }
      if (subject !== undefined) changes.subject = subject;
      if (to) changes.to = contacts(to);
      if (cc) changes.cc = contacts(cc);
      if (bcc) changes.bcc = contacts(bcc);
      if (body !== undefined) {
        const revised = await revisedDraftBody(session.draft(), body);
        if (revised.error) return errorResult(revised.error);
        changes.body = revised.text;
      }
      const signed = signedDraftBody(session.draft(), changes, signature);
      if (signed !== undefined) changes.body = signed;

      session.changes.add(changes);
      await session.changes.commit();

      const draft = session.draft();
      return textResult({
        headerMessageId: draft.headerMessageId,
        accountId: draft.accountId,
        threadId: draft.threadId,
        from: draft.from[0]?.email,
        subject: draft.subject,
        files: draft.files.map(serializeFile),
      });
    }
  );

  // ── Write Tools ──

  defineTool(
    server,
    'archive_threads',
    'Archive one or more threads',
    { threadIds: z.array(z.string()).describe('Thread IDs to archive') },
    'write',
    async ({ threadIds }) => {
      const threads = await DatabaseStore.modelify<Thread>(Thread, threadIds);
      const err = assertThreadsAllowed(threads);
      if (err) return errorResult(err);

      const tasks = TaskFactory.tasksForArchiving({ threads, source: 'MCP' });
      for (const task of tasks) Actions.queueTask(task);

      return textResult({ archived: threadIds.length });
    }
  );

  defineTool(
    server,
    'trash_threads',
    'Move one or more threads to trash',
    { threadIds: z.array(z.string()).describe('Thread IDs to trash') },
    'write',
    async ({ threadIds }) => {
      const threads = await DatabaseStore.modelify<Thread>(Thread, threadIds);
      const err = assertThreadsAllowed(threads);
      if (err) return errorResult(err);

      const tasks = TaskFactory.tasksForMovingToTrash({ threads, source: 'MCP' });
      for (const task of tasks) Actions.queueTask(task);

      return textResult({ trashed: threadIds.length });
    }
  );

  defineTool(
    server,
    'move_to_folder',
    'Move threads to a specific folder',
    {
      threadIds: z.array(z.string()).describe('Thread IDs to move'),
      folderId: z.string().describe('Target folder ID'),
    },
    'write',
    async ({ threadIds, folderId }) => {
      const threads = await DatabaseStore.modelify<Thread>(Thread, threadIds);
      const err = assertThreadsAllowed(threads);
      if (err) return errorResult(err);

      const tasks = TaskFactory.tasksForThreadsByAccountId(threads, (accountThreads, accountId) => {
        // Skip accounts where the destination folder itself is excluded,
        // rather than moving mail into a folder the operator hid.
        if (!isFolderAllowed(accountId, folderId)) return null;
        const folder = CategoryStore.byId(accountId, folderId);
        if (!folder) return null;
        return new ChangeFolderTask({ folder, threads: accountThreads, source: 'MCP' });
      });
      if (tasks.length === 0) {
        return errorResult(`Folder '${folderId}' not found in these threads' accounts`);
      }
      for (const task of tasks) Actions.queueTask(task);

      const moved = tasks.reduce((n, t) => n + (t as ChangeFolderTask).threadIds.length, 0);
      return textResult({ moved, folderId });
    }
  );

  defineTool(
    server,
    'set_labels',
    'Add or remove labels from threads (Gmail only)',
    {
      threadIds: z.array(z.string()).describe('Thread IDs'),
      labelsToAdd: z.array(z.string()).optional().describe('Label IDs to add'),
      labelsToRemove: z.array(z.string()).optional().describe('Label IDs to remove'),
    },
    'write',
    async ({ threadIds, labelsToAdd, labelsToRemove }) => {
      const threads = await DatabaseStore.modelify<Thread>(Thread, threadIds);
      if (threads.length === 0) return errorResult('No threads found');

      const threadsErr = assertThreadsAllowed(threads);
      if (threadsErr) return errorResult(threadsErr);

      for (const t of threads) {
        const account = AccountStore.accountForId(t.accountId);
        if (!account || !account.usesLabels()) {
          return errorResult(`Account '${t.accountId}' does not use labels (not Gmail)`);
        }
      }

      const accountId = threads[0].accountId;
      for (const id of [...(labelsToAdd || []), ...(labelsToRemove || [])]) {
        if (!isFolderAllowed(accountId, id)) {
          return errorResult(`Access denied: label '${id}' is excluded from MCP access.`);
        }
      }

      const addLabels = (labelsToAdd || [])
        .map((id) => CategoryStore.byId(accountId, id))
        .filter((l): l is Label => l instanceof Label);

      const removeLabels = (labelsToRemove || [])
        .map((id) => CategoryStore.byId(accountId, id))
        .filter((l): l is Label => l instanceof Label);

      const task = new ChangeLabelsTask({
        labelsToAdd: addLabels,
        labelsToRemove: removeLabels,
        threads,
        source: 'MCP',
      });
      Actions.queueTask(task);

      return textResult({ updated: threadIds.length });
    }
  );

  defineTool(
    server,
    'set_unread',
    'Mark threads as read or unread',
    {
      threadIds: z.array(z.string()).describe('Thread IDs'),
      unread: z.boolean().describe('true to mark unread, false to mark read'),
    },
    'write',
    async ({ threadIds, unread }) => {
      const threads = await DatabaseStore.modelify<Thread>(Thread, threadIds);
      const err = assertThreadsAllowed(threads);
      if (err) return errorResult(err);

      const task = TaskFactory.taskForSettingUnread({ threads, unread, source: 'MCP' });
      Actions.queueTask(task);

      return textResult({ updated: threadIds.length, unread });
    }
  );

  defineTool(
    server,
    'set_starred',
    'Star or unstar threads',
    {
      threadIds: z.array(z.string()).describe('Thread IDs'),
      starred: z.boolean().describe('true to star, false to unstar'),
    },
    'write',
    async ({ threadIds, starred }) => {
      const threads = await DatabaseStore.modelify<Thread>(Thread, threadIds);
      const err = assertThreadsAllowed(threads);
      if (err) return errorResult(err);

      const task = new ChangeStarredTask({ threads, starred, source: 'MCP' });
      Actions.queueTask(task);

      return textResult({ updated: threadIds.length, starred });
    }
  );

  // ── Folder & Label Tools ──

  for (const kind of ['folder', 'label'] as CategoryKind[]) {
    const other = kind === 'folder' ? 'label' : 'folder';
    const accounts = kind === 'folder' ? 'non-Gmail accounts' : 'Gmail accounts';

    defineTool(
      server,
      `create_${kind}`,
      `Create a ${kind} on one of the ${accounts} (use create_${other} for the others). Separate nested ${kind}s with "/", e.g. "Receipts/2024". Returns the new ${kind}'s ID once the mail server has created it.`,
      {
        accountId: z.string().describe('The account to create it in'),
        name: z.string().min(1).describe(`Name of the ${kind}, with "/" between nested levels`),
      },
      'write',
      async ({ accountId, name }) => {
        const err = checkAccountAccess(accountId) || checkAccountCategoryKind(accountId, kind);
        if (err) return errorResult(err);
        return runCategoryTask(accountId, SyncbackCategoryTask.forCreating({ name, accountId }));
      }
    );

    defineTool(
      server,
      `rename_${kind}`,
      `Rename a user-created ${kind}; standard ${kind}s like Inbox or Sent can't be renamed. \`name\` is the new full name, with "/" between nested levels, so it can also move the ${kind} under a different parent.`,
      {
        accountId: z.string().describe('The account the ' + kind + ' belongs to'),
        [`${kind}Id`]: z.string().describe(`ID of the ${kind} to rename, from list_folders`),
        name: z.string().min(1).describe(`New full name, with "/" between nested levels`),
      },
      'write',
      async (args) => {
        const { accountId, name } = args;
        const categoryId: string = args[`${kind}Id`];
        const err = checkFolderAccess(accountId, categoryId);
        if (err) return errorResult(err);

        const category = CategoryStore.byId(accountId, categoryId);
        const Klass = kind === 'folder' ? Folder : Label;
        if (!(category instanceof Klass)) {
          return errorResult(
            `${capitalize(kind)} '${categoryId}' not found in account '${accountId}'`
          );
        }
        if (!category.isUserCategory()) {
          return errorResult(
            `'${category.displayName}' is a standard ${kind} and can't be renamed.`
          );
        }
        const nestedErr = checkNoExcludedDescendants(accountId, category);
        if (nestedErr) return errorResult(nestedErr);

        return runCategoryTask(
          accountId,
          SyncbackCategoryTask.forRenaming({ accountId, path: category.path, newName: name })
        );
      }
    );
  }

  // ── Send Tool ──

  defineTool(
    server,
    'send_draft',
    'Send an existing draft by its headerMessageId. Open and link tracking chosen when the draft was created are applied as it is sent.',
    { headerMessageId: z.string().describe('The headerMessageId of the draft to send') },
    'send',
    async ({ headerMessageId }) => {
      const draft = await DatabaseStore.findBy<Message>(Message, {
        headerMessageId,
        draft: true,
      }).include(Message.attributes.body);

      if (!(await isMessageVisible(draft))) {
        return errorResult(`Draft with headerMessageId '${headerMessageId}' not found`);
      }

      const task = SendDraftTask.forSending(draft, { silent: true });
      Actions.queueTask(task);
      await TaskQueue.waitForPerformLocal(task);

      return textResult({ sent: true, headerMessageId });
    }
  );

  // ── Send Later Tools ──

  defineTool(
    server,
    'schedule_send',
    'Schedule an existing draft to be sent automatically at a future date/time, equivalent to the "Send Later" composer button. The draft is sent once the scheduled time passes; use cancel_scheduled_send to undo.',
    {
      headerMessageId: z.string().describe('The headerMessageId of the draft to schedule'),
      sendAt: z.string().describe('ISO 8601 date-time in the future to send the draft at'),
      actionKey: z
        .string()
        .optional()
        .describe(
          "Optional send action key to use when the draft is sent (defaults to the account's default send action)"
        ),
    },
    'send',
    async ({ headerMessageId, sendAt, actionKey }) => {
      const sendAtDate = new Date(sendAt);
      if (isNaN(sendAtDate.getTime())) {
        return errorResult(`Invalid sendAt date: '${sendAt}'`);
      }
      if (sendAtDate.getTime() <= Date.now()) {
        return errorResult('sendAt must be in the future');
      }

      const draft = await DatabaseStore.findBy<Message>(Message, {
        headerMessageId,
        draft: true,
      });
      if (!(await isMessageVisible(draft))) {
        return errorResult(`Draft with headerMessageId '${headerMessageId}' not found`);
      }

      const task = SyncbackMetadataTask.forSaving({
        model: draft,
        pluginId: SEND_LATER_ID,
        value: {
          expiration: sendAtDate,
          actionKey: actionKey || SendActionsStore.DefaultSendActionKey,
        },
        undoValue: { expiration: null },
      });
      Actions.queueTask(task);
      await TaskQueue.waitForPerformLocal(task);

      return textResult({ scheduled: true, headerMessageId, sendAt: sendAtDate });
    }
  );

  defineTool(
    server,
    'cancel_scheduled_send',
    'Cancel a pending "Send Later" schedule on a draft so it will not be sent automatically. Errors if the draft has no active schedule.',
    { headerMessageId: z.string().describe('The headerMessageId of the draft') },
    'write',
    async ({ headerMessageId }) => {
      const draft = await DatabaseStore.findBy<Message>(Message, {
        headerMessageId,
        draft: true,
      });
      if (!(await isMessageVisible(draft))) {
        return errorResult(`Draft with headerMessageId '${headerMessageId}' not found`);
      }

      const metadata = draft.metadataForPluginId(SEND_LATER_ID) as SendLaterMetadata | null;
      if (!metadata || !metadata.expiration) {
        return errorResult(`Draft '${headerMessageId}' does not have a pending scheduled send`);
      }

      Actions.queueTask(
        SyncbackMetadataTask.forSaving({
          model: draft,
          pluginId: SEND_LATER_ID,
          value: { expiration: null },
        })
      );

      return textResult({ cancelled: true, headerMessageId });
    }
  );

  defineTool(
    server,
    'list_scheduled_sends',
    'List drafts that currently have a pending "Send Later" schedule, i.e. will be sent automatically at a future time.',
    { accountId: z.string().optional().describe('Restrict to a single account') },
    'read',
    async ({ accountId }) => {
      if (accountId) {
        const err = checkAccountAccess(accountId);
        if (err) return errorResult(err);
      }

      let dbQuery = DatabaseStore.findAll<Message>(Message)
        .where([Message.attributes.draft.equal(true)])
        .where(Message.attributes.pluginMetadata.contains(SEND_LATER_ID))
        .distinct();
      if (accountId) {
        dbQuery = dbQuery.where({ accountId });
      } else {
        const allowedIds = getAllowedAccountIds(AccountStore.accounts().map((a) => a.id));
        dbQuery = dbQuery.where(Message.attributes.accountId.in(allowedIds));
      }

      const drafts = await dbQuery;
      const now = new Date();

      const results = (await allowedMessages(drafts))
        .map((d) => ({
          draft: d,
          metadata: d.metadataForPluginId(SEND_LATER_ID) as SendLaterMetadata | null,
        }))
        .filter(({ metadata }) => metadata && metadata.expiration && metadata.expiration > now)
        .sort((a, b) => a.metadata.expiration.getTime() - b.metadata.expiration.getTime())
        .map(({ draft, metadata }) => ({
          headerMessageId: draft.headerMessageId,
          threadId: draft.threadId,
          subject: draft.subject,
          to: (draft.to || []).map((c) => ({ name: c.name, email: c.email })),
          accountId: draft.accountId,
          sendAt: metadata.expiration,
          actionKey: metadata.actionKey || null,
        }));

      return textResult(results);
    }
  );
  // ── Calendar Tools ──
  // The calendar writes take no guests and refuse events that have them, so they never email
  // anyone. They count as writes, except delete_event: destroying an event can't be undone.

  defineTool(
    server,
    'list_calendars',
    'List calendars. Each entry has the calendar `id` to pass to list_events and create_event, its `name`, the `accountId` it syncs through, and `readOnly` (events cannot be created on a read-only calendar, such as a subscribed holiday calendar).',
    { accountId: z.string().optional().describe('Restrict to a single account') },
    'read',
    async ({ accountId }) => {
      if (accountId) {
        const err = checkAccountAccess(accountId);
        if (err) return errorResult(err);
      }
      const query = DatabaseStore.findAll<Calendar>(Calendar);
      const calendars = await (accountId ? query.where({ accountId }) : query);
      return textResult(calendars.map(serializeCalendar).filter(notNull));
    }
  );

  defineTool(
    server,
    'list_events',
    `List the events on a calendar between two dates, with recurring events expanded into one entry per occurrence. Timed events have \`start\`/\`end\` in ISO 8601 with the user's UTC offset; all-day events have dates (YYYY-MM-DD) and an exclusive \`end\`, the day after the last day. \`id\` names one occurrence; \`eventId\` is the stored event (the whole series for a recurring one). The range can span at most ${MAX_EVENT_RANGE_DAYS} days.`,
    {
      calendarId: z.string().describe('Calendar ID from list_calendars'),
      start: z
        .string()
        .describe(
          "Start of the range: an ISO 8601 date-time, or a date (YYYY-MM-DD) meaning that day's start in the user's time zone"
        ),
      end: z.string().describe('End of the range (exclusive), in the same forms as `start`'),
    },
    'read',
    async ({ calendarId, start, end }) => {
      const calendar = await findAllowedCalendar(calendarId);
      if (!calendar) return errorResult(`Calendar '${calendarId}' not found`);

      const startDate = parseDateInput(start);
      const endDate = parseDateInput(end);
      if (!startDate || !endDate) return errorResult('start and end must be ISO 8601 dates');
      const startUnix = Math.floor(startDate.getTime() / 1000);
      const endUnix = Math.floor(endDate.getTime() / 1000);
      if (endUnix <= startUnix) return errorResult('end must be after start');
      if (endUnix - startUnix > MAX_EVENT_RANGE_DAYS * 86400) {
        return errorResult(`The range can span at most ${MAX_EVENT_RANGE_DAYS} days`);
      }

      const rows = await DatabaseStore.findAll<Event>(Event)
        .where(CalendarUtils.eventsInRangeMatcher(startUnix, endUnix))
        .where({ calendarId: calendar.id });
      const occurrences = occurrencesForEvents(rows, { startUnix, endUnix }).sort(
        (a, b) => occurrenceStartUnix(a) - occurrenceStartUnix(b)
      );
      return textResult(occurrences.map(serializeEventOccurrence).filter(notNull));
    }
  );

  defineTool(
    server,
    'create_event',
    "Create an event on a calendar, as the calendar's New Event does: a timed event gets an alert 10 minutes before, an all-day event gets none (on Google this overrides the calendar's default reminders). It has no guests, so no invitations are sent. Give `start` and `end` as ISO 8601 date-times for a timed event (without an offset they are read in the user's time zone), or as dates (YYYY-MM-DD) for an all-day event, whose `end` is exclusive: the day after the last day (an `end` equal to `start` also makes a one-day event).",
    {
      calendarId: z.string().describe('Calendar ID from list_calendars; it must not be read-only'),
      title: z.string().min(1).describe('Event title'),
      start: z.string().describe('Start: an ISO 8601 date-time, or a date for an all-day event'),
      end: z.string().describe('End: an ISO 8601 date-time, or a date for an all-day event'),
      description: z.string().optional().describe('Event notes'),
      location: z.string().optional().describe('Event location'),
      isAllDay: z
        .boolean()
        .optional()
        .describe('Whether the event is all-day (default: true when start and end are dates)'),
    },
    'write',
    async ({ calendarId, title, start, end, description, location, isAllDay: allDay }) => {
      const calendar = await findAllowedCalendar(calendarId);
      if (!calendar) return errorResult(`Calendar '${calendarId}' not found`);
      if (calendar.readOnly) {
        return errorResult(`Calendar '${calendar.name}' is read-only, so events can't be added`);
      }

      const startDate = parseDateInput(start);
      const endDate = parseDateInput(end);
      if (!startDate || !endDate) return errorResult('start and end must be ISO 8601 dates');
      const isAllDay = allDay ?? (DATE_ONLY.test(start) && DATE_ONLY.test(end));
      // An all-day end equal to its start is read as that one day (ics-event-helpers
      // createAllDayEndTime); a timed event needs some length.
      if (isAllDay ? endDate < startDate : endDate <= startDate) {
        return errorResult('end must be after start');
      }

      const { event, task } = queueNewCalendarEvent({
        summary: title,
        start: startDate,
        end: endDate,
        isAllDay,
        calendarId: calendar.id,
        accountId: calendar.accountId,
        description,
        location,
      });
      // The sync engine gives a new event its id while running the task locally, and writes
      // it back onto the task (Mailspring-Sync TaskProcessor::performLocalSyncbackEvent).
      const performed = await TaskQueue.waitForPerformLocal(task);
      if (performed.error) {
        return errorResult(`The event could not be created: ${JSON.stringify(performed.error)}`);
      }
      event.id = performed.event?.id;

      const [created] = occurrencesForEvents([event], {
        startUnix: event.recurrenceStart,
        endUnix: Math.max(event.recurrenceEnd, event.recurrenceStart + 1),
      });
      return textResult({ ...serializeEventOccurrence(created), icsuid: event.icsuid });
    }
  );

  defineTool(
    server,
    'update_event',
    "Change an event's title, times, notes or location, as editing it in the calendar does, and return the changed occurrence. `id` is an occurrence `id` from list_events. Give only what changes; new times take the same forms as create_event, and a new `start` alone keeps the duration. For a recurring event, `scope` picks one occurrence or the whole series; new times for the series move every occurrence by as much as this one moves. Events with guests are refused, since changing them would email the guests.",
    {
      id: z.string().describe('Occurrence ID from list_events'),
      scope: z.enum(['occurrence', 'series']).describe(SCOPE_DESCRIPTION),
      title: z.string().min(1).optional().describe('New title'),
      start: z.string().optional().describe('New start: an ISO 8601 date-time, or a date'),
      end: z.string().optional().describe('New end: an ISO 8601 date-time, or a date (exclusive)'),
      description: z.string().optional().describe('New notes ("" clears them)'),
      location: z.string().optional().describe('New location ("" clears it)'),
      isAllDay: z
        .boolean()
        .optional()
        .describe('Whether the event is all-day (default: true when the new times are dates)'),
    },
    'write',
    async ({ id, scope, title, start, end, description, location, isAllDay: allDay }) => {
      const found = await findWritableOccurrence(id);
      if (typeof found === 'string') return errorResult(found);
      const { row, master, occurrence, isSeries } = found;
      const toSeries = isSeries && scope === 'series';

      const edits: EventPropertyEdit[] = [];
      if (title !== undefined) edits.push({ property: 'summary', value: title });
      if (description !== undefined) edits.push({ property: 'description', value: description });
      if (location !== undefined) edits.push({ property: 'location', value: location });

      let times: ReturnType<typeof occurrenceTimes> | undefined;
      if (start !== undefined || end !== undefined || allDay !== undefined) {
        // The series' times are written from its master, which places this occurrence at its
        // slot when the occurrence was moved as a row of its own.
        if (toSeries && row !== master) {
          return errorResult(
            "This occurrence was moved on its own, so the series' times can't be set from it. Use the id of an occurrence that wasn't moved."
          );
        }
        const current = occurrenceTimes(occurrence);
        const startDate =
          start === undefined ? new Date(current.start * 1000) : parseDateInput(start);
        const endDate =
          end !== undefined
            ? parseDateInput(end)
            : startDate && new Date(startDate.getTime() + (current.end - current.start) * 1000);
        if (!startDate || !endDate) return errorResult('start and end must be ISO 8601 dates');
        const given = [start, end].filter((v) => v !== undefined);
        const isAllDay =
          allDay ?? (given.length ? given.every((v) => DATE_ONLY.test(v)) : current.isAllDay);
        if (isAllDay ? endDate < startDate : endDate <= startDate) {
          return errorResult('end must be after start');
        }
        times = {
          start: Math.floor(startDate.getTime() / 1000),
          end: Math.floor(endDate.getTime() / 1000),
          isAllDay,
        };
      }
      if (!edits.length && !times) return errorResult('Nothing to change');

      const target = toSeries ? master : row;
      const slot = isSeries ? occurrenceSlot(occurrence) : undefined;
      const unmoved = toSeries ? occurrenceForRecurrenceId([master], slot) : occurrence;
      const task = modifyEventChange(
        target,
        { times, edits, slot },
        toSeries ? 'all-occurrences' : 'this-occurrence'
      );
      const performed = await TaskQueue.waitForPerformLocal(task);
      if (performed.error) {
        return errorResult(`The event could not be changed: ${JSON.stringify(performed.error)}`);
      }

      let updated: EventOccurrence | undefined;
      if (target.isRecurrenceException() || !isSeries) {
        updated = occurrenceForId(target, target.id);
      } else {
        // A moved occurrence keeps its own times when its series moves, and only its slot goes
        // along, so it is looked up by slot when nothing starts where the new times put it.
        const from = occurrenceStartUnix(unmoved ?? occurrence);
        const landed = !times ? from : times.isAllDay ? dayStart(times.start) : times.start;
        updated =
          occurrenceForId(target, CalendarUtils.occurrenceId(target.id, landed)) ??
          occurrenceForRecurrenceId([target], toSeries ? slot + landed - from : slot);
      }
      if (!updated) {
        return errorResult(`Event '${id}' was changed, but list_events must be used to read it`);
      }
      return textResult(serializeEventOccurrence(updated));
    }
  );

  defineTool(
    server,
    'delete_event',
    "Delete an event, as the calendar's Delete does. `id` is an occurrence `id` from list_events. For a recurring event, `scope` picks one occurrence (which can be undone in Mailspring) or the whole series. Deleting a one-off event or a series can't be undone, so this tool needs Full Access. Events with guests are refused, since deleting them would email the guests.",
    {
      id: z.string().describe('Occurrence ID from list_events'),
      scope: z.enum(['occurrence', 'series']).describe(SCOPE_DESCRIPTION),
    },
    'send',
    async ({ id, scope }) => {
      const found = await findWritableOccurrence(id);
      if (typeof found === 'string') return errorResult(found);
      const { row, master, occurrence, isSeries } = found;

      // One occurrence is cancelled on its master, a moved one too: its row and the master
      // share one resource on the server, so destroying the row would take the series.
      const onlyOccurrence = isSeries && scope === 'occurrence';
      let task: SyncbackEventTask | DestroyEventTask | null;
      if (onlyOccurrence) {
        task = deleteOccurrences(master, [{ occurrence, event: row }]);
        if (!task) return errorResult(`Event '${id}' was not found in its series`);
      } else {
        task = DestroyEventTask.forRemoving({ events: [master] });
        Actions.queueTask(task);
      }
      const performed = await TaskQueue.waitForPerformLocal(task);
      if (performed.error) {
        return errorResult(`The event could not be deleted: ${JSON.stringify(performed.error)}`);
      }
      return textResult({
        deleted: onlyOccurrence ? 'occurrence' : isSeries ? 'series' : 'event',
        id,
        eventId: master.id,
      });
    }
  );
}
