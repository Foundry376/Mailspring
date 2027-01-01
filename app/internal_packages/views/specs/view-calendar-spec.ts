import {
  AccountStore,
  Actions,
  Calendar,
  CalendarUtils,
  Contact,
  DatabaseStore,
  Event,
  ICSEventHelpers,
  QuerySubscriptionPool,
} from 'mailspring-exports';
import { HANDLERS } from '../lib/bridge/handlers';
import { ViewBridge } from '../lib/view-bridge';
import { FULL_GRANT } from '../../../src/services/mail-access/grant';
import { ViewGrant, ViewPermission } from '../lib/bridge/grant';
import { freeBusy, parseRange, serializeEvents } from '../lib/bridge/events';
import {
  createEvent,
  deleteEvent,
  listCalendars,
  otherParticipants,
  rsvp,
  updateEvent,
} from '../lib/bridge/calendar';

const grantWith = (permissions: ViewPermission[]): ViewGrant => ({
  viewId: 'spec',
  namespace: 'view:spec',
  permissions: new Set(permissions),
  scope: FULL_GRANT,
});
const WRITE = grantWith(['calendar.read', 'calendar.write']);

async function errorFrom(fn: () => any) {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  return null;
}

const ME = 'me@example.com';

function invitationICS({ attendees = [ME, 'guest@example.com'], recurring = false } = {}) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:abc@example.com',
    'DTSTAMP:20261001T000000Z',
    'DTSTART:20261012T170000Z',
    'DTEND:20261012T180000Z',
    'SUMMARY:Planning',
    ...(recurring ? ['RRULE:FREQ=WEEKLY'] : []),
    'ORGANIZER:mailto:boss@example.com',
    ...attendees.map((a) => `ATTENDEE;CN=${a.split('@')[0]};PARTSTAT=NEEDS-ACTION:mailto:${a}`),
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

const occurrence = (overrides: any = {}) => ({
  id: 'ev1-e1792000000',
  eventId: 'ev1',
  calendarId: 'c1',
  start: '2026-10-12T17:00:00.000Z',
  end: '2026-10-12T18:00:00.000Z',
  isAllDay: false,
  status: 'CONFIRMED',
  myStatus: 'accepted',
  attendees: [],
  organizer: null,
  ...overrides,
});

describe('Views calendar API', function () {
  let dialog: jasmine.Spy;

  beforeEach(() => {
    spyOn(Contact.prototype, 'isMe').andCallFake(function () {
      return this.email === ME;
    });
    dialog = jasmine.createSpy('showMessageBoxSync').andReturn(0);
    const remote = require('@electron/remote');
    spyOn(remote.dialog, 'showMessageBoxSync').andCallFake((...args) => dialog(...args));
    spyOn(Actions, 'queueTask');
  });

  describe('reads', () => {
    it('lists allowed calendars and marks the first writable one per account as default', () => {
      const calendars = [
        new Calendar({ id: 'ro', accountId: 'a1', name: 'Holidays', readOnly: true } as any),
        new Calendar({ id: 'c1', accountId: 'a1', name: 'Work', color: '#f00' } as any),
        new Calendar({ id: 'c2', accountId: 'a1', name: 'Home' } as any),
      ];
      const out = listCalendars(WRITE, calendars);
      expect(out.map((c) => [c.id, c.isDefault, c.readOnly])).toEqual([
        ['ro', false, true],
        ['c1', true, false],
        ['c2', false, false],
      ]);
      expect(out[1].color).toBe('#f00');
    });

    it('parses range filters and rejects bad ones', () => {
      const r = parseRange({
        start: '2026-10-01',
        end: '2026-10-08',
        calendarIds: ['c1'],
        attendee: 'Boss@Example.com',
      });
      expect(r.startUnix).toBe(new Date(2026, 9, 1).getTime() / 1000);
      expect(r.calendarIds).toEqual(['c1']);
      expect(r.attendee).toBe('boss@example.com');
      expect(r.includeDeclined).toBe(false);
      expect(() =>
        parseRange({ start: '2026-10-01', end: '2026-10-08', calendarIds: 'c1' })
      ).toThrow();
    });

    it('finds video links and the stored event behind an occurrence', () => {
      const { extractMeetingUrl, parseOccurrenceId } = CalendarUtils;
      expect(
        extractMeetingUrl('Room 4', 'Join: https://us02web.zoom.us/j/123?pwd=x for the call')
      ).toBe('https://us02web.zoom.us/j/123?pwd=x');
      expect(extractMeetingUrl('https://meet.google.com/abc-defg-hij', '')).toBe(
        'https://meet.google.com/abc-defg-hij'
      );
      expect(extractMeetingUrl('See https://example.com', 'then https://zoom.us/j/1')).toBe(
        'https://zoom.us/j/1'
      );
      expect(extractMeetingUrl('Cafe', 'no link')).toBe(null);
      expect(parseOccurrenceId('8f2a-e1792000000')).toEqual({ eventId: '8f2a', start: 1792000000 });
      expect(parseOccurrenceId('8f2a-e-86400')).toEqual({ eventId: '8f2a', start: -86400 });
      expect(parseOccurrenceId('8f2a-e0').eventId).toBe('8f2a');
      expect(parseOccurrenceId('8f2a')).toEqual({ eventId: '8f2a', start: null });
    });

    it("lists a holiday subscribed from two accounts once, and each account's copy of a meeting", () => {
      const range = parseRange({ start: '2026-10-12T00:00:00Z', end: '2026-10-13T00:00:00Z' });
      const row = (
        id: string,
        accountId: string,
        calendarId: string,
        ics: string,
        icsuid: string
      ) => new Event({ id, accountId, calendarId, ics, icsuid } as any);
      const holiday = invitationICS({ attendees: [] }).replace('abc@example.com', 'holiday@x');
      const events = [
        row('h1', 'a1', 'hol1', holiday, 'holiday@x'),
        row('h2', 'a2', 'hol2', holiday, 'holiday@x'),
        row('m1', 'a1', 'c1', invitationICS(), 'abc@example.com'),
        row('m2', 'a2', 'c2', invitationICS(), 'abc@example.com'),
      ];
      const calendars = [
        new Calendar({ id: 'hol1', accountId: 'a1', readOnly: true } as any),
        new Calendar({ id: 'hol2', accountId: 'a2', readOnly: true } as any),
        new Calendar({ id: 'c1', accountId: 'a1' } as any),
        new Calendar({ id: 'c2', accountId: 'a2' } as any),
      ];
      const out = serializeEvents(WRITE, events, calendars, range);
      expect(out.map((e) => e.calendarId).sort()).toEqual(['c1', 'c2', 'hol1']);
    });

    it('lists the read-only copy of an occurrence when the range leaves out the copy before it', () => {
      const range = parseRange({ start: '2026-10-12T00:00:00Z', end: '2026-10-13T00:00:00Z' });
      const row = (id: string, calendarId: string, ics: string) =>
        new Event({ id, accountId: 'a1', calendarId, ics, icsuid: 'abc@example.com' } as any);
      const declined = invitationICS().replace(
        `PARTSTAT=NEEDS-ACTION:mailto:${ME}`,
        `PARTSTAT=DECLINED:mailto:${ME}`
      );
      const accepted = invitationICS().replace(
        `PARTSTAT=NEEDS-ACTION:mailto:${ME}`,
        `PARTSTAT=ACCEPTED:mailto:${ME}`
      );
      const events = [row('mine', 'c1', declined), row('shared', 'ro', accepted)];
      const calendars = [
        new Calendar({ id: 'c1', accountId: 'a1' } as any),
        new Calendar({ id: 'ro', accountId: 'a1', readOnly: true } as any),
      ];
      expect(serializeEvents(WRITE, events, calendars, range).map((e) => e.calendarId)).toEqual([
        'ro',
      ]);
      const onlyShared = parseRange({
        start: '2026-10-12T00:00:00Z',
        end: '2026-10-13T00:00:00Z',
        calendarIds: ['ro'],
        includeDeclined: true,
      });
      expect(
        serializeEvents(WRITE, events, calendars, onlyShared).map((e) => e.calendarId)
      ).toEqual(['ro']);
    });

    describe('when a calendar is unchecked in the calendar', () => {
      const DISABLED_CALENDARS = 'mailspring.disabledCalendars';
      const RANGE = { start: '2026-10-12T00:00:00Z', end: '2026-10-13T00:00:00Z' };
      const row = (calendarId: string) =>
        new Event({
          id: `event-${calendarId}`,
          accountId: 'a1',
          calendarId,
          ics: invitationICS({ attendees: [] }).replace('abc@', `${calendarId}@`),
          icsuid: `${calendarId}@example.com`,
          recurrenceStart: Date.parse('2026-10-12T17:00:00Z') / 1000,
          recurrenceEnd: Date.parse('2026-10-12T18:00:00Z') / 1000,
        } as any);
      const calendars = ['work', 'old'].map((id) => new Calendar({ id, accountId: 'a1' } as any));
      const events = [row('work'), row('old')];
      const rowsFor = (query: any) =>
        query.objectClass() === Calendar.name
          ? calendars
          : events.filter((e) => query._matchers.every((m) => m.evaluate(e)));
      const subscribeTo = (kind: string, params: any) => {
        const results = [];
        (ViewBridge.prototype as any).observableFor
          .call({ grant: WRITE }, kind, params)
          .subscribe(({ data }) => results.push(data));
        return results;
      };
      const calendarIds = (found: any[]) => found.map((e) => e.calendarId);

      beforeEach(() => {
        AppEnv.config.set(DISABLED_CALENDARS, ['old']);
        spyOn(DatabaseStore, 'run').andCallFake((query) => Promise.resolve(rowsFor(query)));
        spyOn(QuerySubscriptionPool, 'add').andCallFake((query, callback) => {
          callback(rowsFor(query));
          return () => {};
        });
      });

      it('leaves its events out of one-time reads', async () => {
        const found = await HANDLERS['events.find']({ grant: WRITE } as any, RANGE);
        expect(calendarIds(found)).toEqual(['work']);
      });

      it('includes its events when the View asks for that calendar', async () => {
        const params = { ...RANGE, calendarIds: ['old'] };
        const found = await HANDLERS['events.find']({ grant: WRITE } as any, params);
        expect(calendarIds(found)).toEqual(['old']);
      });

      it('updates a live list of events when the calendar is checked again', () => {
        const results = subscribeTo('events', RANGE);
        expect(results.map(calendarIds)).toEqual([['work']]);
        AppEnv.config.set(DISABLED_CALENDARS, []);
        expect(calendarIds(results[results.length - 1]).sort()).toEqual(['old', 'work']);
      });

      it('updates live busy time when every calendar is unchecked', () => {
        const results = subscribeTo('freeBusy', RANGE);
        expect(results[results.length - 1].busyMinutes).toBe(60);
        AppEnv.config.set(DISABLED_CALENDARS, ['old', 'work']);
        expect(results[results.length - 1].busyMinutes).toBe(0);
      });

      it('marks it as disabled in a one-time list of calendars', async () => {
        const found: any[] = await HANDLERS['calendars.find']({ grant: WRITE } as any, {});
        expect(found.map((c) => [c.id, c.isDisabled])).toEqual([
          ['work', false],
          ['old', true],
        ]);
      });

      it('updates a live list of calendars when one is checked or unchecked', () => {
        const results = subscribeTo('calendars', {});
        const disabled = () =>
          results[results.length - 1].filter((c) => c.isDisabled).map((c) => c.id);
        expect(disabled()).toEqual(['old']);
        AppEnv.config.set(DISABLED_CALENDARS, ['work']);
        expect(disabled()).toEqual(['work']);
        AppEnv.config.set(DISABLED_CALENDARS, undefined);
        expect(disabled()).toEqual([]);
      });
    });

    it('reports an invitation we have not answered as tentative', () => {
      spyOn(AccountStore, 'accountForEmail').andCallFake((email) =>
        email === ME ? ({ id: 'a1' } as any) : null
      );
      const range = parseRange({ start: '2026-10-12T00:00:00Z', end: '2026-10-13T00:00:00Z' });
      const events = [
        new Event({
          id: 'e1',
          accountId: 'a1',
          calendarId: 'c1',
          ics: invitationICS(),
          icsuid: 'abc@example.com',
        } as any),
      ];
      const calendars = [new Calendar({ id: 'c1', accountId: 'a1' } as any)];
      expect(serializeEvents(WRITE, events, calendars, range)[0].status).toBe('TENTATIVE');
    });

    it('merges busy time, ignoring declined, cancelled and all-day events', () => {
      const range = parseRange({ start: '2026-10-12T00:00:00Z', end: '2026-10-13T00:00:00Z' });
      const result = freeBusy(
        [
          occurrence(),
          occurrence({ start: '2026-10-12T17:30:00.000Z', end: '2026-10-12T19:00:00.000Z' }),
          occurrence({
            start: '2026-10-12T20:00:00.000Z',
            end: '2026-10-12T21:00:00.000Z',
            myStatus: 'declined',
          }),
          occurrence({
            start: '2026-10-12T21:00:00.000Z',
            end: '2026-10-12T22:00:00.000Z',
            status: 'CANCELLED',
          }),
          occurrence({
            isAllDay: true,
            start: '2026-10-12T00:00:00.000Z',
            end: '2026-10-13T00:00:00.000Z',
          }),
        ] as any,
        range
      );
      expect(result.busy).toEqual([
        { start: '2026-10-12T17:00:00.000Z', end: '2026-10-12T19:00:00.000Z' },
      ]);
      expect(result.busyMinutes).toBe(120);
    });
  });

  describe('writes', () => {
    let calendar: Calendar;
    let event: Event;

    beforeEach(() => {
      calendar = new Calendar({ id: 'c1', accountId: 'a1', name: 'Work' } as any);
      event = new Event({
        id: 'ev1',
        calendarId: 'c1',
        accountId: 'a1',
        ics: invitationICS(),
        icsuid: 'abc@example.com',
        recurrenceStart: 1792000000,
        recurrenceEnd: 1792003600,
      } as any);
      spyOn(AccountStore, 'accountForEmail').andCallFake((email) =>
        email && email.toLowerCase() === ME ? ({ id: 'a1' } as any) : null
      );
      spyOn(DatabaseStore, 'find').andCallFake((klass, id) =>
        Promise.resolve(
          klass === Calendar ? (id === 'c1' ? calendar : null) : id === 'ev1' ? event : null
        )
      );
    });

    it('names the people a change would email, never the user', () => {
      expect(otherParticipants(invitationICS())).toEqual(['guest@example.com']);
    });

    it('RSVPs like the calendar: records our answer and emails the organizer, once confirmed', async () => {
      spyOn(AccountStore, 'accountForId').andReturn({ id: 'a1', provider: 'imap' } as any);
      await rsvp('spec', WRITE, 'ev1-e1792000000', 'accepted');
      expect(dialog).toHaveBeenCalled();
      expect(dialog.mostRecentCall.args[0].detail).toContain('boss@example.com');
      const tasks = (Actions.queueTask as any as jasmine.Spy).calls.map((c) => c.args[0]);
      const write = tasks.find((t) => t.constructor.name === 'SyncbackEventTask');
      const ics = write.event.ics.replace(/\r?\n /g, '');
      expect(ics).toMatch(/PARTSTAT=ACCEPTED[^\n]*mailto:me@example.com/);
      expect(ics).toMatch(/PARTSTAT=NEEDS-ACTION[^\n]*mailto:guest@example.com/);
      // The emailed REPLY can't be retracted, so the write isn't offered for undo.
      expect(write.canBeUndone).toBe(false);
      const reply = tasks.find((t) => t.constructor.name === 'EventRSVPTask');
      expect(reply).toBeDefined();
      expect(reply.to).toBe('boss@example.com');
    });

    it('does nothing when the user declines the confirmation', async () => {
      dialog.andReturn(1);
      const err = await errorFrom(() => rsvp('spec', WRITE, 'ev1', 'declined'));
      expect(err.code).toBe('cancelled');
      expect(Actions.queueTask).not.toHaveBeenCalled();
    });

    it('refuses RSVPs to events the user is not invited to', async () => {
      event.ics = invitationICS({ attendees: ['guest@example.com'] });
      expect((await errorFrom(() => rsvp('spec', WRITE, 'ev1', 'accepted'))).code).toBe('invalid');
    });

    it('still emails the organizer when our copy of the event is read-only', async () => {
      calendar.readOnly = true;
      await rsvp('spec', WRITE, 'ev1', 'tentative');
      const tasks = (Actions.queueTask as any as jasmine.Spy).calls.map((c) => c.args[0]);
      expect(tasks.map((t) => t.constructor.name)).toEqual(['EventRSVPTask']);
    });

    it('creates private events silently but confirms before inviting guests', async () => {
      const base = {
        calendarId: 'c1',
        title: 'Focus',
        start: '2026-10-13T15:00:00Z',
        end: '2026-10-13T16:00:00Z',
      };
      await createEvent('spec', WRITE, base);
      expect(dialog).not.toHaveBeenCalled();
      expect((Actions.queueTask as any as jasmine.Spy).callCount).toBe(1);
      // The calendar editor's default reminder, which a timed event gets wherever it is created.
      const created = (Actions.queueTask as any as jasmine.Spy).mostRecentCall.args[0];
      expect(created.event.ics).toContain('TRIGGER:-PT10M');

      await createEvent('spec', WRITE, { ...base, attendees: [{ email: 'guest@example.com' }] });
      expect(dialog).toHaveBeenCalled();
      expect((Actions.queueTask as any as jasmine.Spy).callCount).toBe(2);

      const bad = await errorFrom(() => createEvent('spec', WRITE, { ...base, end: base.start }));
      expect(bad.code).toBe('invalid');
    });

    it('reads a date without a time as that day here, not in UTC', async () => {
      await createEvent('spec', WRITE, {
        calendarId: 'c1',
        title: 'Aunt Jess visiting',
        start: '2026-12-17',
        end: '2026-12-18',
        isAllDay: true,
      });
      const created = (Actions.queueTask as any as jasmine.Spy).mostRecentCall.args[0];
      expect(created.event.ics).toContain('DTSTART;VALUE=DATE:20261217');
      expect(created.event.ics).toContain('DTEND;VALUE=DATE:20261218');
    });

    it('edits a whole event with undo but not one occurrence of a series', async () => {
      await updateEvent('spec', WRITE, 'ev1', {
        title: 'Planning (moved)',
        start: '2026-10-12T18:00:00Z',
        end: '2026-10-12T19:00:00Z',
      });
      const task = (Actions.queueTask as any as jasmine.Spy).mostRecentCall.args[0];
      expect(task.canBeUndone).toBe(true);
      expect(task.event.ics).toContain('SUMMARY:Planning (moved)');
      expect(task.event.recurrenceStart).toBe(Date.parse('2026-10-12T18:00:00Z') / 1000);

      event.ics = invitationICS({ recurring: true });
      spyOn(ICSEventHelpers, 'isRecurringEvent').andReturn(true);
      const err = await errorFrom(() =>
        updateEvent('spec', WRITE, 'ev1-e1792000000', { title: 'x' })
      );
      expect(err.code).toBe('unsupported');
    });

    it('always confirms deletes', async () => {
      event.ics = invitationICS({ attendees: [ME] });
      await deleteEvent('spec', WRITE, 'ev1');
      expect(dialog).toHaveBeenCalled();
      expect((Actions.queueTask as any as jasmine.Spy).callCount).toBe(1);
    });
  });
});
