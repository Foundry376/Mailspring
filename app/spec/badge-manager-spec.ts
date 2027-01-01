import proxyquire from 'proxyquire';

const RESEND_INTERVAL = 30 * 1000;

describe('BadgeManager', () => {
  let app: any;
  let setBadge: (value: string) => void;

  // proxyquire injects the mocks before the module is evaluated, since the specs run in a
  // renderer, where Electron's `app` and `ipcMain` don't exist.
  const start = (platform: string) => {
    const BadgeManager = proxyquire('../src/browser/badge-manager', {
      electron: { app, ipcMain: {}, '@noCallThru': true },
      './trusted-ipc': {
        onFromMailspringWindows: (_ipcMain, channel, listener) => {
          expect(channel).toBe('set-badge-value');
          setBadge = (value) => listener({}, value);
        },
        '@noCallThru': true,
      },
    }).default;
    new BadgeManager(platform);
  };

  const sentCounts = () => app.setBadgeCount.calls.map((call) => call.args[0]);

  beforeEach(() => {
    app = { setBadgeCount: jasmine.createSpy('setBadgeCount') };
  });

  it('passes the text to the macOS Dock and sends it once', () => {
    app.dock = { setBadge: jasmine.createSpy('setBadge') };
    start('darwin');
    setBadge('999+');
    advanceClock(RESEND_INTERVAL);
    expect(app.dock.setBadge.calls.map((call) => call.args[0])).toEqual(['999+']);
    expect(app.setBadgeCount).not.toHaveBeenCalled();
  });

  it('converts the text to a count on Linux', () => {
    start('linux');
    setBadge('7');
    setBadge('999+');
    setBadge('');
    expect(sentCounts()).toEqual([7, 999, 0]);
  });

  it('keeps resending the current count on Linux, for docks that forgot it', () => {
    start('linux');
    setBadge('7');
    advanceClock(RESEND_INTERVAL - 1);
    expect(sentCounts()).toEqual([7]);
    advanceClock(1);
    advanceClock(RESEND_INTERVAL);
    expect(sentCounts()).toEqual([7, 7, 7]);
  });

  it('only resends the latest count', () => {
    start('linux');
    setBadge('7');
    setBadge('8');
    advanceClock(RESEND_INTERVAL);
    expect(sentCounts()).toEqual([7, 8, 8]);
  });

  it('stops resending once the badge is cleared', () => {
    start('linux');
    setBadge('7');
    setBadge('');
    advanceClock(RESEND_INTERVAL);
    expect(sentCounts()).toEqual([7, 0]);
  });

  it('does not resend on Windows', () => {
    start('win32');
    setBadge('7');
    advanceClock(RESEND_INTERVAL);
    expect(sentCounts()).toEqual([7]);
  });
});
