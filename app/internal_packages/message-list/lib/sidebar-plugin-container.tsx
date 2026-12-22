import React from 'react';
import { localized, Actions, FocusedContactsStore, Contact, DOMUtils } from 'mailspring-exports';
import { InjectedComponentSet, PanelBackButton } from 'mailspring-component-kit';
import { SidebarParticipantPicker } from './sidebar-participant-picker';

class FocusedContactStorePropsContainer extends React.Component<
  { children: React.ReactElement<any> },
  { sortedContacts: Contact[]; focusedContact: Contact; picking: boolean }
> {
  static displayName = 'FocusedContactStorePropsContainer';

  unsubscribe: () => void;

  constructor(props) {
    super(props);
    this.state = { ...this._getStateFromStores(), picking: false };
  }

  componentDidMount() {
    this.unsubscribe = FocusedContactsStore.listen(this._onChange);
  }

  componentWillUnmount() {
    this.unsubscribe();
  }

  _onChange = () => {
    this.setState({ ...this._getStateFromStores(), picking: false });
  };

  // Someone else shows once the store has their contact, which takes a moment.
  _onPick = (contact: Contact) => {
    if (contact.email === this.state.focusedContact.email) this.setState({ picking: false });
    else Actions.focusContact(contact);
  };

  _getStateFromStores() {
    return {
      sortedContacts: FocusedContactsStore.sortedContacts(),
      focusedContact: FocusedContactsStore.focusedContact(),
    };
  }

  render() {
    let classname = 'contact-panel';
    let inner = null;
    const { sortedContacts, focusedContact, picking } = this.state;
    if (focusedContact) {
      classname += ' visible';
      inner = (
        <>
          {picking && (
            <SidebarParticipantPicker
              contacts={sortedContacts}
              focusedContact={focusedContact}
              onPick={this._onPick}
            />
          )}
          <div style={{ display: picking ? 'none' : 'block' }}>
            {sortedContacts.length > 1 && (
              <PanelBackButton
                label={localized('%@ participants', sortedContacts.length)}
                onClick={() => this.setState({ picking: true })}
              />
            )}
            {React.cloneElement(this.props.children, { focusedContact })}
          </div>
        </>
      );
    }
    return (
      <aside className={classname} aria-label={localized('Contact information')}>
        {inner}
      </aside>
    );
  }
}

const SidebarPluginContainerInner = (props: { focusedContact?: Contact }) => {
  return (
    <InjectedComponentSet
      className="sidebar-contact-card"
      key={props.focusedContact.email}
      matching={{ role: 'MessageListSidebar:ContactCard' }}
      direction="column"
      exposedProps={{
        contact: props.focusedContact,
      }}
    />
  );
};

export class SidebarPluginContainer extends React.Component {
  static displayName = 'SidebarPluginContainer';

  static containerStyles = {
    order: 1,
    flexShrink: 0,
    // The calendar's event panel shows here too, and its date picker needs this width.
    minWidth: DOMUtils.getWorkspaceCssNumberProperty('event-panel-min-width', 220),
    maxWidth: 300,
  };

  render() {
    return (
      <FocusedContactStorePropsContainer>
        <SidebarPluginContainerInner />
      </FocusedContactStorePropsContainer>
    );
  }
}
