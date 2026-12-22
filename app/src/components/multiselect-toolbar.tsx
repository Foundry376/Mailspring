import { Utils, localized } from 'mailspring-exports';
import React from 'react';
import { CSSTransition, TransitionGroup } from 'react-transition-group';

type MultiselectToolbarProps = {
  toolbarElement: JSX.Element;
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
  ({ toolbarElement, collection, onClearSelection, selectionCount }) => (
    <TransitionGroup className={'selection-bar'} component="div">
      {selectionCount > 0 ? (
        <CSSTransition key="absolute" classNames="selection-bar-absolute" timeout={200}>
          <div className="absolute">
            <div className="inner">
              {toolbarElement}
              <div className="centered">{selectionLabel(selectionCount, collection)}</div>
              <button style={{ order: 100 }} className="btn btn-toolbar" onClick={onClearSelection}>
                {localized('Clear Selection')}
              </button>
            </div>
          </div>
        </CSSTransition>
      ) : undefined}
    </TransitionGroup>
  ),
  (prev, next) => Utils.isEqualReact(prev, next)
);
MultiselectToolbar.displayName = 'MultiselectToolbar';

export default MultiselectToolbar;
