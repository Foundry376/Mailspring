import { Utils, localized } from 'mailspring-exports';
import React from 'react';
import { CSSTransition } from 'react-transition-group';

type MultiselectToolbarProps = {
  toolbarElement: JSX.Element;
  /**
   * When true, keeps `toolbarElement` mounted in a visually hidden, non-interactive
   * container even when `selectionCount === 0` so its global keyboard shortcuts stay
   * active (and popover-based shortcuts retain toolbar coordinates) without showing
   * the selection bar.
   */
  alwaysMountToolbar?: boolean;
  collection: 'thread' | 'draft';
  onClearSelection: (...args: any[]) => any;
  selectionCount: number;
};

/*
 * MultiselectToolbar renders a toolbar inside a horizontal bar and displays
 * a selection count and a button to clear the selection.
 *
 * The toolbar, or set of buttons, must be passed in as props.toolbarElement
 *
 * It will also animate its mounting and unmounting
 */
function selectionLabel(selectionCount: number, collection: MultiselectToolbarProps['collection']) {
  if (selectionCount === 0) {
    return '';
  }
  if (collection === 'draft') {
    return selectionCount === 1
      ? localized('1 draft selected')
      : localized('%@ drafts selected', selectionCount);
  }
  return selectionCount === 1
    ? localized('1 thread selected')
    : localized('%@ threads selected', selectionCount);
}

const MultiselectToolbar: React.FC<MultiselectToolbarProps> = React.memo(
  ({ toolbarElement, alwaysMountToolbar, collection, onClearSelection, selectionCount }) => (
    <div className={'selection-bar'}>
      <CSSTransition
        in={selectionCount > 0}
        classNames="selection-bar-absolute"
        timeout={200}
        unmountOnExit
      >
        <div className="absolute">
          <div className="inner">
            {selectionCount > 0 ? toolbarElement : null}
            <div className="centered">{selectionLabel(selectionCount, collection)}</div>
            <button style={{ order: 100 }} className="btn btn-toolbar" onClick={onClearSelection}>
              {localized('Clear Selection')}
            </button>
          </div>
        </div>
      </CSSTransition>
      {selectionCount === 0 && alwaysMountToolbar ? (
        <div className="invisible-keyboard-focus-toolbar" aria-hidden="true" {...{ inert: '' }}>
          {toolbarElement}
        </div>
      ) : null}
    </div>
  ),
  (prev, next) => Utils.isEqualReact(prev, next)
);
MultiselectToolbar.displayName = 'MultiselectToolbar';

export default MultiselectToolbar;
