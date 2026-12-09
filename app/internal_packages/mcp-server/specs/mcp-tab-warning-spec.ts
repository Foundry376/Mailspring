import { PreferencesUIStore } from 'mailspring-exports';
import McpServerManager from '../lib/mcp-server-manager';
import { reportMcpWarning } from '../lib/main';

describe('reportMcpWarning', function () {
  let enabled: boolean;
  let error: string | null;
  const warning = () => {
    reportMcpWarning();
    return PreferencesUIStore.tabWarnings()['MCP'];
  };

  beforeEach(function () {
    enabled = true;
    error = 'Port 2587 is already in use. Choose a different port.';
    const get = AppEnv.config.get.bind(AppEnv.config);
    spyOn(AppEnv.config, 'get').andCallFake((key) =>
      key === 'core.mcp.enabled' ? enabled : get(key)
    );
    spyOn(McpServerManager, 'getError').andCallFake(() => error);
  });

  afterEach(function () {
    PreferencesUIStore.setTabWarning('MCP', null);
  });

  it("marks MCP Server while it's on and couldn't start", function () {
    expect(warning()).toBe("The MCP server couldn't start");
    error = null;
    expect(warning()).toBe(undefined);
  });

  it('clears the mark once the server is turned off, though its error stays', function () {
    expect(warning()).toBe("The MCP server couldn't start");
    enabled = false;
    expect(warning()).toBe(undefined);
  });
});
