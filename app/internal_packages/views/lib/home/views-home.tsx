import fs from 'fs';
import { webFrame } from 'electron';
import { declaredCredentials } from '../credentials/store';
import { openManageCredentials } from '../credentials/credential-sheet';
import React from 'react';
import classnames from 'classnames';
import { IdentityStore, WorkspaceStore, localized } from 'mailspring-exports';
import {
  KeyCommandsRegion,
  RetinaImg,
  SVGIcons,
  ScrollRegion,
  Switch,
  TextField,
} from 'mailspring-component-kit';
import {
  ViewManifest,
  ViewRegistryEvents,
  allViews,
  examplesEnabled,
  setExamplesEnabled,
  uniqueViewName,
} from '../view-registry';
import { isPinned, onPinsChanged, pinnedViewIds, setPinned } from '../nav/pins';
import { ViewBadgeEvents, badgeFor } from '../nav/badges';
import { openView } from '../authoring';
import { openPanelForNewView, openPanelForView } from '../authoring-panel';
import { Starter, installStarter, installedFromStarter, listStarters } from './starters';
import { ScrollingSection } from './scrolling-section';
import { ThumbnailEvents, thumbnailPath } from './thumbnails';
import { renameView } from '../authoring/revisions';
import { confirmAddAnother, removeView } from './view-actions';
import { ModelBadge } from '../local-model/model-badge';
import { canShare, openShareSheet } from '../sharing';
import { AgentActions, AgentSessionStore } from '../agent/store';
import { buildsMeter, homeUpgradeLine } from '../agent/quota';

// The header's grid-paper backdrop. Alternatives are defined in views-home.less:
// 'grid-major' (24px with stronger lines every 96px) and 'grid-accent' (the same in the
// accent color).
const BACKDROP_VARIANT = 'grid-fine';

interface ViewsHomeState {
  views: ViewManifest[];
  starters: Starter[];
  thumbnailStamps: { [viewId: string]: number };
  notice: string | null;
  selectedId: string | null;
  /** The View whose card shows its name as a field. */
  renamingId: string | null;
}

type MoveDirection = 'up' | 'down' | 'left' | 'right';

// A card in the home's grids: one of the user's Views, a dev example, a starter, or the card
// that creates a View, which has neither `view` nor `starter`.
interface HomeItem {
  key: string;
  name: string;
  view?: ViewManifest;
  starter?: Starter;
}

// Elements that act on Enter and Space themselves, so the grid leaves those keys to them.
const ACTIVATES_ITSELF = 'button, a[href], input, select, textarea, [contenteditable]';

function thumbnailStamp(viewId: string) {
  try {
    return fs.statSync(thumbnailPath(viewId)).mtimeMs;
  } catch {
    return 0;
  }
}

function manifestDescription(view: ViewManifest): string {
  const { description } = view.json || {};
  return typeof description === 'string' ? description.trim() : '';
}

function createItem(): HomeItem {
  return { key: 'create', name: localized('Create a View') };
}

function showError(err: Error) {
  AppEnv.showErrorDialog({ title: localized('Views'), message: err.message });
}

/**
 * The Views home: the user's Views, the starters that ship with the app, and the entry point
 * for building a new View with the authoring agent.
 */
export class ViewsHome extends React.Component<Record<string, never>, ViewsHomeState> {
  static displayName = 'ViewsHome';

  _unsubscribers: (() => void)[] = [];

  state: ViewsHomeState = {
    ...this._load(),
    notice: null,
    selectedId: null,
    renamingId: null,
  };

  _contentEl: HTMLElement | null = null;
  _revealSelection = false;
  _nameField = React.createRef<TextField>();

  // Local to the grids: they act once a card is clicked or a grid is tabbed to, and not while
  // focus is in the authoring panel, a modal, or anywhere else in the window.
  _keymapHandlers = {
    'core:focus-item': () => this._onActivationKey(this._openSelected),
    'core:delete-item': () => this._onActivationKey(this._removeSelected),
    'core:remove-from-view': () => this._onActivationKey(this._removeSelected),
    'core:previous-item': () => this._onMove('up'),
    'core:next-item': () => this._onMove('down'),
    'core:move-left': () => this._onMove('left'),
    'core:move-right': () => this._onMove('right'),
    'core:pop-sheet': () => this._acceptsKeys() && this.setState({ selectedId: null }),
  };

  componentDidMount() {
    const reload = () => this.setState(this._load());
    const rerender = () => this.forceUpdate();
    ViewRegistryEvents.on('changed', reload);
    ThumbnailEvents.on('changed', reload);
    ViewBadgeEvents.on('changed', rerender);
    this._unsubscribers = [
      () => ViewRegistryEvents.removeListener('changed', reload),
      () => ThumbnailEvents.removeListener('changed', reload),
      () => ViewBadgeEvents.removeListener('changed', rerender),
      AgentSessionStore.listen(() => this.forceUpdate()),
      onPinsChanged(() => this.forceUpdate()),
    ];
    AgentActions.refreshUsage();
  }

  componentDidUpdate(prevProps: Record<string, never>, prevState: ViewsHomeState) {
    if (this.state.renamingId && this.state.renamingId !== prevState.renamingId) {
      this._nameField.current?.focus();
    }
    const { selectedId } = this.state;
    // The selected View was removed, here or by another window.
    if (selectedId && !this._items().some((item) => item.key === selectedId)) {
      this.setState({ selectedId: null });
      return;
    }
    if (selectedId === prevState.selectedId) return;
    const card = this._cardEl(this.state.selectedId);
    if (!card) return;
    // Focus moves to the grid so aria-activedescendant is announced, as in MultiselectList.
    const grid = card.closest<HTMLElement>('[role="listbox"]');
    if (grid && !grid.contains(document.activeElement)) grid.focus({ preventScroll: true });
    if (this._revealSelection) card.scrollIntoView({ block: 'nearest' });
    this._revealSelection = false;
  }

  componentWillUnmount() {
    this._unsubscribers.forEach((fn) => fn());
  }

  // Pinned Views lead, in the nav rail's order.
  _orderedViews() {
    const yours = this.state.views.filter((v) => v.source !== 'example');
    const pinned = pinnedViewIds()
      .map((id) => yours.find((v) => v.id === id && v.placement === 'page'))
      .filter(Boolean);
    return {
      yours: [...pinned, ...yours.filter((v) => !pinned.includes(v))],
      examples: this.state.views.filter((v) => v.source === 'example'),
    };
  }

  _starterGroups() {
    const { starters } = this.state;
    return {
      dashboards: starters.filter((s) => s.placement === 'page'),
      sidebars: starters.filter((s) => s.placement === 'thread-sidebar'),
    };
  }

  // Every card, in the order the page draws them. Starters and Views have separate id spaces,
  // so a starter's key is prefixed.
  _items(): HomeItem[] {
    const { yours, examples } = this._orderedViews();
    const { dashboards, sidebars } = this._starterGroups();
    const viewItem = (view: ViewManifest): HomeItem => ({ key: view.id, name: view.name, view });
    return [
      ...yours.map(viewItem),
      createItem(),
      ...[...dashboards, ...sidebars].map((starter) => ({
        key: `starter:${starter.id}`,
        name: starter.name,
        starter,
      })),
      ...examples.map(viewItem),
    ];
  }

  _selectedItem() {
    return this._items().find((item) => item.key === this.state.selectedId) || null;
  }

  _cardEl(key: string | null) {
    if (!key || !this._contentEl) return null;
    return this._contentEl.querySelector<HTMLElement>(`[data-item-key="${CSS.escape(key)}"]`);
  }

  // The home stays mounted under a View's sheet, so the grid can hold focus while covered.
  _acceptsKeys() {
    return WorkspaceStore.topSheet() === WorkspaceStore.Sheet.Views;
  }

  _onActivationKey(fn: () => void) {
    if (!this._acceptsKeys()) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest(ACTIVATES_ITSELF)) return;
    this._guard(fn);
  }

  _onMove(direction: MoveDirection) {
    if (!this._acceptsKeys()) return;
    const items = this._items();
    const index = items.findIndex((item) => item.key === this.state.selectedId);
    let nextKey: string | null = null;
    if (index === -1) {
      nextKey = items.length ? items[0].key : null;
    } else if (direction === 'left' || direction === 'right') {
      const next = items[index + (direction === 'left' ? -1 : 1)];
      nextKey = next ? next.key : null;
    } else {
      nextKey = this._keyInNextRow(items[index].key, direction);
    }
    if (!nextKey) return;
    this._revealSelection = true;
    this.setState({ selectedId: nextKey });
  }

  // The column count follows the window width, so the card above or below is found by
  // position: the nearest row in that direction, then the card in it closest horizontally.
  _keyInNextRow(fromKey: string, direction: 'up' | 'down') {
    const origin = this._cardEl(fromKey);
    if (!origin) return null;
    const from = origin.getBoundingClientRect();
    const fromCenter = from.left + from.width / 2;
    const candidates = Array.from(this._contentEl.querySelectorAll<HTMLElement>('[data-item-key]'))
      .map((el) => ({ key: el.dataset.itemKey, rect: el.getBoundingClientRect() }))
      .filter(({ rect }) =>
        direction === 'down' ? rect.top >= from.bottom : rect.bottom <= from.top
      );
    if (!candidates.length) return null;
    const tops = candidates.map((c) => c.rect.top);
    const rowTop = direction === 'down' ? Math.min(...tops) : Math.max(...tops);
    const distance = (rect: DOMRect) => Math.abs(rect.left + rect.width / 2 - fromCenter);
    const row = candidates.filter((c) => Math.abs(c.rect.top - rowTop) < 1);
    row.sort((a, b) => distance(a.rect) - distance(b.rect));
    return row[0].key;
  }

  // A starter is added. A View the agent hasn't built opens its chat; a sidebar View has
  // nothing to open.
  _openItem(item: HomeItem) {
    const { view, starter } = item;
    if (starter) {
      this._onAddStarter(starter);
    } else if (!view) {
      openPanelForNewView().catch(showError);
    } else if (!view.built) {
      openPanelForView(view.id).catch(showError);
    } else if (view.placement === 'page') {
      openView(view.id);
    }
  }

  _openSelected = () => {
    const item = this._selectedItem();
    if (item) this._openItem(item);
  };

  // Like removing a thread, the selection moves to the next card, or the previous at the end.
  _remove(item: HomeItem) {
    if (!item.view || item.view.source === 'example') return;
    const items = this._items();
    const index = items.findIndex((i) => i.key === item.key);
    const neighbor = items[index + 1] || items[index - 1];
    if (removeView(item.view)) this.setState({ selectedId: neighbor ? neighbor.key : null });
  }

  _removeSelected = () => {
    const item = this._selectedItem();
    if (item) this._remove(item);
  };

  _onCardMouseDown = (item: HomeItem, event: React.MouseEvent) => {
    // Focusing the grid would end a rename.
    if ((event.target as HTMLElement).closest('input')) return;
    // Keeps focus on the grid, so Enter after clicking Pin opens the View rather than re-pinning.
    if ((event.target as HTMLElement).closest('button')) event.preventDefault();
    if (this.state.selectedId === item.key) {
      this._cardEl(item.key)
        ?.closest<HTMLElement>('[role="listbox"]')
        ?.focus({ preventScroll: true });
    } else {
      this.setState({ selectedId: item.key });
    }
  };

  _onCardDoubleClick = (item: HomeItem, event: React.MouseEvent) => {
    if ((event.target as HTMLElement).closest('button, input')) return;
    this._guard(() => this._openItem(item));
  };

  _cardProps(item: HomeItem, className?: string) {
    const selected = item.key === this.state.selectedId;
    return {
      id: `views-home-item-${item.key}`,
      className: classnames('views-home-card', 'selectable', className, { selected }),
      role: 'option',
      'aria-selected': selected,
      'aria-label': item.name,
      'data-item-key': item.key,
      onMouseDown: (e: React.MouseEvent) => this._onCardMouseDown(item, e),
      onDoubleClick: (e: React.MouseEvent) => this._onCardDoubleClick(item, e),
      // Thumbnails and posters are images, which Chromium drags by default; cards don't drag yet.
      onDragStart: (e: React.DragEvent) => e.preventDefault(),
    };
  }

  _renderGrid(label: string, keys: string[], cards: React.ReactNode[]) {
    const { selectedId } = this.state;
    return (
      <div
        className="views-home-grid"
        role="listbox"
        aria-label={label}
        tabIndex={0}
        aria-activedescendant={
          keys.includes(selectedId) ? `views-home-item-${selectedId}` : undefined
        }
      >
        {cards}
      </div>
    );
  }

  _renderViewGrid(views: ViewManifest[], label: string) {
    return this._renderGrid(
      label,
      views.map((v) => v.id),
      views.map((v) => this._renderViewCard(v))
    );
  }

  _renderInstalled(views: ViewManifest[]) {
    return this._renderGrid(
      localized('Installed'),
      [...views.map((v) => v.id), createItem().key],
      [...views.map((v) => this._renderViewCard(v)), this._renderCreateCard()]
    );
  }

  _load() {
    const views = allViews();
    const thumbnailStamps = {};
    views.forEach((v) => (thumbnailStamps[v.id] = thumbnailStamp(v.id)));
    return { views, starters: listStarters(), thumbnailStamps };
  }

  _onAddStarter = (starter: Starter) => {
    try {
      const name = uniqueViewName(starter.name);
      if (installedFromStarter(starter.id).length && !confirmAddAnother(starter.name, name)) {
        return;
      }
      const viewId = installStarter(starter);
      if (starter.placement === 'page') {
        openView(viewId);
      } else {
        this.setState({
          notice: localized('Added “%@”. It appears beside conversations when you open one.', name),
        });
      }
    } catch (err) {
      showError(err);
    }
  };

  _guard(fn: () => void) {
    try {
      fn();
    } catch (err) {
      showError(err);
    }
  }

  // Pin, Share and Remove use the mail toolbar's icons, so the card names only its main action.
  _renderIconButton(
    label: string,
    icon: React.ReactNode,
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => void,
    pressed?: boolean
  ) {
    return (
      <button
        className="btn views-home-icon-btn"
        title={label}
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
      >
        {icon}
      </button>
    );
  }

  // The pencil means editing everywhere in Views: on a View it opens the assistant, and here it
  // offers renaming too.
  _renderEditButton(view: ViewManifest) {
    return this._renderIconButton(localized('Edit'), <SVGIcons.Pencil />, (event) => {
      const { left, bottom } = event.currentTarget.getBoundingClientRect();
      const zoom = webFrame.getZoomFactor();
      require('@electron/remote')
        .Menu.buildFromTemplate([
          { label: localized('Rename'), click: () => this.setState({ renamingId: view.id }) },
          {
            label: localized('Edit with Assistant…'),
            click: () => openPanelForView(view.id).catch(showError),
          },
        ])
        .popup({ x: Math.round(left * zoom), y: Math.round((bottom + 4) * zoom) });
    });
  }

  _renderName(view: ViewManifest) {
    if (this.state.renamingId !== view.id) {
      return <div className="views-home-card-name">{view.name}</div>;
    }
    return (
      <TextField
        ref={this._nameField}
        className="views-home-card-name"
        aria-label={localized('Name')}
        placeholder={localized('Name')}
        value={view.name}
        onSave={(name) => renameView(view.id, name) ?? view.name}
        onBlur={() => this.setState({ renamingId: null })}
      />
    );
  }

  _renderRemoveButton(view: ViewManifest) {
    return this._renderIconButton(
      localized('Remove'),
      <RetinaImg name="toolbar-trash.png" mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />,
      () => this._guard(() => this._remove({ key: view.id, name: view.name, view }))
    );
  }

  _renderUpgradeLine() {
    if (IdentityStore.hasProFeatures()) return null;
    const usage = AgentSessionStore.accountUsage();
    // Rendered even when empty: usage arrives after the first paint, and its line is reserved so
    // the page doesn't shift.
    return <div className="views-home-usage">{usage && homeUpgradeLine(usage)}</div>;
  }

  _renderBuildsMeter() {
    const usage = AgentSessionStore.accountUsage();
    const meter = usage && buildsMeter(usage);
    if (!meter) return null;
    const { used, limit, label, detail } = meter;
    return (
      <div className={classnames('views-home-builds', { full: used >= limit })} title={detail}>
        <span className="views-home-builds-bar" aria-hidden="true">
          <span style={{ width: `${limit ? (used / limit) * 100 : 100}%` }} />
        </span>
        {label}
      </div>
    );
  }

  // Opens on a single click, unlike the cards beside it, which select first.
  _renderCreateCard() {
    const item = createItem();
    return (
      <div
        key={item.key}
        {...this._cardProps(item, 'create')}
        onMouseDown={undefined}
        onDoubleClick={undefined}
        onClick={() => this._guard(() => this._openItem(item))}
      >
        <div className="views-home-create-plus" aria-hidden="true">
          <SVGIcons.PlusOutline size={28} />
        </div>
        <div className="views-home-create-title">{item.name}</div>
      </div>
    );
  }

  _renderThumbnail(view: ViewManifest) {
    const stamp = this.state.thumbnailStamps[view.id];
    if (stamp) {
      return (
        <div className="views-home-thumb">
          <img alt="" src={`file://${thumbnailPath(view.id)}?${stamp}`} />
        </div>
      );
    }
    return (
      <div className="views-home-thumb empty">
        <RetinaImg name="plugins.png" mode={RetinaImg.Mode.ContentIsMask} />
      </div>
    );
  }

  _renderBadges(view: ViewManifest) {
    const session = AgentSessionStore.session(view.id);
    // A revision held until the user returns to the View, or a question for them.
    const waiting =
      session &&
      AgentSessionStore.activeViewId() !== view.id &&
      (!!session.pendingRequest || session.revisions.some((r) => r.status === 'applying'));
    const building = !waiting && session && session.working;
    return (
      <div className="views-home-badges">
        {view.built !== false && (
          <span className="views-home-badge">
            {view.placement === 'page' ? localized('Page') : localized('Sidebar')}
          </span>
        )}
        {badgeFor(view.id) && <span className="views-home-badge count">{badgeFor(view.id)}</span>}
        {building && <span className="views-home-badge working">{localized('Building…')}</span>}
        {waiting && (
          <span className="views-home-badge working">{localized('Waiting for you')}</span>
        )}
        {view.built === false && !building && !waiting && (
          <span className="views-home-badge">{localized('Not built yet')}</span>
        )}
      </div>
    );
  }

  _renderViewCard(view: ViewManifest) {
    if (!view.built) return this._renderUnbuiltCard(view);
    const removable = view.source !== 'example';
    const pinned = isPinned(view.id);
    return (
      <div key={view.id} {...this._cardProps({ key: view.id, name: view.name, view })}>
        {this._renderThumbnail(view)}
        <div className="views-home-card-body">
          <div className="views-home-card-header">
            {this._renderName(view)}
            {this._renderBadges(view)}
          </div>
          {manifestDescription(view) ? (
            <div className="views-home-card-description clamped">{manifestDescription(view)}</div>
          ) : (
            view.placement === 'thread-sidebar' && (
              <div className="views-home-card-description">
                {localized('Shows beside conversations when you open one.')}
              </div>
            )
          )}
        </div>
        <div className="views-home-card-actions">
          {view.placement === 'page' && (
            <button className="btn" onClick={() => this._guard(() => openView(view.id))}>
              {localized('Open')}
            </button>
          )}
          {declaredCredentials(view.id).length > 0 && (
            <button className="btn" onClick={() => openManageCredentials(view.id)}>
              {localized('Credentials')}
            </button>
          )}
          <div className="views-home-card-icons">
            {view.placement === 'page' &&
              this._renderIconButton(
                pinned ? localized('Unpin from navigation') : localized('Pin to navigation'),
                <SVGIcons.Pin filled={pinned} />,
                () => setPinned(view.id, !pinned),
                pinned
              )}
            {canShare(view.id) &&
              this._renderIconButton(
                localized('Share'),
                <RetinaImg
                  name="ic-toolbar-native-share.png"
                  mode={RetinaImg.Mode.ContentIsMask}
                  aria-hidden="true"
                />,
                () => openShareSheet(view.id)
              )}
            {view.source === 'user' && this._renderEditButton(view)}
            {removable && this._renderRemoveButton(view)}
          </div>
        </div>
      </div>
    );
  }

  // Its chat is the only way back to a View the agent hasn't built yet, so the card leads there.
  _renderUnbuiltCard(view: ViewManifest) {
    const openChat = () => openPanelForView(view.id).catch(showError);
    return (
      <div key={view.id} {...this._cardProps({ key: view.id, name: view.name, view })}>
        {this._renderThumbnail(view)}
        <div className="views-home-card-body">
          <div className="views-home-card-header">
            <div className="views-home-card-name">{view.name}</div>
            {this._renderBadges(view)}
          </div>
          <div className="views-home-card-description">
            {localized('Open its chat to see how it’s going or keep building.')}
          </div>
        </div>
        <div className="views-home-card-actions">
          <button className="btn" onClick={openChat}>
            {localized('Open Chat')}
          </button>
          <div className="views-home-card-icons">{this._renderRemoveButton(view)}</div>
        </div>
      </div>
    );
  }

  _renderStarters() {
    const { dashboards, sidebars } = this._starterGroups();
    return (
      <>
        {this._renderStarterSection(
          localized('Starter Dashboards'),
          localized('Full-page Views of your mail.'),
          dashboards
        )}
        {this._renderStarterSection(
          localized('Starter Sidebars'),
          localized('Shown beside an email while you read it.'),
          sidebars
        )}
      </>
    );
  }

  _renderStarterSection(title: string, description: string, starters: Starter[]) {
    if (!starters.length) return null;
    return (
      <ScrollingSection title={title} description={description}>
        {this._renderGrid(
          title,
          starters.map((s) => `starter:${s.id}`),
          starters.map((s) => this._renderStarterCard(s))
        )}
      </ScrollingSection>
    );
  }

  // A sidebar starter's poster is its panel centered on a blank page, so the card crops to the
  // panel and draws an email beside it.
  _renderStarterPoster(starter: Starter) {
    if (!starter.poster) {
      return (
        <div className="views-home-thumb empty">
          <RetinaImg name="plugins.png" mode={RetinaImg.Mode.ContentIsMask} />
        </div>
      );
    }
    const isSidebar = starter.placement === 'thread-sidebar';
    return (
      <div className={classnames('views-home-thumb', { 'beside-email': isSidebar })}>
        {isSidebar && (
          <div className="views-home-email" aria-hidden="true">
            <i className="avatar" />
            <i className="sender" />
            <i />
            <i />
            <i />
            <i className="last" />
          </div>
        )}
        <img alt="" src={`file://${starter.poster}`} />
      </div>
    );
  }

  _renderStarterCard(starter: Starter) {
    return (
      <div
        key={starter.id}
        {...this._cardProps(
          { key: `starter:${starter.id}`, name: starter.name, starter },
          'starter'
        )}
      >
        {this._renderStarterPoster(starter)}
        <div className="views-home-card-body">
          <div className="views-home-card-header">
            <div className="views-home-card-name">{starter.name}</div>
          </div>
          <div className="views-home-card-description clamped">{starter.description}</div>
        </div>
        <div className="views-home-card-actions">
          <button
            className="btn btn-emphasis"
            title={localized('Add it to your Views')}
            onClick={() => this._onAddStarter(starter)}
          >
            {localized('Add')}
          </button>
        </div>
      </div>
    );
  }

  _renderExamples(examples: ViewManifest[]) {
    const enabled = examplesEnabled();
    return (
      <>
        <div className="views-home-section-header views-home-examples-header">
          <h2 id="views-home-examples-title">{localized('Developer Examples')}</h2>
          <Switch
            checked={enabled}
            labelledBy="views-home-examples-title"
            onChange={() => setExamplesEnabled(!enabled)}
          />
        </div>
        {examples.length > 0 && this._renderViewGrid(examples, localized('Developer Examples'))}
      </>
    );
  }

  render() {
    const { notice } = this.state;
    const { yours, examples } = this._orderedViews();

    return (
      <ScrollRegion className="views-home">
        <div className={`views-home-backdrop ${BACKDROP_VARIANT}`} aria-hidden="true" />
        <div className="views-home-content" ref={(el) => (this._contentEl = el)}>
          <div className="views-home-header">
            <h1>{localized('Views')}</h1>
            <ModelBadge />
            {this._renderBuildsMeter()}
          </div>
          <p className="views-home-intro">
            {localized(
              "Ask for anything: a custom workflow, CRM sidebar, or package tracker. Mailspring builds it on the fly. After they're authored with example emails, Views unlock the data in your email with local AI."
            )}
          </p>

          {this._renderUpgradeLine()}
          {notice && <div className="views-home-notice">{notice}</div>}

          <KeyCommandsRegion className="views-home-items" localHandlers={this._keymapHandlers}>
            <h2>{localized('Installed (%@)', yours.length)}</h2>
            {this._renderInstalled(yours)}

            <hr className="views-home-divider" />
            {this._renderStarters()}

            {AppEnv.inDevMode() && this._renderExamples(examples)}
          </KeyCommandsRegion>
        </div>
      </ScrollRegion>
    );
  }
}
