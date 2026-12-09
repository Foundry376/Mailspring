import { PreferencesUIStore } from 'mailspring-exports';
import McpServerManager from '../lib/mcp-server-manager';
import { reportMcpWarning } from '../lib/main';

describe('reportMcpWarning', function () {
  afterEach(function () {
    PreferencesUIStore.setTabWarning('MCP', null);
  });

  it("marks MCP Server while it couldn't start, and clears once it can", function () {
    let error: string | null = 'Port 2587 is already in use. Choose a different port.';
    spyOn(McpServerManager, 'getError').andCallFake(() => error);
    reportMcpWarning();
    expect(PreferencesUIStore.tabWarnings()['MCP']).toBe("The MCP server couldn't start");
    error = null;
    reportMcpWarning();
    expect(PreferencesUIStore.tabWarnings()['MCP']).toBe(undefined);
  });
});

describe('McpServerManager', function () {
  let enabled: boolean;
  const manager = McpServerManager as any;

  beforeEach(function () {
    manager._lastSnapshot = null;
    manager._error = null;
    spyOn(AppEnv.config, 'get').andCallFake((key) =>
      key === 'core.mcp.enabled' ? enabled : key === 'core.mcp.port' ? 2587 : undefined
    );
    spyOn(manager._server, 'isRunning').andReturn(false);
    spyOn(manager._server, 'stop').andReturn(Promise.resolve());
    spyOn(manager._server, 'start').andCallFake(() =>
      Promise.reject(Object.assign(new Error('in use'), { code: 'EADDRINUSE' }))
    );
    spyOn(console, 'error');
  });

  afterEach(function () {
    manager._lastSnapshot = null;
    manager._error = null;
  });

  it('forgets a failed start once the server is turned off', async function () {
    enabled = true;
    await manager._reconcileServerState();
    expect(McpServerManager.getError()).toBe(
      'Port 2587 is already in use. Choose a different port.'
    );
    enabled = false;
    await manager._reconcileServerState();
    expect(McpServerManager.getError()).toBe(null);
  });
});
