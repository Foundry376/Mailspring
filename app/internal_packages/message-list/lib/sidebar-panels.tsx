import React from 'react';
import { localized, ComponentRegistry } from 'mailspring-exports';
import { InjectedComponentErrorBoundary, ScrollRegion } from 'mailspring-component-kit';
import { SidebarPanelSwitcher } from './sidebar-panel-switcher';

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
  claim: { by: string; showing: string } | null;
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
 * remembered choice; it lets go on the next email. A panel picked during a claim is shown until
 * then too, and isn't remembered.
 */
export class SidebarPanels extends React.Component<SidebarPanelsProps, SidebarPanelsState> {
  static displayName = 'SidebarPanels';

  _unlisten: () => void;
  _configDisposable: { dispose: () => void };

  state: SidebarPanelsState = {
    panels: this._findPanels(),
    activeId: AppEnv.config.get(ACTIVE_PANEL_CONFIG_KEY) || CONTACT_PANEL_ID,
    claim: null,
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
    const { claim } = this.state;
    if (claim) {
      this.setState({ claim: { ...claim, showing: id } });
    } else {
      AppEnv.config.set(ACTIVE_PANEL_CONFIG_KEY, id);
    }
  };

  _claimActive(id: string, claiming: boolean) {
    this.setState(({ claim }) => ({
      claim: claiming ? { by: id, showing: id } : claim?.by === id ? null : claim,
    }));
  }

  _activeId() {
    const { panels, claim, activeId } = this.state;
    const id = claim ? claim.showing : activeId;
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
          <SidebarPanelSwitcher choices={choices} activeId={activeId} onSelect={this._onSelect} />
        )}
        <ScrollRegion
          className="sidebar-panel"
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
