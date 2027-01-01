import { DestroyEventTask } from '../../src/flux/tasks/destroy-event-task';

describe('DestroyEventTask', () => {
  describe('onError', () => {
    let showErrorDialog: jasmine.Spy;

    beforeEach(() => {
      showErrorDialog = spyOn(AppEnv, 'showErrorDialog');
      spyOn(AppEnv.mailsyncBridge, 'sendSyncCalendarNow');
    });

    it('shows a localized message for known engine keys', () => {
      const task = new DestroyEventTask({
        accountId: 'account-1',
        events: [{ id: 'e1' }],
      } as any);

      task.onError({ key: 'no-calendar', debuginfo: 'Calendar not found for event deletion' });

      const [{ title, message }, { detail }] = showErrorDialog.mostRecentCall.args;
      expect(title).toBe('Unable to delete event');
      expect(message).toContain('no longer available');
      expect(detail).toBe('Calendar not found for event deletion');
    });

    it('explains that the event changed on the server when the delete is refused (412)', () => {
      const task = new DestroyEventTask({
        accountId: 'account-1',
        events: [{ id: 'e1' }],
      } as any);

      task.onError({
        key: 'Invalid Response Code: 412',
        debuginfo: 'https://example.test/event.ics RETURNED Precondition Failed',
      });

      const [{ title, message }, { detail }] = showErrorDialog.mostRecentCall.args;
      expect(title).toBe('Unable to delete event');
      expect(message).toContain('changed since it was last loaded');
      expect(message).not.toContain('412');
      expect(detail).toContain('Precondition Failed');
    });

    it('syncs the calendar so that deleting again uses the current copy', () => {
      const task = new DestroyEventTask({
        accountId: 'account-1',
        events: [{ id: 'e1' }],
      } as any);

      task.onError({ key: 'Invalid Response Code: 412', debuginfo: '' });

      expect(AppEnv.mailsyncBridge.sendSyncCalendarNow).toHaveBeenCalledWith('account-1');
    });

    it('uses a plural title when deleting multiple events', () => {
      const task = new DestroyEventTask({
        accountId: 'account-1',
        events: [{ id: 'e1' }, { id: 'e2' }],
      } as any);

      task.onError({
        key: 'delete-failed',
        debuginfo: 'Could not delete 2 of 2 events; first: Invalid Response Code: 403',
      });

      const [{ title, message }, { detail }] = showErrorDialog.mostRecentCall.args;
      expect(title).toBe('Unable to delete events');
      expect(message).toContain('Some of the selected events could not be deleted.');
      expect(detail).toContain('Could not delete 2 of 2 events');
    });

    it('falls back to LocalizedErrorStrings for standard sync errors', () => {
      const task = new DestroyEventTask({
        accountId: 'account-1',
        events: [{ id: 'e1' }],
      } as any);

      task.onError({ key: 'ErrorConnection', debuginfo: 'Network timeout' });

      const [{ title, message }, { detail }] = showErrorDialog.mostRecentCall.args;
      expect(title).toBe('Unable to delete event');
      expect(message).toContain('Connection Error');
      expect(detail).toBe('Network timeout');
    });

    it('shows the engine key when it has no text for it', () => {
      const task = new DestroyEventTask({
        accountId: 'account-1',
        events: [{ id: 'e1' }],
      } as any);

      task.onError({
        key: 'Invalid Response Code: 404',
        debuginfo: 'DELETE https://example.test/event.ics',
      });

      const [{ title, message }, { detail }] = showErrorDialog.mostRecentCall.args;
      expect(title).toBe('Unable to delete event');
      expect(message).toContain('Invalid Response Code: 404');
      expect(detail).toBe('DELETE https://example.test/event.ics');
    });
  });
});
