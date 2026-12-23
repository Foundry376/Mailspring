import { Folder } from 'mailspring-exports';

describe('Category', () => {
  describe('displayName', () => {
    it('strips known IMAP prefixes including [Gmail] and [Google Mail]', () => {
      expect(new Folder({ path: 'INBOX', accountId: 'a1' }).displayName).toBe('Inbox');
      expect(new Folder({ path: 'INBOX/Work', accountId: 'a1' }).displayName).toBe('Work');
      expect(new Folder({ path: 'INBOX.Work', accountId: 'a1' }).displayName).toBe('Work');
      expect(new Folder({ path: '[Gmail]/Sent Mail', accountId: 'a1' }).displayName).toBe(
        'Sent Mail'
      );
      expect(new Folder({ path: '[Google Mail]/Sent Mail', accountId: 'a1' }).displayName).toBe(
        'Sent Mail'
      );
      expect(new Folder({ path: '[Google Mail]/Trash', accountId: 'a1' }).displayName).toBe(
        'Trash'
      );
      expect(new Folder({ path: '[Mailspring]/Snoozed', accountId: 'a1' }).displayName).toBe(
        'Snoozed'
      );
      expect(new Folder({ path: 'Mailspring/Snoozed', accountId: 'a1' }).displayName).toBe(
        'Snoozed'
      );
    });

    it('returns the decoded path unchanged when no known prefix matches', () => {
      expect(new Folder({ path: 'Archive', accountId: 'a1' }).displayName).toBe('Archive');
      expect(new Folder({ path: '[Google Mail]', accountId: 'a1' }).displayName).toBe(
        '[Google Mail]'
      );
      expect(new Folder({ path: 'MailspringNotes', accountId: 'a1' }).displayName).toBe(
        'MailspringNotes'
      );
      expect(new Folder({ path: 'INBOX2025', accountId: 'a1' }).displayName).toBe('INBOX2025');
    });
  });
});
