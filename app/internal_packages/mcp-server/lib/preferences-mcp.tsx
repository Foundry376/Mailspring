import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import React from 'react';
import { localized, AccountStore } from 'mailspring-exports';
import {
  Switch,
  SVGIcons,
  CopyButton,
  SettingsGroup,
  SettingsNotice,
  SettingsRow,
  TextField,
  TextSelect,
} from 'mailspring-component-kit';
import McpServerManager from './mcp-server-manager';
import PreferencesMcpAccounts from './preferences-mcp-accounts';
import PreferencesMcpAudit from './preferences-mcp-audit';
import { writeMailspringClaudeDesktopEntry } from './claude-desktop-config';

const execFileAsync = promisify(execFile);
const CLAUDE_CODE_MCP_NAME = 'mailspring-mcp';

type EnabledAccounts = State['enabledAccounts'];

// Whether any account is turned off or has excluded folders. An account missing from a
// non-empty config is off, matching mcpGrant().
function hasAccountRestrictions(enabledAccounts: EnabledAccounts) {
  if (Object.keys(enabledAccounts).length === 0) return false;
  return AccountStore.accounts().some((a) => {
    const config = enabledAccounts[a.id];
    return !config?.enabled || (config.excludedFolderIds || []).length > 0;
  });
}

// An unrecognized stored level is enforced as read-only, so it is described as read-only.
function accessLevelDescription(accessLevel: string) {
  if (accessLevel === 'read-write') {
    return localized(
      'Also move, archive, trash, label and flag mail, create and rename folders and labels, write drafts, and add and edit calendar events. AI tools cannot send mail or delete events.'
    );
  }
  if (accessLevel === 'read-write-send') {
    return localized(
      'Everything in Organize & Draft, plus sending and scheduling mail on your behalf and deleting calendar events.'
    );
  }
  return localized('Search and read mail. AI tools cannot change anything.');
}

interface State {
  enabled: boolean;
  port: number;
  accessLevel: string;
  token: string;
  enabledAccounts: { [accountId: string]: { enabled: boolean; excludedFolderIds?: string[] } };
  running: boolean;
  error: string | null;
  claudeStatus: string | null;
  codexStatus: string | null;
  claudeCodeStatus: string | null;
  // Set true once the user has successfully added Mailspring to any AI tool;
  // reveals the "Try It!" example prompt beneath the Quick Setup buttons.
  tryItVisible: boolean;
  // The account list starts collapsed unless it already restricts something, and stays
  // open once shown so it doesn't vanish as the user re-checks the last box.
  accountListVisible: boolean;
}

export default class PreferencesMcp extends React.Component<Record<string, never>, State> {
  _unsub: (() => void) | null = null;

  constructor(props: Record<string, never>) {
    super(props);
    // tryItVisible and accountListVisible are UI-only and must persist across the
    // manager-driven setState(this._getState()) updates, so they live outside
    // _getState() and are seeded here.
    const state = this._getState();
    this.state = {
      ...state,
      tryItVisible: false,
      accountListVisible: hasAccountRestrictions(state.enabledAccounts),
    };
  }

  componentDidMount() {
    this._unsub = McpServerManager.listen(() => {
      this.setState(this._getState());
    });
  }

  componentWillUnmount() {
    this._unsub?.();
  }

  _getState(): Omit<State, 'tryItVisible' | 'accountListVisible'> {
    return {
      enabled: AppEnv.config.get('core.mcp.enabled') || false,
      port: AppEnv.config.get('core.mcp.port') || 2587,
      accessLevel: AppEnv.config.get('core.mcp.accessLevel') || 'read-only',
      token: McpServerManager.getToken(),
      enabledAccounts: AppEnv.config.get('core.mcp.enabledAccounts') || {},
      running: McpServerManager.isRunning(),
      error: McpServerManager.getError(),
      claudeStatus: null,
      codexStatus: null,
      claudeCodeStatus: null,
    };
  }

  _tryItPrompt() {
    return localized(
      'Read the threads in my inbox using Mailspring - what should I prioritize? Draft a reply to the most important message.'
    );
  }

  // Renders one Quick Setup button. Short status messages ("Adding…",
  // "Added!") display inside the fixed-width button in place of its label;
  // long error messages are surfaced separately below the button row.
  _renderQuickSetupButton(label: string, status: string | null, onClick: () => void) {
    const isError = !!status && status.startsWith('Error');
    return (
      <button className="btn mcp-quick-setup-btn" onClick={onClick}>
        {status && !isError ? status : label}
      </button>
    );
  }

  _onToggleEnabled = () => {
    AppEnv.config.set('core.mcp.enabled', !this.state.enabled);
    this.setState(this._getState());
  };

  // Saved on blur or Enter, so typing a port doesn't restart the server on every keystroke.
  _onSavePort = (value: string) => {
    const port = parseInt(value, 10);
    if (!(port > 0 && port < 65536)) return String(this.state.port);
    this.setState({ port });
    AppEnv.config.set('core.mcp.port', port);
  };

  _onAccessLevelChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    AppEnv.config.set('core.mcp.accessLevel', e.target.value);
    this.setState({ accessLevel: e.target.value });
  };

  _onRegenerateToken = () => {
    McpServerManager.regenerateToken();
    this.setState(this._getState());
  };

  _onAccountsChange = (enabledAccounts: State['enabledAccounts']) => {
    AppEnv.config.set('core.mcp.enabledAccounts', enabledAccounts);
    this.setState({ enabledAccounts });
  };

  _onAddToClaudeDesktop = () => {
    try {
      writeMailspringClaudeDesktopEntry();
      this.setState({ claudeStatus: localized('Added!'), tryItVisible: true });
      setTimeout(() => this.setState({ claudeStatus: null }), 3000);
    } catch (err) {
      this.setState({ claudeStatus: `Error: ${(err as Error).message}` });
      setTimeout(() => this.setState({ claudeStatus: null }), 5000);
    }
  };

  _onAddToChatGPT = () => {
    try {
      const configDir =
        process.platform === 'win32'
          ? path.join(process.env.USERPROFILE || os.homedir(), '.codex')
          : path.join(os.homedir(), '.codex');
      const configPath = path.join(configDir, 'config.toml');

      let content = '';
      try {
        content = fs.readFileSync(configPath, 'utf8');
      } catch {
        // File doesn't exist — start fresh
      }

      const block = [
        `[mcp_servers.mailspring]`,
        `url = "http://127.0.0.1:${this.state.port}/mcp"`,
        `http_headers = { "Authorization" = "Bearer ${this.state.token}" }`,
      ].join('\n');

      // Replace existing mailspring block or append
      // eslint-disable-next-line no-useless-escape
      const sectionRe = /\[mcp_servers\.mailspring\][^\[]*/s;
      if (sectionRe.test(content)) {
        content = content.replace(sectionRe, block + '\n\n');
      } else {
        content = content.trimEnd() + (content.trim() ? '\n\n' : '') + block + '\n';
      }

      fs.mkdirSync(configDir, { recursive: true });
      fs.writeFileSync(configPath, content, 'utf8');

      this.setState({ codexStatus: localized('Added!'), tryItVisible: true });
      setTimeout(() => this.setState({ codexStatus: null }), 3000);
    } catch (err) {
      this.setState({ codexStatus: `Error: ${(err as Error).message}` });
      setTimeout(() => this.setState({ codexStatus: null }), 5000);
    }
  };

  // Resolves the `claude` CLI binary's absolute path, if installed. GUI apps
  // on macOS/Linux inherit a minimal PATH that often excludes nvm/Homebrew
  // install locations, so we resolve it through the user's login shell
  // (which sources their shell profile) rather than trusting our own PATH.
  async _findClaudeBinary(): Promise<string | null> {
    try {
      if (process.platform === 'win32') {
        const { stdout } = await execFileAsync('where', ['claude']);
        return stdout.split(/\r?\n/)[0].trim() || null;
      }
      const shell = process.env.SHELL || '/bin/zsh';
      const { stdout } = await execFileAsync(shell, ['-lic', 'command -v claude']);
      // A login/interactive shell sources the user's profile, which can print
      // banners to stdout around our command's output (e.g. macOS Terminal's
      // "Restored session: <date>" line). So don't trust the whole blob —
      // scan the lines for the last one that's an actual absolute path to an
      // existing file, which is the `command -v claude` result.
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        if (lines[i].startsWith('/') && fs.existsSync(lines[i])) return lines[i];
      }
      return null;
    } catch {
      return null;
    }
  }

  _onAddToClaudeCode = async () => {
    this.setState({ claudeCodeStatus: localized('Adding…') });
    try {
      const claudeBin = await this._findClaudeBinary();
      if (!claudeBin) {
        this.setState({
          claudeCodeStatus:
            'Error: Claude Code CLI not found on your PATH. Install it, then try again.',
        });
        setTimeout(() => this.setState({ claudeCodeStatus: null }), 6000);
        return;
      }

      const url = `http://127.0.0.1:${this.state.port}/mcp`;
      const header = `Authorization: Bearer ${this.state.token}`;

      // `claude mcp add` doesn't overwrite an existing entry of the same
      // name, so remove any prior registration first (ignoring errors if
      // none exists) — this keeps the button safe to re-run after the port
      // or token changes.
      await execFileAsync(claudeBin, [
        'mcp',
        'remove',
        CLAUDE_CODE_MCP_NAME,
        '--scope',
        'user',
      ]).catch(() => {});

      await execFileAsync(claudeBin, [
        'mcp',
        'add',
        CLAUDE_CODE_MCP_NAME,
        '--scope',
        'user',
        '--transport',
        'http',
        url,
        '--header',
        header,
      ]);

      this.setState({ claudeCodeStatus: localized('Added!'), tryItVisible: true });
      setTimeout(() => this.setState({ claudeCodeStatus: null }), 3000);
    } catch (err) {
      this.setState({ claudeCodeStatus: `Error: ${(err as Error).message}` });
      setTimeout(() => this.setState({ claudeCodeStatus: null }), 5000);
    }
  };

  render() {
    const {
      enabled,
      port,
      accessLevel,
      token,
      running,
      error,
      enabledAccounts,
      claudeStatus,
      codexStatus,
      claudeCodeStatus,
      tryItVisible,
      accountListVisible,
    } = this.state;

    const setupError = [claudeStatus, codexStatus, claudeCodeStatus].find(
      (s) => s && s.startsWith('Error')
    );

    return (
      <div className="container-mcp">
        {/* As the sidebar marks it: the error outlives turning the server off. */}
        {enabled && error && (
          <SettingsNotice type="warning">
            <strong>{localized(`The MCP server couldn't start`)}</strong>
            <div>{error}</div>
          </SettingsNotice>
        )}
        <SettingsGroup>
          <SettingsRow
            label={
              <>
                {localized('Enable MCP Server')}
                {enabled && (
                  <span className={`settings-tag mcp-status ${running ? 'running' : 'stopped'}`}>
                    {running ? localized('Running') : localized('Stopped')}
                  </span>
                )}
              </>
            }
            hint={
              <>
                {localized(
                  'The MCP server lets AI assistants (like Claude Desktop) read and interact with your email.'
                )}
              </>
            }
          >
            <Switch
              checked={enabled}
              onChange={this._onToggleEnabled}
              label={localized('Enable MCP Server')}
            />
          </SettingsRow>
        </SettingsGroup>

        {enabled && (
          <>
            <SettingsGroup
              heading={localized('Quick Setup')}
              description={localized(
                "Add Mailspring to your AI tools with one click. This writes the connection details to each tool's config file."
              )}
            >
              <SettingsRow hint={setupError && <div className="mcp-error">{setupError}</div>}>
                <div className="mcp-quick-setup">
                  {this._renderQuickSetupButton(
                    localized('Add to Claude Desktop'),
                    claudeStatus,
                    this._onAddToClaudeDesktop
                  )}
                  {this._renderQuickSetupButton(
                    localized('Add to ChatGPT Desktop'),
                    codexStatus,
                    this._onAddToChatGPT
                  )}
                  {this._renderQuickSetupButton(
                    localized('Add to Claude Code'),
                    claudeCodeStatus,
                    this._onAddToClaudeCode
                  )}
                </div>
              </SettingsRow>
              {tryItVisible && (
                <SettingsRow
                  label={localized('Try It!')}
                  hint={localized(
                    'Note: Restart Claude / ChatGPT and start a new chat, existing chats may not see the new connector.'
                  )}
                >
                  <div className="mcp-try-it-prompt">
                    <code>{this._tryItPrompt()}</code>
                    <CopyButton text={() => this._tryItPrompt()} />
                  </div>
                </SettingsRow>
              )}
            </SettingsGroup>

            <SettingsGroup heading={localized('Access')}>
              <SettingsRow
                label={localized('Access Level')}
                hint={accessLevelDescription(accessLevel)}
              >
                <TextSelect
                  value={accessLevel}
                  onChange={this._onAccessLevelChange}
                  aria-label={localized('Access Level')}
                >
                  <option value="read-only">{localized('Read Only')}</option>
                  <option value="read-write">{localized('Organize & Draft')}</option>
                  <option value="read-write-send">{localized('Full Access')}</option>
                </TextSelect>
              </SettingsRow>
              {accountListVisible ? (
                <>
                  <SettingsRow
                    label={localized(
                      'Choose which accounts and folders the MCP server can access.'
                    )}
                  />
                  <SettingsRow>
                    <PreferencesMcpAccounts
                      enabledAccounts={enabledAccounts}
                      onChange={this._onAccountsChange}
                    />
                  </SettingsRow>
                </>
              ) : (
                <SettingsRow label={localized('AI tools can see every account and folder.')}>
                  <a onClick={() => this.setState({ accountListVisible: true })}>
                    {localized('Limit to specific accounts or folders…')}
                  </a>
                </SettingsRow>
              )}
            </SettingsGroup>

            <SettingsGroup heading={localized('Connection')}>
              <SettingsRow label={localized('Port')}>
                <TextField
                  value={String(port)}
                  placeholder="2587"
                  aria-label={localized('Port')}
                  onSave={this._onSavePort}
                />
              </SettingsRow>
              <SettingsRow label={localized('Endpoint')}>
                <code className="mcp-endpoint">http://127.0.0.1:{port}/mcp</code>
              </SettingsRow>
              <SettingsRow label={localized('Bearer Token')}>
                <span className="mcp-token-row">
                  <code className="mcp-token">{token}</code>
                  <CopyButton text={token} />
                  <button
                    className="btn btn-small btn-icon"
                    onClick={this._onRegenerateToken}
                    title={localized('Regenerate token')}
                  >
                    <SVGIcons.Refresh size={14} />
                  </button>
                </span>
              </SettingsRow>
            </SettingsGroup>

            <PreferencesMcpAudit />
          </>
        )}
      </div>
    );
  }
}
