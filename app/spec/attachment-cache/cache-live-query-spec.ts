import Sqlite3 from 'better-sqlite3';
import { Matcher } from '../../src/flux/attributes/matcher';
import { Message } from '../../src/flux/models/message';

// Same table and partial indexes the sync engine creates (mailsync MailSync/constants.h).
function messageDatabase() {
  const db = new Sqlite3(':memory:');
  db.exec(`
    CREATE TABLE Message (id VARCHAR(40) PRIMARY KEY, accountId VARCHAR(8), version INTEGER,
      data TEXT, headerMessageId VARCHAR(255), gMsgId VARCHAR(255), gThrId VARCHAR(255),
      subject VARCHAR(500), date DATETIME, draft TINYINT(1), unread TINYINT(1), starred TINYINT(1),
      replyToHeaderMessageId VARCHAR(255), threadId VARCHAR(40));
    CREATE INDEX MessageListDraftIndex ON Message(accountId, date DESC) WHERE draft = 1;
    CREATE INDEX MessageListUnifiedDraftIndex ON Message(date DESC) WHERE draft = 1;
  `);
  return db;
}

describe('live draft query', function () {
  it('reads drafts through the partial draft index instead of scanning every message', function () {
    const db = messageDatabase();
    const where = new Matcher(Message.attributes.draft, '=', 1).whereSQL(Message);

    const plan = db
      .prepare<[], { detail: string }>(
        `EXPLAIN QUERY PLAN SELECT Message.data FROM Message WHERE ${where} ORDER BY Message.date ASC`
      )
      .all()
      .map((row) => row.detail)
      .join(' | ');

    expect(plan).toContain('MessageListUnifiedDraftIndex');
    expect(plan).not.toMatch(/SCAN Message(?! USING)/);
  });

  it('selects the same rows as the equal(true) form for engine-written 0/1 values', function () {
    const db = messageDatabase();
    const insert = db.prepare(`INSERT INTO Message (id, draft, date) VALUES (?, ?, ?)`);
    [
      ['m1', 0],
      ['m2', 1],
      ['m3', 1],
      ['m4', null],
    ].forEach(([id, draft], index) => insert.run(id, draft, index));

    const exact = db
      .prepare<[], { id: string }>(
        `SELECT id FROM Message WHERE ${new Matcher(Message.attributes.draft, '=', 1).whereSQL(Message)}`
      )
      .all()
      .map((row) => row.id);
    const equalTrue = db
      .prepare<[], { id: string }>(
        `SELECT id FROM Message WHERE ${Message.attributes.draft.equal(true).whereSQL(Message)}`
      )
      .all()
      .map((row) => row.id);

    expect(exact.sort()).toEqual(['m2', 'm3']);
    expect(equalTrue.sort()).toEqual(exact);
  });
});
