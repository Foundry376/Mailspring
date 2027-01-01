import { Task, TaskError } from './task';
import * as Attributes from '../attributes';
import { Event } from '../models/event';
import { AttributeValues } from '../models/model';
import { localized } from '../../intl';
import { LocalizedErrorStrings } from '../../mailsync-process';

export class DestroyEventTask extends Task {
  static attributes = {
    ...Task.attributes,

    events: Attributes.Collection({
      modelKey: 'events',
      itemClass: Event,
    }),
  };

  events: Event[];

  static forRemoving({ events }: { events: Event[] }) {
    return new DestroyEventTask({
      events: events,
      accountId: events[0].accountId,
    });
  }

  constructor(data: AttributeValues<typeof DestroyEventTask.attributes> = {}) {
    super(data);
  }

  label() {
    if (this.events.length === 1) {
      return localized('Deleting event...');
    }
    return localized('Deleting %@ events...', this.events.length);
  }

  // deleteEvent removes only this row; a deleted series' exception rows go with the next full sync.
  async onSuccess() {
    AppEnv.mailsyncBridge.sendSyncCalendarNow(this.accountId);
  }

  // The engine leaves the event's row alone when a remote delete fails, so the event stays on the
  // calendar. Without this the delete just appears to do nothing.
  // Keys from TaskProcessor::performRemoteDestroyEvent, DAVWorker::deleteEvent, and
  // MicrosoftCalendarWorker::deleteEvent.
  onError({ key, debuginfo }: TaskError) {
    const messages: { [key: string]: string } = {
      'no-calendar': localized('The calendar this event belongs to is no longer available.'),
      'shared-resource': localized(
        'This occurrence shares a series with other events and cannot be deleted directly. Refresh the calendar and try again.'
      ),
      'delete-failed': localized('Some of the selected events could not be deleted.'),
      // The server's copy no longer has the etag we sent, so it refused the DELETE (If-Match).
      'Invalid Response Code: 412': localized(
        "This event changed since it was last loaded, so it wasn't deleted. Please try again."
      ),
    };
    const title =
      this.events && this.events.length > 1
        ? localized('Unable to delete events')
        : localized('Unable to delete event');
    const message =
      messages[key] ||
      LocalizedErrorStrings[key] ||
      `${localized('An unknown error has occurred')}: ${key}`;
    // Our copy may be out of date: until a sync replaces it, deleting again fails the same way.
    AppEnv.mailsyncBridge.sendSyncCalendarNow(this.accountId);
    AppEnv.showErrorDialog({ title, message }, { detail: debuginfo });
  }
}
