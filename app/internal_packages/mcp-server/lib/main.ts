import { localized, PreferencesUIStore } from 'mailspring-exports';
import McpServerManager from './mcp-server-manager';
import { refreshMailspringClaudeDesktopEntryIfStale } from './claude-desktop-config';

let preferencesTab: any = null;
let unlistenWarning: (() => void) | null = null;

export function reportMcpWarning() {
  PreferencesUIStore.setTabWarning(
    'MCP',
    McpServerManager.getError() ? localized(`The MCP server couldn't start`) : null
  );
}

export function activate() {
  if (AppEnv.isMainWindow()) {
    McpServerManager.activate();
    reportMcpWarning();
    unlistenWarning = McpServerManager.listen(reportMcpWarning);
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
  // Only the main window listens.
  unlistenWarning?.();
  unlistenWarning = null;
  McpServerManager.deactivate();
  if (preferencesTab) {
    PreferencesUIStore.unregisterPreferencesTab(preferencesTab.tabId);
    preferencesTab = null;
  }
}

export function serialize() {
  return {};
}
