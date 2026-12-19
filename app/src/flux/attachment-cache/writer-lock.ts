import path from 'path';
import Sqlite3 from 'better-sqlite3';

// Separate from the mail database. OS locks disappear on process exit, including crashes.
export function tryExcludeSyncWriters(root: string): (() => void) | null {
  const db = new Sqlite3(path.join(path.dirname(root), 'attachment-cache-lock.sqlite'), {
    timeout: 0,
  });
  try {
    if (db.pragma('journal_mode', { simple: true }) !== 'delete') {
      throw new Error('Attachment cleanup requires rollback-journal coordination.');
    }
    db.exec('BEGIN EXCLUSIVE');
    return () => db.close();
  } catch (error) {
    db.close();
    if (error.code === 'SQLITE_BUSY' || error.code === 'SQLITE_LOCKED') {
      return null;
    }
    throw error;
  }
}
