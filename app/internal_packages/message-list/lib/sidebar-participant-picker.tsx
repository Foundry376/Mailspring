import React from 'react';
import { Contact } from 'mailspring-exports';
import { ContactProfilePhoto } from 'mailspring-component-kit';

interface SidebarParticipantPickerProps {
  contacts: Contact[];
  focusedContact: Contact;
  onPick: (contact: Contact) => void;
}

/** Everyone on the email, to pick whose contact the sidebar shows. */
export const SidebarParticipantPicker = ({
  contacts,
  focusedContact,
  onPick,
}: SidebarParticipantPickerProps) => (
  <div className="sidebar-participant-picker">
    {contacts.map((contact) => (
      <button
        key={contact.email}
        aria-pressed={contact.email === focusedContact.email}
        onClick={() => onPick(contact)}
      >
        <ContactProfilePhoto contact={contact} loading={false} avatar={null} />
        <span className="participant">
          <span className="name" dir="auto">
            {contact.displayName({ includeAccountLabel: false })}
          </span>
          <span className="email" dir="auto">
            {contact.email}
          </span>
        </span>
      </button>
    ))}
  </div>
);
