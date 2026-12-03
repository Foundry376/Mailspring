import MailspringStore from 'mailspring-store';
import { AccountStore } from './account-store';
import WorkspaceStore from './workspace-store';
import DatabaseStore from './database-store';
import * as Actions from '../actions';
import { Model } from '../models/model';
import { DatabaseChangeRecord } from './database-change-record';
import { Thread } from '../models/thread';
import { Message } from '../models/message';

/**
Public: The FocusedContentStore provides access to the objects currently selected
or otherwise focused in the window. Normally, focus would be maintained internally
by components that show models. The FocusedContentStore makes the concept of
selection public so that you can observe focus changes and trigger your own changes
to focus.

Since {FocusedContentStore} is a Flux-compatible Store, you do not call setters
on it directly. Instead, use {Actions::setFocus} or
{Actions::setCursorPosition} to set focus. The FocusedContentStore observes
these models, changes it's state, and broadcasts to it's observers.

Note: The {FocusedContentStore} triggers when a focused model is changed, even if
it's ID has not. For example, if the user has a {Thread} selected and removes a tag,
{FocusedContentStore} will trigger so you can fetch the new version of the
{Thread}. If you observe the {FocusedContentStore} properly, you should always
have the latest version of the the selected object.

**Standard Collections**:

   - thread
   - file

**Example: Observing the Selected Thread**

```js
this.unsubscribe = FocusedContentStore.listen(this._onFocusChanged, this)

...

// Called when focus has changed, or when the focused model has been modified.
_onFocusChanged: =>
  thread = FocusedContentStore.focused('thread')
  if thread
    console.log(`${thread.subject} is selected!`)
  else
    console.log("No thread is selected!")
```

Section: Stores
*/
class FocusedContentStore extends MailspringStore {
  _focused: {
    [view: string]: Model | null;
  };
  _focusedUsingClick: {
    [view: string]: boolean;
  };
  _focusedAutomatically: {
    [view: string]: boolean;
  };
  _keyboardCursor: {
    [view: string]: Model | null;
  };
  _keyboardCursorEnabled: boolean;

  constructor() {
    super();
    this._resetInstanceVars();
    this.listenTo(AccountStore, this._onAccountsChange);
    this.listenTo(WorkspaceStore, this._onWorkspaceChange);
    this.listenTo(DatabaseStore, this._onDataChange);
    this.listenTo(Actions.setFocus, this._onFocus);
    this.listenTo(Actions.setCursorPosition, this._onFocusKeyboard);
  }

  triggerAfterAnimationFrame(payload: any) {
    window.requestAnimationFrame(() => this.trigger(payload));
  }

  _resetInstanceVars() {
    this._focused = {};
    this._focusedUsingClick = {};
    this._focusedAutomatically = {};
    this._keyboardCursor = {};
    this._keyboardCursorEnabled = WorkspaceStore.layoutMode() === 'list';
  }

  // Inbound Events

  _onAccountsChange = () => {
    // Ensure internal consistency by removing any focused items that belong
    // to accounts which no longer exist.
    const changed = [];
    const unfocused = [];

    for (const dict of [this._focused, this._keyboardCursor]) {
      for (const [collection, item] of Object.entries(dict)) {
        if (item && item.accountId && !AccountStore.accountForId(item.accountId)) {
          if (dict === this._focused) {
            unfocused.push(collection);
          } else {
            delete dict[collection];
            changed.push(collection);
          }
        }
      }
    }

    if (changed.length > 0) {
      this.trigger({ impactsCollection: (c) => changed.includes(c) });
    }
    this._unfocus(unfocused);
  };

  // Through the action rather than in place, so WorkspaceStore also closes the thread's sheet and sidebar.
  _unfocus(collections: string[]) {
    for (const collection of collections) {
      Actions.setFocus({ collection, item: null });
    }
  }

  _onFocusKeyboard = ({ collection, item }: { collection: string; item: Model | null }) => {
    if (item && !(item instanceof Model)) {
      throw new Error('focusKeyboard() requires a Model or null');
    }
    if (!collection) {
      throw new Error('focusKeyboard() requires a collection');
    }
    if (
      this._keyboardCursor[collection] &&
      item &&
      this._keyboardCursor[collection].id === item.id
    ) {
      return;
    }

    this._keyboardCursor[collection] = item;
    this.triggerAfterAnimationFrame({ impactsCollection: (c) => c === collection });
  };

  _onFocus = ({
    collection,
    item,
    usingClick,
    automatic,
  }: {
    collection: string;
    item: Model;
    usingClick?: boolean;
    automatic?: boolean;
  }) => {
    if (item && !(item instanceof Model)) {
      throw new Error('focus() requires a Model or null');
    }
    if (!collection) {
      throw new Error('focus() requires a collection');
    }

    // same item
    if (item && this._focused[collection] && this._focused[collection].id === item.id) {
      // Choosing the item the app focused for you makes it your choice.
      if (!automatic && this._focusedAutomatically[collection]) {
        this._focusedAutomatically[collection] = false;
        this.triggerAfterAnimationFrame({ impactsCollection: (c) => c === collection });
      }
      return;
    }

    // same nothing
    if (!item && !this._focused[collection]) {
      return;
    }

    this._focused[collection] = item;
    this._focusedUsingClick[collection] = usingClick;
    this._focusedAutomatically[collection] = automatic;
    if (item) {
      this._keyboardCursor[collection] = item;
    }
    this.triggerAfterAnimationFrame({ impactsCollection: (c) => c === collection });
  };

  _onWorkspaceChange = () => {
    const keyboardCursorEnabled = WorkspaceStore.layoutMode() === 'list';

    if (keyboardCursorEnabled !== this._keyboardCursorEnabled) {
      this._keyboardCursorEnabled = keyboardCursorEnabled;

      if (keyboardCursorEnabled) {
        for (const [collection, item] of Object.entries(this._focused)) {
          this._keyboardCursor[collection] = item;
        }
        this._focused = {};
      } else {
        // Focusing a thread opens it and marks it read, so the inbox's cursor stays a cursor
        // when a split-only section such as Contacts takes over the window.
        const showingMail = require('./focused-perspective-store').default.isShowingMail();
        for (const [collection, item] of Object.entries(this._keyboardCursor)) {
          if (collection === 'thread' && !showingMail) continue;
          this._onFocus({ collection, item });
        }
      }
    }
    this.trigger({ impactsCollection: () => true });
  };

  _onDataChange = (change: DatabaseChangeRecord<Model>) => {
    // If one of the objects we're storing in our focused or keyboard cursor
    // dictionaries has changed, we need to let our observers know, since they
    // may now be holding on to outdated data.
    if (!change || !change.objectClass) {
      return;
    }

    const touched = [];
    const unfocused = [];

    for (const data of [this._focused, this._keyboardCursor]) {
      for (const [key, val] of Object.entries(data)) {
        if (!val || val.constructor.name !== change.objectClass) {
          continue;
        }
        for (const obj of change.objects) {
          if (val.id === obj.id) {
            if (change.type === 'unpersist' && data === this._focused) {
              unfocused.push(key);
            } else {
              data[key] = change.type === 'unpersist' ? null : obj;
              touched.push(key);
            }
          }
        }
      }
    }

    if (touched.length > 0) {
      this.trigger({ impactsCollection: (c) => c in touched });
    }
    this._unfocus(unfocused);
  };

  // Public Methods

  /**
  Public: Returns the focused {Model} in the collection specified,
  or undefined if no item is focused.

  - `collection` The {String} name of a collection. Standard collections are
    listed above.
  */
  focused(collection: 'thread'): Thread | null;
  focused(collection: 'message'): Message | null;
  focused(collection: string): Model | null;
  focused(collection: string) {
    return this._focused[collection];
  }

  /**
  Public: Returns the ID of the focused {Model} in the collection specified,
  or undefined if no item is focused.

  - `collection` The {String} name of a collection. Standard collections are
    listed above.
  */
  focusedId(collection: string) {
    return this._focused[collection] && this._focused[collection].id;
  }

  /**
  Public: Returns true if the item for the collection was focused via a click or
  false otherwise.

  - `collection` The {String} name of a collection. Standard collections are
    listed above.
  */
  didFocusUsingClick(collection: string) {
    return this._focusedUsingClick[collection] || false;
  }

  /**
  Public: Returns true if the item was focused for the user rather than by them, as when
  the thread they had open leaves the list and the next one takes its place.

  - `collection` The {String} name of a collection. Standard collections are
    listed above.
  */
  didFocusAutomatically(collection: string) {
    return this._focusedAutomatically[collection] || false;
  }

  /**
  Public: Returns the {Model} the keyboard is currently focused on
  in the collection specified. Keyboard focus is not always separate from
  primary focus (selection). You can use {::keyboardCursorEnabled} to determine
  whether keyboard focus is enabled.

  - `collection` The {String} name of a collection. Standard collections are
    listed above.
  */
  keyboardCursor(collection: string) {
    return this._keyboardCursor[collection];
  }

  /**
  Public: Returns the ID of the {Model} the keyboard is currently focused on
  in the collection specified. Keyboard focus is not always separate from
  primary focus (selection). You can use {::keyboardCursorEnabled} to determine
  whether keyboard focus is enabled.

  - `collection` The {String} name of a collection. Standard collections are
    listed above.
  */
  keyboardCursorId(collection: string) {
    return this._keyboardCursor[collection] && this._keyboardCursor[collection].id;
  }

  /**
  Public: Returns a {Boolean} - `true` if the keyboard cursor concept applies in
  the current {WorkspaceStore} layout mode. The keyboard cursor is currently only
  enabled in `list` mode.
  */
  keyboardCursorEnabled() {
    return this._keyboardCursorEnabled;
  }
}

export default new FocusedContentStore();
