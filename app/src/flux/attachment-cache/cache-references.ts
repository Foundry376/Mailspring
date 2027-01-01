import DatabaseStore from '../stores/database-store';
import TaskQueue from '../stores/task-queue';
import DraftStore from '../stores/draft-store';
import { Message } from '../models/message';
import { Matcher } from '../attributes/matcher';
import { SendDraftTask } from '../tasks/send-draft-task';

// Lowercase keys, matching the cache directory names. `owned` is false when the File row has no
// message, so the sync engine cannot re-download the copy and nothing vouches for it.
export interface ReferenceSnapshot {
  draftFileIds: Set<string>;
  outgoingFileIds: Set<string>;
  fileRows: Map<string, { ids: Set<string>; owned: boolean }>;
}

export const EMPTY_REFERENCES: ReferenceSnapshot = {
  draftFileIds: new Set(),
  outgoingFileIds: new Set(),
  fileRows: new Map(),
};

export interface LiveFileReferences {
  draftFileIds: Set<string>;
  outgoingFileIds: Set<string>;
}

// `draft = 1`, not the `draft != 0` that equal(true) builds: only the equality form matches the partial
// indexes MessageListDraftIndex and MessageListUnifiedDraftIndex. The sync engine stores draft as 0 or 1
// (MailStore.cpp reads it with getInt() != 0), so both forms select the same rows.
const DRAFT_ROWS = new Matcher(Message.attributes.draft, '=', 1);

// Cheap enough to run before every deletion: only drafts and queued sends, not the File table.
// Every draft file reference counts, including references from older drafts that still point at
// a synced file id, and every file of a queued send, since the sync engine reads them at send time.
export async function loadLiveFileReferences(): Promise<LiveFileReferences> {
  const drafts = await DatabaseStore.findAll<Message>(Message, [DRAFT_ROWS]);
  const draftFileIds = new Set<string>();
  for (const draft of drafts) {
    (draft.files || []).forEach((file) => draftFileIds.add(file.id.toLowerCase()));
  }
  for (const session of Object.values(DraftStore._draftSessions)) {
    (session.draft()?.files || []).forEach((file) => draftFileIds.add(file.id.toLowerCase()));
  }

  const outgoingFileIds = new Set<string>();
  for (const task of TaskQueue.queue()) {
    if (task instanceof SendDraftTask && task.draft) {
      (task.draft.files || []).forEach((file) => outgoingFileIds.add(file.id.toLowerCase()));
    }
  }

  return { draftFileIds, outgoingFileIds };
}

export async function loadReferenceSnapshot(): Promise<ReferenceSnapshot> {
  return { ...(await loadLiveFileReferences()), fileRows: await loadFileRows() };
}

// One scan of the File table. Its `messageId` lives in the JSON data column, not a queryable column.
export async function loadFileRows(): Promise<ReferenceSnapshot['fileRows']> {
  const rows = (await DatabaseStore._query(
    `SELECT File.id, json_extract(File.data, '$.messageId') AS messageId,
      EXISTS (SELECT 1 FROM MessageFolder
        INNER JOIN Message ON Message.id = MessageFolder.messageId
        WHERE Message.id = json_extract(File.data, '$.messageId')
        AND Message.accountId = File.accountId AND MessageFolder.remoteUID > 0) AS recoverable
      FROM File`
  )) as { id: string; messageId: string | null; recoverable: number }[];
  const fileRows = new Map<string, { ids: Set<string>; owned: boolean }>();
  for (const row of rows) {
    const key = String(row.id).toLowerCase();
    const entry = fileRows.get(key) || { ids: new Set<string>(), owned: true };
    entry.ids.add(row.id);
    entry.owned =
      entry.owned &&
      row.recoverable === 1 &&
      typeof row.messageId === 'string' &&
      row.messageId.length > 0;
    fileRows.set(key, entry);
  }
  return fileRows;
}
