import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Sqlite3 from 'better-sqlite3';
import DatabaseStore from '../../src/flux/stores/database-store';
import {
  AttachmentCacheManager,
  CacheRunReport,
} from '../../src/flux/attachment-cache/cache-manager';
import { LeaseRegistry } from '../../src/flux/attachment-cache/lease-registry';
import {
  loadFileRows,
  loadLiveFileReferences,
  loadReferenceSnapshot,
} from '../../src/flux/attachment-cache/cache-references';
import { inventoryCache } from '../../src/flux/attachment-cache/cache-inventory';
import { tryExcludeSyncWriters } from '../../src/flux/attachment-cache/writer-lock';
import { useRealTimers } from './cache-fixtures';

// Opt-in: ATTACHMENT_CACHE_BENCH=1 npm test -- --spec-file-pattern='cache-bench'
// Every file and database row lives in a fresh temporary directory. Nothing under the
// Mailspring profile is opened, and no server request is made.
const ENABLED = process.env.ATTACHMENT_CACHE_BENCH === '1';
const describeBench = ENABLED ? describe : xdescribe;

const COPIES = Number(process.env.BENCH_COPIES || 66000);
const MESSAGES = Number(process.env.BENCH_MESSAGES || 150000);
const CONTENTION_COPIES = Number(process.env.BENCH_CONTENTION_COPIES || 3000);
const DRAFTS = 122;
const ACCOUNT = 'acc0000001';
const OUT = process.env.ATTACHMENT_CACHE_BENCH_OUT || '';
const MINUTE = 60 * 1000;

// The spec runner replaces setTimeout; the original is looked up at call time, not at import.
const realSetTimeout = (callback: () => void, ms: number) =>
  (window as any).originalSetTimeout(callback, ms);
const sleepReal = (ms: number) => new Promise<void>((resolve) => realSetTimeout(resolve, ms));

// Mirrors the protection decisions the fixture is built to produce.
const fileIdFor = (i: number) =>
  crypto.createHash('sha1').update(`copy-${i}`).digest('hex').slice(0, 24);
const isDraftCopy = (i: number) => i < DRAFTS;
const isUnownedCopy = (i: number) => i >= DRAFTS && i % 50 === 7;
const isEligibleCopy = (i: number) => !isDraftCopy(i) && !isUnownedCopy(i);

interface Fixture {
  dir: string;
  root: string;
  dbPath: string;
  copies: number;
  expectedCandidates: number;
  expectedDraftSkips: number;
  expectedUnownedSkips: number;
}

function makeFixture(dir: string, copies: number): Fixture {
  const root = path.join(dir, 'files');
  const dbPath = path.join(dir, 'edgehill.bench.db');
  fs.mkdirSync(root, { recursive: true });

  const db = new Sqlite3(dbPath);
  db.pragma('page_size = 4096');
  db.pragma('journal_mode = WAL');
  // Same table shapes and partial indexes the sync engine creates (mailsync constants.h, V10 schema).
  db.exec(`
    CREATE TABLE Message (id VARCHAR(40) PRIMARY KEY, accountId VARCHAR(8), version INTEGER,
      data TEXT, headerMessageId VARCHAR(255), gMsgId VARCHAR(255), gThrId VARCHAR(255),
      subject VARCHAR(500), date DATETIME, draft TINYINT(1), unread TINYINT(1), starred TINYINT(1),
      replyToHeaderMessageId VARCHAR(255), threadId VARCHAR(40));
    CREATE INDEX MessageListThreadIndex ON Message(threadId, date ASC);
    CREATE INDEX MessageListHeaderMsgIdIndex ON Message(headerMessageId);
    CREATE INDEX MessageListDraftIndex ON Message(accountId, date DESC) WHERE draft = 1;
    CREATE INDEX MessageListUnifiedDraftIndex ON Message(date DESC) WHERE draft = 1;
    CREATE TABLE MessageFolder (rowid INTEGER PRIMARY KEY, accountId VARCHAR(8) NOT NULL,
      messageId VARCHAR(40) NOT NULL, folderId VARCHAR(40) NOT NULL, remoteUID INTEGER NOT NULL,
      unread TINYINT(1) NOT NULL DEFAULT 0, starred TINYINT(1) NOT NULL DEFAULT 0,
      draft TINYINT(1) NOT NULL DEFAULT 0, remoteXGMLabels TEXT NOT NULL DEFAULT '[]',
      pendingFolderId VARCHAR(40) NULL);
    CREATE INDEX MessageFolderMessageIndex ON MessageFolder (messageId);
    CREATE TABLE File (id VARCHAR(40) PRIMARY KEY, version INTEGER, data BLOB,
      accountId VARCHAR(8), filename TEXT);
  `);

  const insertMessage = db.prepare(
    `INSERT INTO Message (id, accountId, version, data, subject, date, draft, unread, starred, threadId)
     VALUES (?, ?, 1, ?, 'bench subject', ?, ?, 0, 0, ?)`
  );
  const insertFolder = db.prepare(
    `INSERT INTO MessageFolder (accountId, messageId, folderId, remoteUID, draft) VALUES (?, ?, 'folder-inbox', ?, ?)`
  );
  const insertFile = db.prepare(
    `INSERT INTO File (id, version, data, accountId, filename) VALUES (?, 1, ?, ?, ?)`
  );
  const fileJson = (fileId: string, messageId: string, name: string) =>
    JSON.stringify({
      __cls: 'File',
      id: fileId,
      messageId,
      accountId: ACCOUNT,
      filename: name,
      size: 1000,
      contentType: 'application/pdf',
    });

  db.transaction(() => {
    for (let i = 0; i < copies; i++) {
      const fileId = fileIdFor(i);
      const name = `report-${i}.pdf`;
      const messageId = isUnownedCopy(i) ? `gone${i}` : `fm${i}`;
      insertFile.run(fileId, fileJson(fileId, messageId, name), ACCOUNT, name);
      if (!isUnownedCopy(i)) {
        const files = [JSON.parse(fileJson(fileId, messageId, name))];
        insertMessage.run(
          messageId,
          ACCOUNT,
          JSON.stringify({
            __cls: 'Message',
            id: messageId,
            accountId: ACCOUNT,
            draft: false,
            files,
            body: 'x'.repeat(200),
          }),
          1700000000 + i,
          0,
          `t${i}`
        );
        insertFolder.run(ACCOUNT, messageId, i + 1, 0);
      }
    }
    for (let i = 0; i < DRAFTS; i++) {
      const fileId = fileIdFor(i);
      insertMessage.run(
        `dr${i}`,
        ACCOUNT,
        JSON.stringify({
          __cls: 'Message',
          id: `dr${i}`,
          accountId: ACCOUNT,
          draft: true,
          files: [{ __cls: 'File', id: fileId }],
        }),
        1700000000 + i,
        1,
        `dt${i}`
      );
      insertFolder.run(ACCOUNT, `dr${i}`, 0, 1);
    }
    const filler = Math.max(0, MESSAGES - copies - DRAFTS);
    for (let k = 0; k < filler; k++) {
      insertMessage.run(
        `f${k}`,
        ACCOUNT,
        JSON.stringify({
          __cls: 'Message',
          id: `f${k}`,
          accountId: ACCOUNT,
          draft: false,
          files: [],
          body: 'y'.repeat(200),
        }),
        1600000000 + k,
        0,
        `ft${k}`
      );
      insertFolder.run(ACCOUNT, `f${k}`, k + 1, 0);
    }
  })();
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.close();

  for (let i = 0; i < copies; i++) {
    const fileId = fileIdFor(i);
    const copyDir = path.join(root, fileId.slice(0, 2), fileId.slice(2, 4), fileId);
    fs.mkdirSync(copyDir, { recursive: true });
    fs.writeFileSync(path.join(copyDir, `report-${i}.pdf`), Buffer.alloc(1000, 7));
    if (i % 10 === 3) {
      fs.writeFileSync(path.join(copyDir, `report-${i}.pdf.png`), Buffer.alloc(100, 1));
    }
  }

  let expectedCandidates = 0;
  let expectedUnownedSkips = 0;
  for (let i = 0; i < copies; i++) {
    if (isEligibleCopy(i)) expectedCandidates++;
    if (isUnownedCopy(i)) expectedUnownedSkips++;
  }
  return {
    dir,
    root,
    dbPath,
    copies,
    expectedCandidates,
    expectedDraftSkips: Math.min(DRAFTS, copies),
    expectedUnownedSkips,
  };
}

interface SqlStat {
  label: string;
  count: number;
  totalMs: number;
  maxMs: number;
  plan?: string;
}

// Wraps DatabaseStore's single execution point without changing what it runs.
function recordSql(sink: Map<string, SqlStat>) {
  const store = DatabaseStore as any;
  const original = store._executeLocally;
  store._executeLocally = async function (query: string, values: any[]) {
    const started = performance.now();
    try {
      return await original.call(this, query, values);
    } finally {
      const ms = performance.now() - started;
      const key = query.replace(/\s+/g, ' ').trim();
      let stat = sink.get(key);
      if (!stat) {
        stat = {
          label: /FROM File\b/.test(key)
            ? 'file-scan'
            : /FROM Message\b/.test(key)
              ? 'message-scan'
              : 'other',
          count: 0,
          totalMs: 0,
          maxMs: 0,
        };
        if (query.startsWith('SELECT')) {
          stat.plan = store._db
            .prepare(`EXPLAIN QUERY PLAN ${query}`)
            .all(values)
            .map((row: any) => row.detail)
            .join(' | ');
        }
        sink.set(key, stat);
      }
      stat.count++;
      stat.totalMs += ms;
      stat.maxMs = Math.max(stat.maxMs, ms);
    }
  };
  return () => {
    store._executeLocally = original;
  };
}

function startStallMonitor() {
  const interval = 10;
  let last = performance.now();
  let maxStallMs = 0;
  let stallsOver50ms = 0;
  let running = true;
  const tick = () => {
    const now = performance.now();
    const stall = Math.max(0, now - last - interval);
    maxStallMs = Math.max(maxStallMs, stall);
    if (stall > 50) stallsOver50ms++;
    last = now;
    if (running) realSetTimeout(tick, interval);
  };
  realSetTimeout(tick, interval);
  return () => {
    running = false;
    return { maxStallMs: Math.round(maxStallMs), stallsOver50ms };
  };
}

function lockStatsRecorder() {
  const stats = { attempts: 0, busy: 0, acquired: 0, maxHoldMs: 0, totalHoldMs: 0 };
  const acquire = (root: string) => {
    stats.attempts++;
    const release = tryExcludeSyncWriters(root);
    if (!release) {
      stats.busy++;
      return null;
    }
    stats.acquired++;
    const started = performance.now();
    return () => {
      const held = performance.now() - started;
      stats.totalHoldMs += held;
      stats.maxHoldMs = Math.max(stats.maxHoldMs, held);
      release();
    };
  };
  return { stats, acquire };
}

function managerFor(fixture: Fixture, acquireWriterLock: any, timing: any = {}) {
  return new AttachmentCacheManager({
    root: fixture.root,
    registry: new LeaseRegistry(),
    now: () => Date.now(),
    loadReferences: loadReferenceSnapshot,
    loadLiveReferences: loadLiveFileReferences,
    retentionSettings: () => ({ enabled: false, maxGigabytes: 5, maxAgeDays: 30 }),
    acquireWriterLock,
    deletionTiming: timing,
  });
}

function summarize(report: CacheRunReport) {
  const skippedByReason: Record<string, number> = {};
  for (const skip of report.skipped) {
    skippedByReason[skip.reason] = (skippedByReason[skip.reason] || 0) + 1;
  }
  return {
    mode: report.mode,
    protectedByReason: report.protectedByReason,
    candidateCount: report.candidateCount,
    processedCount: report.processedCount,
    deletedCount: report.deletedCount,
    reclaimedBytes: report.reclaimedBytes,
    skippedCount: report.skipped.length,
    skippedByReason,
    stopped: report.stopped,
    error: report.error,
  };
}

// Runs one manager pass and records what the process did during it.
async function measure(
  label: string,
  run: () => Promise<CacheRunReport>,
  lock: ReturnType<typeof lockStatsRecorder>
) {
  const sql = new Map<string, SqlStat>();
  const restoreSql = recordSql(sql);
  const stopStalls = startStallMonitor();
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  let report: CacheRunReport | null = null;
  try {
    report = await run();
  } finally {
    restoreSql();
  }
  const wallMs = performance.now() - wallStart;
  const cpu = process.cpuUsage(cpuStart);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  const result = {
    label,
    wallMs: Math.round(wallMs),
    cpuMs: Math.round(cpuMs),
    cpuPctOfWall: Math.round((cpuMs / wallMs) * 1000) / 10,
    ...stopStalls(),
    lock: {
      ...lock.stats,
      maxHoldMs: Math.round(lock.stats.maxHoldMs),
      totalHoldMs: Math.round(lock.stats.totalHoldMs),
    },
    sql: [...sql.values()].map((stat) => ({
      ...stat,
      totalMs: Math.round(stat.totalMs),
      maxMs: Math.round(stat.maxMs * 10) / 10,
    })),
    report: report ? summarize(report) : null,
  };
  lock.stats.attempts = lock.stats.busy = lock.stats.acquired = 0;
  lock.stats.maxHoldMs = lock.stats.totalHoldMs = 0;
  return result;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

describeBench(
  'attachment cache benchmark (synthetic fixture, real DatabaseStore and deleter)',
  function () {
    const fixtureDirs: string[] = [];

    // Opens the fixture the way DatabaseStore.open does, minus its 'ready' event: other stores would
    // then query tables this synthetic database does not have.
    function openFixtureDatabase(dbPath: string) {
      const dbStore = DatabaseStore as any;
      if (dbStore._db) {
        dbStore._db.close();
      }
      const db = new Sqlite3(dbPath, { readonly: true, timeout: 10000 });
      db.pragma('main.cache_size = 20000');
      db.pragma('main.synchronous = NORMAL');
      db.pragma('mmap_size = 2147418112');
      dbStore._preparedStatementCache.clear();
      dbStore._db = db;
      dbStore._open = true;
    }

    async function runBench() {
      // The master beforeEach stubs DatabaseStore._query for every spec; the benchmark needs the real one.
      const queryStub = (DatabaseStore as any)._query;
      if (queryStub && queryStub.andCallThrough) queryStub.andCallThrough();
      const base = fs.mkdtempSync(path.join(os.tmpdir(), 'attachment-cache-bench-'));
      fixtureDirs.push(base);
      const report: any = {
        generatedAt: new Date().toISOString(),
        host: {
          platform: process.platform,
          arch: process.arch,
          cpus: os.cpus()[0].model,
          cores: os.cpus().length,
        },
        electron: process.versions.electron,
        copies: COPIES,
        messages: MESSAGES,
        drafts: DRAFTS,
      };

      const mainFixture = makeFixture(path.join(base, 'main'), COPIES);
      report.fixture = {
        expectedCandidates: mainFixture.expectedCandidates,
        expectedDraftSkips: mainFixture.expectedDraftSkips,
        expectedUnownedSkips: mainFixture.expectedUnownedSkips,
        dbBytes: fs.statSync(mainFixture.dbPath).size,
      };
      openFixtureDatabase(mainFixture.dbPath);

      // Per-call cost of the three reads the deleter and planner depend on.
      const liveTimes: number[] = [];
      for (let i = 0; i < 30; i++) {
        const started = performance.now();
        await loadLiveFileReferences();
        liveTimes.push(performance.now() - started);
      }
      const fileRowTimes: number[] = [];
      for (let i = 0; i < 3; i++) {
        const started = performance.now();
        await loadFileRows();
        fileRowTimes.push(performance.now() - started);
      }
      const walkStarted = performance.now();
      const entries = await inventoryCache(mainFixture.root);
      report.micro = {
        liveReferencesMedianMs: Math.round(median(liveTimes) * 100) / 100,
        liveReferencesMaxMs: Math.round(Math.max(...liveTimes) * 100) / 100,
        fileRowsMs: fileRowTimes.map((ms) => Math.round(ms)),
        inventoryMs: Math.round(performance.now() - walkStarted),
        inventoryEntries: entries.length,
      };

      const lock = lockStatsRecorder();
      const manager = managerFor(mainFixture, lock.acquire);
      report.preview = await measure('preview', () => manager.run('preview'), lock);
      report.clear = await measure('clear', () => manager.run('clear'), lock);
      // Draft-owned and unowned copies are planned as protected, so they must still be on disk.
      const keptOnDisk = (ids: number[]) =>
        ids.every((i) => {
          const id = fileIdFor(i);
          return fs.existsSync(path.join(mainFixture.root, id.slice(0, 2), id.slice(2, 4), id));
        });
      const draftIds = Array.from({ length: DRAFTS }, (_, i) => i);
      const unownedIds = Array.from({ length: COPIES }, (_, i) => i).filter(isUnownedCopy);
      report.clear.verified =
        report.clear.report.candidateCount === mainFixture.expectedCandidates &&
        report.clear.report.deletedCount === mainFixture.expectedCandidates &&
        keptOnDisk(draftIds) &&
        keptOnDisk(unownedIds);

      // Contention fixture: a sync reader holds the shared lock, like an engine transaction.
      const contention = makeFixture(path.join(base, 'contention'), CONTENTION_COPIES);
      openFixtureDatabase(contention.dbPath);
      const lockPath = path.join(path.dirname(contention.root), 'attachment-cache-lock.sqlite');
      // Holds a SHARED lock, the way an engine read transaction does, until released.
      const holdReader = (lockFile: string) => {
        const reader = new Sqlite3(lockFile, { timeout: 0 });
        reader.exec('BEGIN');
        reader.prepare('SELECT count(*) AS n FROM sqlite_master').get();
        return () => {
          reader.exec('COMMIT');
          reader.close();
        };
      };

      const waitLock = lockStatsRecorder();
      const waitManager = managerFor(contention, waitLock.acquire);
      const releaseWait = holdReader(lockPath);
      realSetTimeout(releaseWait, 12 * 1000);
      const waitStarted = performance.now();
      const waited: any = await measure(
        'clear-while-sync-holds-lock-12s',
        () => waitManager.run('clear'),
        waitLock
      );
      waited.totalWaitedMs = Math.round(performance.now() - waitStarted);
      waited.clearedAll = waited.report.deletedCount === contention.expectedCandidates;
      report.contentionWait = waited;

      // A separate fixture: the wait phase above already removed every copy in `contention`.
      const cancelFixture = makeFixture(path.join(base, 'cancel'), CONTENTION_COPIES);
      openFixtureDatabase(cancelFixture.dbPath);
      const cancelLock = lockStatsRecorder();
      const cancelManager = managerFor(cancelFixture, cancelLock.acquire);
      const releaseCancel = holdReader(
        path.join(path.dirname(cancelFixture.root), 'attachment-cache-lock.sqlite')
      );
      const cancelPass = cancelManager.run('clear');
      await sleepReal(1000);
      const cancelAt = performance.now();
      cancelManager.cancel();
      const cancelled = await cancelPass;
      report.cancelWhileWaiting = {
        latencyMs: Math.round(performance.now() - cancelAt),
        stopped: cancelled.stopped,
        deletedCount: cancelled.deletedCount,
        lockAttempts: cancelLock.stats.attempts,
      };
      releaseCancel();

      const json = JSON.stringify(report, null, 2);
      if (OUT) fs.writeFileSync(OUT, json);
      console.log(`ATTACHMENT_CACHE_BENCH ${json}`);
      expect(report.clear.verified).toBe(true);
    }

    it('measures a full clear of a 66k-copy cache, the preview, and sync contention', function () {
      waitsForPromise({ timeout: 30 * MINUTE }, async () => {
        const dbStore = DatabaseStore as any;
        const originalDbPath = dbStore._databasePath;
        useRealTimers();
        try {
          await runBench();
        } finally {
          if (dbStore._db) dbStore._db.close();
          dbStore._db = undefined;
          dbStore._open = false;
          dbStore._databasePath = originalDbPath;
          for (const dir of fixtureDirs) fs.rmSync(dir, { recursive: true, force: true });
        }
      });
    });
  }
);
