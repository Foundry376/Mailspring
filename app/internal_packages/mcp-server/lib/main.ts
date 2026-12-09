import { localized, PreferencesUIStore } from 'mailspring-exports';
import McpServerManager from './mcp-server-manager';
import { refreshMailspringClaudeDesktopEntryIfStale } from './claude-desktop-config';

let preferencesTab: any = null;
let warningDisposables: { dispose: () => void }[] = [];

// The error outlives turning the server off, so a server that's off never counts.
export function reportMcpWarning() {
  const failed = AppEnv.config.get('core.mcp.enabled') && McpServerManager.getError();
  PreferencesUIStore.setTabWarning(
    'MCP',
    failed ? localized(`The MCP server couldn't start`) : null
  );
}

export function activate() {
  if (AppEnv.isMainWindow()) {
    McpServerManager.activate();
    reportMcpWarning();
    warningDisposables = [
      { dispose: McpServerManager.listen(reportMcpWarning) },
      AppEnv.config.onDidChange('core.mcp.enabled', reportMcpWarning),
    ];
    try {
      refreshMailspringClaudeDesktopEntryIfStale();
    } catch (err) {
      console.warn('[MCP Server] Could not refresh the Claude Desktop registration:', err);
    }
  }

  preferencesTab = new PreferencesUIStore.TabItem({
    tabId: 'MCP',
    displayName: localized('MCP Server'),
    componentClassFn: () => require('./preferences-mcp').default,
    order: 11,
  });
  PreferencesUIStore.registerPreferencesTab(preferencesTab);
}

export function deactivate() {
  warningDisposables.forEach((d) => d.dispose());
  warningDisposables = [];
  McpServerManager.deactivate();
  if (preferencesTab) {
    PreferencesUIStore.unregisterPreferencesTab(preferencesTab.tabId);
    preferencesTab = null;
  }
}

export function serialize() {
  return {};
}
