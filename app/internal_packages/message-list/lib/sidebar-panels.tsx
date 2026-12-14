import _ from 'underscore';
import React from 'react';
import { localized, ComponentRegistry } from 'mailspring-exports';
import { InjectedComponentErrorBoundary, ScrollRegion } from 'mailspring-component-kit';
import { SidebarPanelSwitcher } from './sidebar-panel-switcher';

export const SIDEBAR_PANEL_ROLE = 'MessageListSidebar:Panel';
const CONTACT_PANEL_ID = 'contact';
const CONFIG_KEY = 'core.messageListSidebar';
// The panels that come with the app are never new.
const BUILT_IN_PANEL_IDS = [CONTACT_PANEL_ID, 'calendar'];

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
  openedIds: string[];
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
 *
 * A panel added by a View or plugin is marked "New" in the switcher until it has been picked once.
 */
export class SidebarPanels extends React.Component<SidebarPanelsProps, SidebarPanelsState> {
  static displayName = 'SidebarPanels';

  _unlisten: () => void;
  _configDisposable: { dispose: () => void };

  state: SidebarPanelsState = {
    panels: this._findPanels(),
    ...this._savedState(),
    claim: null,
  };

  componentDidMount() {
    this._unlisten = ComponentRegistry.listen(() => this.setState({ panels: this._findPanels() }));
    this._configDisposable = AppEnv.config.onDidChange(CONFIG_KEY, () =>
      this.setState(this._savedState())
    );
  }

  componentWillUnmount() {
    this._unlisten();
    this._configDisposable.dispose();
  }

  _savedState() {
    const activeId = AppEnv.config.get(`${CONFIG_KEY}.panel`) || CONTACT_PANEL_ID;
    const openedIds = AppEnv.config.get(`${CONFIG_KEY}.openedPanels`) || BUILT_IN_PANEL_IDS;
    return { activeId, openedIds: _.uniq([...openedIds, activeId]) };
  }

  _findPanels(): PanelComponent[] {
    return (
      ComponentRegistry.findComponentsMatching({
        role: SIDEBAR_PANEL_ROLE,
      }) as PanelComponent[]
    ).filter((c) => c.sidebarPanel && c.sidebarPanel.id);
  }

  _onSelect = (id: string) => {
    const { claim, openedIds } = this.state;
    AppEnv.config.set(`${CONFIG_KEY}.openedPanels`, _.uniq([...openedIds, id]));
    if (claim) {
      this.setState({ claim: { ...claim, showing: id } });
    } else {
      AppEnv.config.set(`${CONFIG_KEY}.panel`, id);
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
    const { panels, openedIds } = this.state;
    const activeId = this._activeId();
    const choices = [
      { id: CONTACT_PANEL_ID, title: localized('Participants') },
      ...panels.map((p) => p.sidebarPanel),
    ].map((choice) => ({
      ...choice,
      isNew: choice.id !== activeId && !openedIds.includes(choice.id),
    }));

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
