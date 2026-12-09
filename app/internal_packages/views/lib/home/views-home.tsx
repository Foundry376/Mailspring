import fs from 'fs';
import { declaredCredentials } from '../credentials/store';
import { openManageCredentials } from '../credentials/credential-sheet';
import React from 'react';
import classnames from 'classnames';
import { ModalStore, WorkspaceStore, localized } from 'mailspring-exports';
import { KeyCommandsRegion, RetinaImg, SVGIcons, ScrollRegion } from 'mailspring-component-kit';
import { ViewManifest, ViewRegistryEvents, allViews } from '../view-registry';
import { isPinned, onPinsChanged, pinnedViewIds, setPinned } from '../nav/pins';
import { ViewBadgeEvents, badgeFor } from '../nav/badges';
import { openView } from '../authoring';
import { createUnbuiltView } from '../authoring/revisions';
import { openPanelForView } from '../authoring-panel';
import { Starter, installStarter, listStarters } from './starters';
import { ThumbnailEvents, thumbnailPath } from './thumbnails';
import { removeView } from './view-actions';
import { ModelBadge } from '../local-model/model-badge';
import { canShare, openShareSheet } from '../sharing';
import { AgentActions, AgentSessionStore, newViewId } from '../agent/store';
import { homeUsageLine } from '../agent/quota';

// The header's grid-paper backdrop. Alternatives are defined in views-home.less:
// 'grid-major' (24px with stronger lines every 96px) and 'grid-accent' (the same in the
// accent color).
const BACKDROP_VARIANT = 'grid-fine';

// Building happens remotely; running happens here. Said wherever a View gets created.
const CLOUD_NOTE = () =>
  localized(
    "When you build a View, example emails and screenshots you explicitly share are sent to Mailspring's servers. Once built, Views are entirely private and use Apple Intelligence or open models to extract data and summarize mail locally on your computer."
  );

interface ViewsHomeState {
  views: ViewManifest[];
  starters: Starter[];
  thumbnailStamps: { [viewId: string]: number };
  creating: boolean;
  name: string;
  request: string;
  notice: string | null;
  selectedId: string | null;
}

type MoveDirection = 'up' | 'down' | 'left' | 'right';

// A card in the home's grids: one of the user's Views, a dev example, or a starter.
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
    creating: false,
    name: '',
    request: '',
    notice: null,
    selectedId: null,
  };

  _contentEl: HTMLElement | null = null;
  _revealSelection = false;

  // Local to the grids: they act once a card is clicked or a grid is tabbed to, and not while
  // focus is in the authoring panel or anywhere else in the window.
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
      ModalStore.listen(() => this.forceUpdate()),
    ];
    AgentActions.refreshUsage();
  }

  componentDidUpdate(prevProps: Record<string, never>, prevState: ViewsHomeState) {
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

  // Every card, in the order the page draws them. Starters and Views have separate id spaces,
  // so a starter's key is prefixed.
  _items(): HomeItem[] {
    const { yours, examples } = this._orderedViews();
    const viewItem = (view: ViewManifest): HomeItem => ({ key: view.id, name: view.name, view });
    return [
      ...yours.map(viewItem),
      ...this.state.starters.map((starter) => ({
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

  // The grid can keep focus while it's covered: the home stays mounted under a View's sheet,
  // and clicking Share opens the share sheet without moving focus out of the grid.
  _acceptsKeys() {
    return WorkspaceStore.topSheet() === WorkspaceStore.Sheet.Views && !ModalStore.isModalOpen();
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
    if ((event.target as HTMLElement).closest('button')) return;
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

  _load() {
    const views = allViews();
    const thumbnailStamps = {};
    views.forEach((v) => (thumbnailStamps[v.id] = thumbnailStamp(v.id)));
    return { views, starters: listStarters(), thumbnailStamps };
  }

  _onCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const notice = AgentSessionStore.newBuildUpgradeNotice();
    if (notice) {
      AgentSessionStore.showUpgradeForNotice(notice);
      return;
    }
    const name = this.state.name.trim();
    const request = this.state.request.trim();
    if (!name || !request) return;
    try {
      const viewId = newViewId(name);
      createUnbuiltView(viewId, name);
      AgentActions.start({ viewId, name, request });
    } catch (err) {
      showError(err);
      return;
    }
    // The authoring panel that just opened is all the feedback this needs.
    this.setState({ creating: false, name: '', request: '', notice: null });
  };

  _onAddStarter = (starter: Starter) => {
    try {
      const viewId = installStarter(starter);
      if (starter.placement === 'page') {
        openView(viewId);
      } else {
        this.setState({
          notice: localized(
            'Added “%@”. It appears beside conversations when you open one.',
            starter.name
          ),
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
  _renderIconButton(label: string, icon: React.ReactNode, onClick: () => void, pressed?: boolean) {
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

  _renderRemoveButton(view: ViewManifest) {
    return this._renderIconButton(
      localized('Remove'),
      <RetinaImg name="toolbar-trash.png" mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />,
      () => this._guard(() => this._remove({ key: view.id, name: view.name, view }))
    );
  }

  _renderUsage() {
    const usage = AgentSessionStore.accountUsage();
    const line = usage ? homeUsageLine(usage) : null;
    return line ? <div className="views-home-usage">{line}</div> : null;
  }

  _renderCreate() {
    const { creating, name, request } = this.state;
    const mustUpgrade = !!AgentSessionStore.newBuildUpgradeNotice();
    const incomplete = !name.trim() || !request.trim();

    if (!creating) {
      return (
        <button
          className="views-home-create"
          onClick={() => this.setState({ creating: true, notice: null })}
        >
          <div className="views-home-create-plus">+</div>
          <div>
            <div className="views-home-create-title">{localized('Create a View')}</div>
            <div className="views-home-create-subtitle">
              {localized(
                "Describe your View, share example emails, and Mailspring's AI builds it with you."
              )}
            </div>
          </div>
        </button>
      );
    }

    return (
      <form className="views-home-create-form" onSubmit={this._onCreate}>
        <div className="views-home-create-title">{localized('Create a View')}</div>
        <label>
          {localized('Name')}
          <input
            type="text"
            autoFocus
            maxLength={60}
            placeholder={localized('e.g. Receipts')}
            value={name}
            onChange={(e) => this.setState({ name: e.target.value })}
          />
        </label>
        <label>
          {localized('What should it show?')}
          <textarea
            rows={4}
            placeholder={localized(
              'e.g. Chart what I spend on Uber and Lyft each month, with a list of recent rides.'
            )}
            value={request}
            onChange={(e) => this.setState({ request: e.target.value })}
          />
        </label>
        <div className="views-home-create-note">{CLOUD_NOTE()}</div>
        <div className="views-home-create-actions">
          <button
            type="button"
            className="btn"
            onClick={() => this.setState({ creating: false, name: '', request: '' })}
          >
            {localized('Cancel')}
          </button>
          {mustUpgrade ? (
            <button type="submit" className="btn btn-emphasis">
              {localized('Start Building')}
            </button>
          ) : (
            <button
              type="submit"
              className={classnames('btn', 'btn-emphasis', { 'btn-disabled': incomplete })}
              disabled={incomplete}
            >
              {localized('Start Building')}
            </button>
          )}
        </div>
      </form>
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

  _renderBadges(view: { placement: string; id?: string; built?: boolean }) {
    const session = view.id ? AgentSessionStore.session(view.id) : null;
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
        {view.id && badgeFor(view.id) && (
          <span className="views-home-badge count">{badgeFor(view.id)}</span>
        )}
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
            <div className="views-home-card-name">{view.name}</div>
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

  _renderStarterCard(starter: Starter) {
    return (
      <div
        key={starter.id}
        {...this._cardProps(
          { key: `starter:${starter.id}`, name: starter.name, starter },
          'starter'
        )}
      >
        <div className={starter.poster ? 'views-home-thumb' : 'views-home-thumb empty'}>
          {starter.poster ? (
            <img alt="" src={`file://${starter.poster}`} />
          ) : (
            <RetinaImg name="plugins.png" mode={RetinaImg.Mode.ContentIsMask} />
          )}
        </div>
        <div className="views-home-card-body">
          <div className="views-home-card-header">
            <div className="views-home-card-name">{starter.name}</div>
            {this._renderBadges({ placement: starter.placement })}
          </div>
          <div className="views-home-card-description">{starter.description}</div>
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

  render() {
    const { starters, notice } = this.state;
    const { yours, examples } = this._orderedViews();

    return (
      <ScrollRegion className="views-home">
        <div className={`views-home-backdrop ${BACKDROP_VARIANT}`} aria-hidden="true" />
        <div className="views-home-content" ref={(el) => (this._contentEl = el)}>
          <div className="views-home-header">
            <h1>{localized('Views')}</h1>
            <ModelBadge />
          </div>
          <p className="views-home-intro">
            {localized(
              'Custom, live dashboards built from your mail — track packages, chart spending, organize work projects and more.'
            )}
          </p>

          {this._renderCreate()}
          {this._renderUsage()}
          {notice && <div className="views-home-notice">{notice}</div>}

          <KeyCommandsRegion
            className={classnames('views-home-items', { 'accepts-keys': this._acceptsKeys() })}
            localHandlers={this._keymapHandlers}
          >
            <h2>{localized('Your Views')}</h2>
            {yours.length ? (
              this._renderViewGrid(yours, localized('Your Views'))
            ) : (
              <div className="views-home-empty">
                {localized('You have no Views yet. Create one, or start from a starter below.')}
              </div>
            )}

            {starters.length > 0 && (
              <>
                <h2>{localized('Starters')}</h2>
                {this._renderGrid(
                  localized('Starters'),
                  starters.map((s) => `starter:${s.id}`),
                  starters.map((s) => this._renderStarterCard(s))
                )}
              </>
            )}

            {examples.length > 0 && (
              <>
                <h2>{localized('Developer Examples')}</h2>
                {this._renderViewGrid(examples, localized('Developer Examples'))}
              </>
            )}
          </KeyCommandsRegion>
        </div>
      </ScrollRegion>
    );
  }
}
