import React from 'react';
import classnames from 'classnames';
import { localized, ComponentRegistry } from 'mailspring-exports';
import { InjectedComponentErrorBoundary, ScrollRegion } from 'mailspring-component-kit';

export const SIDEBAR_PANEL_ROLE = 'MessageListSidebar:Panel';
const CONTACT_PANEL_ID = 'contact';
const ACTIVE_PANEL_CONFIG_KEY = 'core.messageListSidebar.panel';

type PanelComponent = React.ComponentType<{
  active: boolean;
  claimActive: (claim: boolean) => void;
}> & {
  sidebarPanel: { id: string; title: string };
};

interface SidebarPanelsProps {
  children?: React.ReactNode;
}

interface SidebarPanelsState {
  panels: PanelComponent[];
  activeId: string;
  claimedId: string | null;
}

/**
 * The thread sidebar: a switcher, with the chosen panel below it. The default "Participants"
 * panel scrolls its `children`, everything registered at the MessageListSidebar location
 * (participant picker, contact cards, card-mode Views). Anything registered for the
 * `MessageListSidebar:Panel` role with a static `sidebarPanel = { id, title }` becomes another
 * choice, and does its own scrolling.
 *
 * Every panel stays mounted while the sidebar is open and receives `active`, so a panel with
 * expensive state (a View's webview) survives switching away and back. With no extra panels
 * registered, there is no switcher.
 *
 * A panel may `claimActive` for the email being read, which shows it without changing the
 * remembered choice; it lets go on the next email. Picking a tab yourself ends the claim.
 */
export class SidebarPanels extends React.Component<SidebarPanelsProps, SidebarPanelsState> {
  static displayName = 'SidebarPanels';

  _unlisten: () => void;
  _configDisposable: { dispose: () => void };

  state: SidebarPanelsState = {
    panels: this._findPanels(),
    activeId: AppEnv.config.get(ACTIVE_PANEL_CONFIG_KEY) || CONTACT_PANEL_ID,
    claimedId: null,
  };

  componentDidMount() {
    this._unlisten = ComponentRegistry.listen(() => this.setState({ panels: this._findPanels() }));
    this._configDisposable = AppEnv.config.onDidChange(ACTIVE_PANEL_CONFIG_KEY, ({ newValue }) =>
      this.setState({ activeId: newValue || CONTACT_PANEL_ID })
    );
  }

  componentWillUnmount() {
    this._unlisten();
    this._configDisposable.dispose();
  }

  _findPanels(): PanelComponent[] {
    return (
      ComponentRegistry.findComponentsMatching({
        role: SIDEBAR_PANEL_ROLE,
      }) as PanelComponent[]
    ).filter((c) => c.sidebarPanel && c.sidebarPanel.id);
  }

  _onSelect = (id: string) => {
    if (id === this._activeId()) return;
    this.setState({ claimedId: null });
    AppEnv.config.set(ACTIVE_PANEL_CONFIG_KEY, id);
  };

  _claimActive(id: string, claim: boolean) {
    this.setState(({ claimedId }) => ({
      claimedId: claim ? id : claimedId === id ? null : claimedId,
    }));
  }

  _activeId() {
    const { panels, claimedId, activeId } = this.state;
    const id = claimedId ?? activeId;
    // A remembered panel whose provider has since been removed falls back to Participants.
    return panels.some((p) => p.sidebarPanel.id === id) ? id : CONTACT_PANEL_ID;
  }

  render() {
    const { panels } = this.state;
    const activeId = this._activeId();
    const choices = [
      { id: CONTACT_PANEL_ID, title: localized('Participants') },
      ...panels.map((p) => p.sidebarPanel),
    ];

    return (
      <div className="sidebar-panels">
        {panels.length > 0 && (
          <div className="sidebar-panel-switcher" role="tablist">
            {choices.map(({ id, title }) => (
              <button
                key={id}
                role="tab"
                aria-selected={id === activeId}
                className={classnames('sidebar-panel-tab', { active: id === activeId })}
                onClick={() => this._onSelect(id)}
                title={title}
              >
                {title}
              </button>
            ))}
          </div>
        )}
        <ScrollRegion
          className="sidebar-panel"
          role="tabpanel"
          style={{ display: activeId === CONTACT_PANEL_ID ? 'block' : 'none' }}
        >
          {this.props.children}
        </ScrollRegion>
        {panels.map((Panel) => {
          const active = Panel.sidebarPanel.id === activeId;
          return (
            <div
              key={Panel.sidebarPanel.id}
              className="sidebar-panel"
              role="tabpanel"
              style={{ display: active ? 'flex' : 'none' }}
            >
              <InjectedComponentErrorBoundary>
                <Panel
                  active={active}
                  claimActive={(claim) => this._claimActive(Panel.sidebarPanel.id, claim)}
                />
              </InjectedComponentErrorBoundary>
            </div>
          );
        })}
      </div>
    );
  }
}
