import childProcess from 'child_process';
import { EventEmitter } from 'events';
import { lastJSONResponse, lastLoggedException, MailsyncProcess } from '../src/mailsync-process';

describe('lastJSONResponse', function () {
  it('reads a result that has no trailing newline', function () {
    expect(lastJSONResponse('{"error":null}')).toEqual({ error: null });
  });

  it('skips the progress lines mailsync prints before the result', function () {
    expect(lastJSONResponse('Running Setup\n{"error":null}')).toEqual({ error: null });
  });

  it('tolerates a trailing newline and blank lines', function () {
    expect(lastJSONResponse('{"error":null}\n\n')).toEqual({ error: null });
  });

  it('returns the last result when several objects were written', function () {
    expect(lastJSONResponse('{"error":"first"}\n{"error":"second"}\n')).toEqual({
      error: 'second',
    });
  });

  it('returns null when nothing on stdout is JSON', function () {
    expect(lastJSONResponse('Error: Could not load libtidy.\nInstall libtidy.\n')).toBe(null);
  });

  it('reads a result written with Windows line endings', function () {
    // mailsync's stdout is in text mode on Windows, so every newline arrives as CRLF and
    // the result line carries a trailing carriage return.
    expect(lastJSONResponse('Running Setup\r\n{"error":null}\r\n')).toEqual({ error: null });
  });

  it('returns null for empty output', function () {
    expect(lastJSONResponse('')).toBe(null);
  });

  it('ignores a truncated object at the end of the stream', function () {
    expect(lastJSONResponse('{"error":null}\n{"error":')).toEqual({ error: null });
  });
});

describe('lastLoggedException', function () {
  const block = (details: string) =>
    `[critical] \n***\n*** Mailspring Sync \n*** An exception occurred during program execution: \n*** ${details}\n***\n`;

  it('keeps only the exception mailsync logged last', function () {
    const stderr = block('{"key":"ErrorAuthentication"}') + block('A segmentation fault (SIGSEGV)');
    const result = lastLoggedException(stderr);
    expect(result).toContain('SIGSEGV');
    expect(result).not.toContain('ErrorAuthentication');
  });

  it('finds the last exception in output written with Windows line endings', function () {
    const stderr = (block('{"key":"ErrorAuthentication"}') + block('SIGSEGV')).replace(
      /\n/g,
      '\r\n'
    );
    expect(lastLoggedException(stderr)).not.toContain('ErrorAuthentication');
  });

  it('returns output with no logged exception unchanged', function () {
    expect(lastLoggedException('dyld: Library not loaded\n')).toBe('dyld: Library not loaded\n');
  });
});

describe('accumulating mailsync stdout', function () {
  // mailsync's result line carries the whole IMAP/SMTP conversation in `test` mode, so it
  // routinely spans more than one 64KB chunk, and a server error or account name is often
  // non-ASCII. Decoding each chunk on its own splits any multi-byte character that lands on
  // a boundary into two replacement characters.
  const payload = '{"error":"Café serveur"}';
  const bytes = Buffer.from(payload, 'utf-8');
  const splitAt = bytes.indexOf(0xc3) + 1; // between the two bytes of 'é'
  const chunks = [bytes.subarray(0, splitAt), bytes.subarray(splitAt)];

  it('mangles a character split across chunks when each chunk is decoded alone', function () {
    const perChunk = chunks.map((c) => c.toString('utf-8')).join('');
    expect(perChunk).not.toEqual(payload);
    expect(perChunk).toContain('�');
    expect(lastJSONResponse(perChunk).error).not.toEqual('Café serveur');
  });

  it('preserves it when the bytes are joined before decoding', function () {
    const joined = Buffer.concat(chunks).toString('utf-8');
    expect(joined).toEqual(payload);
    expect(lastJSONResponse(joined)).toEqual({ error: 'Café serveur' });
  });
});

describe('interpreting a mailsync exit', function () {
  let proc: MailsyncProcess = null;
  let child: any = null;

  beforeEach(function () {
    proc = new MailsyncProcess({ configDirPath: '/tmp', resourcePath: '/tmp', verbose: false });
    child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    spyOn(proc as any, '_spawnProcess').andCallFake(() => {
      (proc as any)._proc = child;
    });
  });

  const errorFromTest = (stdout: string, code: number) => {
    const promise = proc.test();
    child.stdout.emit('data', Buffer.from(stdout, 'utf-8'));
    child.emit('close', code, null);
    return promise.then(
      () => {
        throw new Error('expected `test` to reject');
      },
      (err) => err
    );
  };

  it('flags a failure the engine classified as this machine being offline', async function () {
    const err = await errorFromTest(
      '{"error":"ErrorConnection","error_service":"imap","error_offline":true,"log":"..."}',
      1
    );
    expect(err.isNetworkError).toBe(true);
  });

  it('does not flag a failure the server itself reported', async function () {
    const err = await errorFromTest(
      '{"error":"ErrorAuthentication","error_service":"imap","error_offline":false,"log":"..."}',
      1
    );
    expect(err.isNetworkError).toBe(false);
    expect(err.errorCode).toBe('ErrorAuthentication');
  });

  it('does not flag a result from an engine that predates the field', async function () {
    const err = await errorFromTest('{"error":"ErrorConnection","error_service":"imap"}', 1);
    expect(err.isNetworkError).toBe(false);
  });

  it('reports a crash as an unknown error, whatever the dump contains', async function () {
    const err = await errorFromTest('terminate called\n{"offline":true,"retryable":true', 134);
    expect(err.message).toContain('mailsync: 134');
    expect(err.isNetworkError).toBe(undefined);
  });

  describe('decoding UTF-8 across stdout and stderr chunks', function () {
    // A pipe can split a multi-byte character at any byte. Decoding each chunk on its
    // own turns those bytes into U+FFFD, and the JSON line still parses.
    const cases = [
      { label: '2-byte', text: 'Café', char: 'é' },
      { label: '3-byte', text: '€uro', char: '€' },
      { label: '4-byte', text: '😀mail', char: '😀' },
    ];

    const emitSplit = (stream: EventEmitter, bytes: Buffer, splitAt: number) => {
      stream.emit('data', bytes.subarray(0, splitAt));
      stream.emit('data', bytes.subarray(splitAt));
    };

    const emitByteByByte = (stream: EventEmitter, bytes: Buffer) => {
      for (let i = 0; i < bytes.length; i++) {
        stream.emit('data', bytes.subarray(i, i + 1));
      }
    };

    const collectDeltas = () => {
      const received: string[] = [];
      proc.on('deltas', (msgs: string[]) => {
        received.push(...msgs);
      });
      proc.sync();
      return received;
    };

    const stderrOnClose = () => {
      let closed: any = null;
      proc.on('close', (exit) => {
        closed = exit;
      });
      proc.sync();
      return () => {
        child.emit('close', 1, null);
        return closed;
      };
    };

    cases.forEach(({ label, text, char }) => {
      const line = `${JSON.stringify({ subject: text })}\n`;
      const bytes = Buffer.from(line, 'utf-8');
      const charStart = bytes.indexOf(Buffer.from(char, 'utf-8'));
      const charLength = Buffer.byteLength(char, 'utf-8');

      for (let offset = 1; offset < charLength; offset++) {
        it(`emits intact stdout deltas when a ${label} character is split after byte ${offset}`, function () {
          const received = collectDeltas();
          emitSplit(child.stdout, bytes, charStart + offset);
          expect(received.length).toBe(1);
          expect(JSON.parse(received[0]).subject).toEqual(text);
          expect(received[0]).not.toContain('�');
        });
      }

      it(`emits intact stdout deltas when a ${label} line arrives byte by byte`, function () {
        const received = collectDeltas();
        emitByteByByte(child.stdout, bytes);
        expect(received.length).toBe(1);
        expect(JSON.parse(received[0]).subject).toEqual(text);
        expect(received[0]).not.toContain('�');
      });

      for (let offset = 1; offset < charLength; offset++) {
        it(`keeps the stderr buffer intact when a ${label} character is split after byte ${offset}`, function () {
          const finish = stderrOnClose();
          const stderrBytes = Buffer.from(text, 'utf-8');
          const stderrCharStart = stderrBytes.indexOf(Buffer.from(char, 'utf-8'));
          emitSplit(child.stderr, stderrBytes, stderrCharStart + offset);
          const closed = finish();
          expect(closed.error.message).toEqual(text);
          expect(closed.error.message).not.toContain('�');
        });
      }

      it(`keeps the stderr buffer intact when ${label} text arrives byte by byte`, function () {
        const finish = stderrOnClose();
        emitByteByByte(child.stderr, Buffer.from(text, 'utf-8'));
        const closed = finish();
        expect(closed.error.message).toEqual(text);
        expect(closed.error.message).not.toContain('�');
      });
    });

    it('decodes stdout and stderr independently when both split a character', function () {
      const received = collectDeltas();
      let closed: any = null;
      proc.on('close', (exit) => {
        closed = exit;
      });

      const stdoutBytes = Buffer.from(`${JSON.stringify({ subject: 'Café' })}\n`, 'utf-8');
      const stderrBytes = Buffer.from('€uro', 'utf-8');
      const stdoutSplit = stdoutBytes.indexOf(Buffer.from('é', 'utf-8')) + 1;
      const stderrSplit = stderrBytes.indexOf(Buffer.from('€', 'utf-8')) + 1;

      child.stdout.emit('data', stdoutBytes.subarray(0, stdoutSplit));
      child.stderr.emit('data', stderrBytes.subarray(0, stderrSplit));
      child.stdout.emit('data', stdoutBytes.subarray(stdoutSplit));
      child.stderr.emit('data', stderrBytes.subarray(stderrSplit));
      child.emit('close', 1, null);

      expect(JSON.parse(received[0]).subject).toEqual('Café');
      expect(closed.error.message).toEqual('€uro');
    });
  });
});

describe('MailsyncProcess launch arguments', function () {
  let spawn: jasmine.Spy;

  beforeEach(function () {
    const child: any = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    spawn = spyOn(childProcess, 'spawn').andReturn(child);
  });

  const launchArgs = (bodySyncDays?: number) => {
    const proc = new MailsyncProcess({
      configDirPath: '/tmp',
      resourcePath: '/tmp',
      verbose: false,
      bodySyncDays,
    });
    (proc as any)._spawnProcess('sync');
    return spawn.mostRecentCall.args[1] as string[];
  };

  it('passes the body sync window, including 0 for every message', function () {
    expect(launchArgs(365)).toEqual(['--mode', 'sync', '--body-sync-days', '365']);
    expect(launchArgs(0)).toEqual(['--mode', 'sync', '--body-sync-days', '0']);
  });

  it('leaves the window to the engine when none is set', function () {
    expect(launchArgs(undefined)).toEqual(['--mode', 'sync']);
  });
});
