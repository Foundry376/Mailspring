import { localized } from 'mailspring-exports';

const displayedKeybindings = [
  {
    title: localized('Application'),
    items: [
      ['application:new-message', localized('New message')],
      ['window:sync-mail-now', localized('Sync new mail now')],
      ['core:focus-search', localized('Search')],
    ],
  },
  {
    title: localized('Actions'),
    items: [
      ['core:reply', localized('Reply')],
      ['core:reply-all', localized('Reply all')],
      ['core:forward', localized('Forward')],
      ['core:archive-item', localized('Archive')],
      ['core:delete-item', localized('Trash')],
      ['core:remove-from-view', localized('Remove from view')],
      ['core:gmail-remove-from-view', localized('Remove from view') + ' (Gmail)'],
      ['core:star-item', localized('Star')],
      ['core:snooze-item', localized('Snooze')],
      ['core:change-labels', localized('Change labels')],
      ['core:change-folders', localized('Change folder')],
      ['core:mark-as-read', localized('Mark as read')],
      ['core:report-as-spam', localized('Mark as spam')],
      ['core:mark-as-unread', localized('Mark as unread')],
      ['core:mark-important', localized('Mark as important') + ' (Gmail)'],
      ['core:mark-unimportant', localized('Mark as not important') + ' (Gmail)'],
      ['thread-list:mark-all-as-read', localized('Mark all as read')],
      ['core:remove-and-previous', localized('Remove and show previous')],
      ['core:remove-and-next', localized('Remove and show next')],
    ],
  },
  {
    title: localized('Selection'),
    items: [
      ['core:select-item', localized('Select conversation')],
      ['multiselect-list:select-all', localized('Select all conversations')],
      ['multiselect-list:deselect-all', localized('Deselect all conversations')],
      ['thread-list:select-read', localized('Select all read conversations')],
      ['thread-list:select-unread', localized('Select all unread conversations')],
      ['thread-list:select-starred', localized('Select all starred conversations')],
      ['thread-list:select-unstarred', localized('Select all unstarred conversations')],
    ],
  },
  {
    title: localized('Composer'),
    items: [
      ['composer:send-message', localized('Send message')],
      ['composer:focus-to', localized('Focus the %@ field', localized('To'))],
      ['composer:show-and-focus-cc', localized('Focus the %@ field', localized('Cc'))],
      ['composer:show-and-focus-bcc', localized('Focus the %@ field', localized('Bcc'))],

      ['contenteditable:insert-link', localized('Insert a link')],
      ['contenteditable:quote', localized('Insert a quote block')],
      ['contenteditable:numbered-list', localized('Insert numbered list')],
      ['contenteditable:bulleted-list', localized('Insert a bulleted list')],
      ['contenteditable:indent', localized('Indent')],
      ['contenteditable:outdent', localized('Outdent')],
      ['contenteditable:underline', localized('Underline')],
      ['contenteditable:bold', localized('Toggle bold')],
      ['contenteditable:italic', localized('Toggle italic')],

      ['composer:select-attachment', localized('Select file attachment')],
    ],
  },
  {
    title: localized('Navigation'),
    items: [
      ['core:pop-sheet', localized('Return to conversation list')],
      ['core:focus-item', localized('Open selected conversation')],
      ['core:previous-item', localized('Move to newer conversation')],
      ['core:next-item', localized('Move to older conversation')],
      ['core:find-in-thread', localized('Find in thread')],
    ],
  },
  {
    title: localized('Jumping'),
    items: [
      ['application:show-mail', localized('Go to %@', localized('Mail'))],
      ['application:show-calendar', localized('Go to %@', localized('Calendar'))],
      ['application:show-contacts', localized('Go to %@', localized('Contacts'))],
      ['application:show-activity', localized('Go to %@', localized('Activity'))],
      ['navigation:go-to-inbox', localized('Go to %@', localized('Inbox'))],
      ['navigation:go-to-unread', localized('Go to %@', localized('Unread'))],
      ['navigation:go-to-starred', localized('Go to %@', localized('Starred'))],
      ['navigation:go-to-sent', localized('Go to %@', localized('Sent Mail'))],
      ['navigation:go-to-drafts', localized('Go to %@', localized('Drafts'))],
      ['navigation:go-to-all', localized('Go to %@', localized('All Mail'))],
    ],
  },
];

export default displayedKeybindings;

/** Each listed command's name on the page. */
export const commandLabels: { [command: string]: string } = Object.fromEntries(
  displayedKeybindings.flatMap((section) =>
    section.items.map(([command, label]) => [command, label])
  )
);
