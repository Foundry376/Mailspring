import { Categories } from 'mailspring-observables';
import { Template } from './components/scenario-editor-models';
import { localized } from './intl';

export const ConditionTemplates = [
  new Template('from', Template.Type.String, {
    name: localized('From'),
    placeholder: localized('Name or Address'),
    emptyHint: localized('Enter a name or address to match.'),
    valueForMessage: (message) =>
      [].concat(
        message.from.map((c) => c.email),
        message.from.map((c) => c.name)
      ),
  }),

  new Template('to', Template.Type.String, {
    name: localized('To'),
    placeholder: localized('Name or Address'),
    emptyHint: localized('Enter a name or address to match.'),
    valueForMessage: (message) =>
      [].concat(
        message.to.map((c) => c.email),
        message.to.map((c) => c.name)
      ),
  }),

  new Template('cc', Template.Type.String, {
    name: localized('Cc'),
    placeholder: localized('Name or Address'),
    emptyHint: localized('Enter a name or address to match.'),
    valueForMessage: (message) =>
      [].concat(
        message.cc.map((c) => c.email),
        message.cc.map((c) => c.name)
      ),
  }),

  new Template('bcc', Template.Type.String, {
    name: localized('Bcc'),
    placeholder: localized('Name or Address'),
    emptyHint: localized('Enter a name or address to match.'),
    valueForMessage: (message) =>
      [].concat(
        message.bcc.map((c) => c.email),
        message.bcc.map((c) => c.name)
      ),
  }),

  new Template('anyRecipient', Template.Type.String, {
    name: localized('Recipient'),
    placeholder: localized('Name or Address'),
    emptyHint: localized('Enter a name or address to match.'),
    valueForMessage: (message) => {
      const recipients = [].concat(message.to, message.cc, message.bcc);
      return [].concat(
        recipients.map((c) => c.email),
        recipients.map((c) => c.name)
      );
    },
  }),

  new Template('replyTo', Template.Type.String, {
    name: localized('Reply to'),
    placeholder: localized('Name or Address'),
    emptyHint: localized('Enter a name or address to match.'),
    valueForMessage: (message) =>
      [].concat(
        message.replyTo.map((c) => c.email),
        message.replyTo.map((c) => c.name)
      ),
  }),

  new Template('anyAttachmentName', Template.Type.String, {
    name: localized('Attachment name'),
    placeholder: localized('Text'),
    emptyHint: localized('Enter text to match.'),
    valueForMessage: (message) => message.files.map((f) => f.filename),
  }),

  new Template('hasAttachment', Template.Type.Enum, {
    name: localized('Has attachment'),
    emptyHint: localized('Choose True or False.'),
    values: [
      { name: localized('True'), value: 'true' },
      { name: localized('False'), value: 'false' },
    ],
    valueLabel: 'is:',
    valueForMessage: (message) => {
      return message.files && message.files.length > 0 ? 'true' : 'false';
    },
  }),

  new Template('starred', Template.Type.Enum, {
    name: localized('Starred'),
    emptyHint: localized('Choose True or False.'),
    values: [
      { name: localized('True'), value: 'true' },
      { name: localized('False'), value: 'false' },
    ],
    valueLabel: 'is:',
    valueForMessage: (message) => {
      return message.starred ? 'true' : 'false';
    },
  }),

  new Template('subject', Template.Type.String, {
    name: localized('Subject'),
    placeholder: localized('Text'),
    emptyHint: localized('Enter text to match.'),
    valueForMessage: (message) => {
      return message.subject;
    },
  }),

  new Template('body', Template.Type.String, {
    name: localized('Body'),
    placeholder: localized('Text'),
    emptyHint: localized('Enter text to match.'),
    valueForMessage: (message) => {
      return message.body;
    },
  }),
];

export const ActionTemplates = [
  new Template('markAsRead', Template.Type.None, { name: localized('Mark as Read') }),
  new Template('moveToTrash', Template.Type.None, { name: localized('Move to Trash') }),
  new Template('star', Template.Type.None, { name: localized('Star') }),
  new Template('forward', Template.Type.InputString, {
    name: localized('Forward'),
    valueLabel: 'to:',
    placeholder: localized('Email Address'),
    emptyHint: localized('Enter an email address.'),
  }),
];

export const ConditionMode = {
  Any: 'any',
  All: 'all',
};

export function ConditionTemplatesForAccount(account): Template[] {
  return account ? ConditionTemplates : [];
}

export function ActionTemplatesForAccount(account): Template[] {
  if (!account) {
    return [];
  }

  const templates = [...ActionTemplates];

  const CategoryNamesObservable = Categories.forAccount(account)
    .sort()
    .map((cats) => cats.filter((cat) => !cat.isLockedCategory()))
    .map((cats) =>
      cats.map((cat) => {
        return {
          name: cat.displayName || cat.name,
          value: cat.id,
        };
      })
    );

  if (account.usesLabels()) {
    templates.unshift(
      new Template('markAsImportant', Template.Type.None, {
        name: localized('Mark as Important'),
      })
    );
    templates.unshift(
      new Template('archive', Template.Type.None, {
        name: localized('Archive'),
      })
    );
    templates.unshift(
      new Template('applyLabel', Template.Type.Enum, {
        name: localized('Apply Label'),
        placeholder: localized('Choose a label'),
        emptyHint: localized('Choose a label.'),
        values: CategoryNamesObservable,
      })
    );
    templates.unshift(
      new Template('moveToLabel', Template.Type.Enum, {
        name: localized('Move to Label'),
        placeholder: localized('Choose a label'),
        emptyHint: localized('Choose a label.'),
        values: CategoryNamesObservable,
      })
    );
  } else {
    templates.push(
      new Template('changeFolder', Template.Type.Enum, {
        name: localized('Move Message'),
        placeholder: localized('Choose a folder'),
        emptyHint: localized('Choose a folder.'),
        valueLabel: 'to folder:',
        values: CategoryNamesObservable,
      })
    );
  }

  return templates;
}
