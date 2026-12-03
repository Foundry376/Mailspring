import moment from 'moment';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  Account,
  AccountStore,
  Actions,
  Calendar,
  DatabaseStore,
  DestroyEventTask,
  Event,
  ICSEventHelpers,
  SyncbackEventTask,
  TaskQueue,
} from 'mailspring-exports';
import { registerTools, clearAuditLog, getAuditLog } from '../lib/mcp-tools';

const family = new Calendar({ id: 'cal-family', accountId: 'acc-1', name: 'Family' } as any);
const holidays = new Calendar({
  id: 'cal-holidays',
  accountId: 'acc-1',
  name: 'Holidays',
  readOnly: true,
} as any);
const work = new Calendar({ id: 'cal-work', accountId: 'acc-2', name: 'Work' } as any);
const calendars = [family, holidays, work];

function eventRow(id: string, calendarId: string, fields: Record<string, any>) {
  const icsuid = `${id}@example.com`;
  const ics = ICSEventHelpers.createICSString({ uid: icsuid, timezone: 'UTC', ...fields } as any);
  return new Event({
    id,
    accountId: calendars.find((c) => c.id === calendarId).accountId,
    calendarId,
    ics,
    icsuid,
    recurrenceId: '',
    recurrenceStart: Math.floor(fields.start.getTime() / 1000),
    recurrenceEnd: fields.recurrenceRule
      ? Math.floor(new Date('2027-12-31').getTime() / 1000)
      : Math.floor(fields.end.getTime() / 1000),
  } as any);
}

// A stand-in for ModelQuery: chainable `where`, awaitable, and honoring the plain-object
// form so `where({ accountId })` really narrows what the tool sees.
function fakeQuery(rows: any[], wheres: any[]) {
  let result = rows;
  const query: any = {
    where: (arg: any) => {
      wheres.push(arg);
      if (arg && arg.constructor === Object) {
        result = result.filter((r) => Object.keys(arg).every((k) => r[k] === arg[k]));
      }
      return query;
    },
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

const unfold = (ics: string) => ics.replace(/\r?\n /g, '');

describe('MCP calendar tools', function () {
  beforeEach(function () {
    AppEnv.config.set('core.mcp.accessLevel', 'read-write');
    AppEnv.config.set('core.mcp.enabledAccounts', {});

    this.events = [];
    this.wheres = [];
    spyOn(DatabaseStore, 'findAll').andCallFake((klass) =>
      fakeQuery(klass === Calendar ? calendars : this.events, this.wheres)
    );
    spyOn(DatabaseStore, 'find').andCallFake((klass, id) =>
      Promise.resolve(
        (klass === Calendar ? calendars : this.events).find((c) => c.id === id) || null
      )
    );
    spyOn(DatabaseStore, 'findBy').andCallFake((klass, where) =>
      Promise.resolve(
        this.events.find((e) => Object.keys(where).every((k) => e[k] === where[k])) || null
      )
    );
    spyOn(AccountStore, 'accountForId').andReturn(
      new Account({ id: 'acc-1', emailAddress: 'me@example.com', name: 'Me' } as any)
    );

    this.queued = [];
    spyOn(Actions, 'queueTask').andCallFake((task) => this.queued.push(task));
    spyOn(TaskQueue, 'waitForPerformLocal').andReturn(
      Promise.resolve({ error: null, event: { id: 'ev-new' } })
    );

    this.server = new McpServer({ name: 'mailspring-spec', version: '0.0.1' });
    registerTools(this.server);
    this.client = new Client({ name: 'mcp-calendar-tools-spec', version: '0.0.1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    waitsForPromise(() =>
      Promise.all([this.server.connect(serverTransport), this.client.connect(clientTransport)])
    );
  });

  afterEach(function () {
    clearAuditLog();
    waitsForPromise(() => this.client.close());
  });

  const call = async (client: Client, name: string, args: Record<string, unknown>) => {
    const result: any = await client.callTool({ name, arguments: args });
    return JSON.parse(result.content[0].text);
  };

  describe('list_calendars', function () {
    it('lists calendars with their account and whether they are read-only', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'list_calendars', {});
        expect(result).toEqual([
          {
            id: 'cal-family',
            name: 'Family',
            description: null,
            accountId: 'acc-1',
            readOnly: false,
          },
          {
            id: 'cal-holidays',
            name: 'Holidays',
            description: null,
            accountId: 'acc-1',
            readOnly: true,
          },
          { id: 'cal-work', name: 'Work', description: null, accountId: 'acc-2', readOnly: false },
        ]);
      });
    });

    it('narrows to one account', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'list_calendars', { accountId: 'acc-2' });
        expect(result.map((c) => c.id)).toEqual(['cal-work']);
      });
    });

    it('leaves out calendars on accounts MCP may not see', function () {
      AppEnv.config.set('core.mcp.enabledAccounts', {
        'acc-1': { enabled: true },
        'acc-2': { enabled: false },
      });
      waitsForPromise(async () => {
        const result = await call(this.client, 'list_calendars', {});
        expect(result.map((c) => c.id)).toEqual(['cal-family', 'cal-holidays']);
        const scoped = await call(this.client, 'list_calendars', { accountId: 'acc-2' });
        expect(scoped.error).toContain('not enabled for MCP access');
      });
    });
  });

  describe('list_events', function () {
    it('expands a recurring event into its occurrences in the range, in order', function () {
      this.events = [
        eventRow('ev-swim', 'cal-family', {
          summary: 'Swimming',
          start: new Date('2026-12-02T15:00:00Z'),
          end: new Date('2026-12-02T16:00:00Z'),
          recurrenceRule: 'FREQ=WEEKLY;COUNT=10',
        }),
        eventRow('ev-dentist', 'cal-family', {
          summary: 'Dentist',
          start: new Date('2026-12-03T09:00:00Z'),
          end: new Date('2026-12-03T09:30:00Z'),
          location: 'Clinic',
        }),
      ];
      waitsForPromise(async () => {
        const result = await call(this.client, 'list_events', {
          calendarId: 'cal-family',
          start: '2026-12-01T00:00:00Z',
          end: '2026-12-15T00:00:00Z',
        });
        expect(result.map((e) => [e.title, e.start])).toEqual([
          ['Swimming', moment('2026-12-02T15:00:00Z').format()],
          ['Dentist', moment('2026-12-03T09:00:00Z').format()],
          ['Swimming', moment('2026-12-09T15:00:00Z').format()],
        ]);
        const [swim, dentist] = result;
        expect(swim.eventId).toBe('ev-swim');
        expect(swim.isRecurring).toBe(true);
        expect(swim.status).toBe('confirmed');
        expect(dentist.location).toBe('Clinic');
        expect(dentist.end).toBe(moment('2026-12-03T09:30:00Z').format());
        expect(this.wheres).toContain({ calendarId: 'cal-family' });
      });
    });

    it('gives all-day events as dates with an exclusive end', function () {
      this.events = [
        eventRow('ev-trip', 'cal-family', {
          summary: 'Trip',
          start: new Date(2026, 11, 20),
          end: new Date(2026, 11, 23),
          isAllDay: true,
        }),
      ];
      waitsForPromise(async () => {
        const [trip] = await call(this.client, 'list_events', {
          calendarId: 'cal-family',
          start: '2026-12-01',
          end: '2027-01-01',
        });
        expect(trip.isAllDay).toBe(true);
        expect(trip.start).toBe('2026-12-20');
        expect(trip.end).toBe('2026-12-23');
      });
    });

    it('treats a calendar on an excluded account as missing', function () {
      AppEnv.config.set('core.mcp.enabledAccounts', {
        'acc-1': { enabled: true },
        'acc-2': { enabled: false },
      });
      waitsForPromise(async () => {
        const result = await call(this.client, 'list_events', {
          calendarId: 'cal-work',
          start: '2026-12-01',
          end: '2026-12-31',
        });
        expect(result.error).toBe("Calendar 'cal-work' not found");
      });
    });

    it('rejects an inverted, unreadable or overlong range', function () {
      waitsForPromise(async () => {
        const args = { calendarId: 'cal-family' };
        const inverted = await call(this.client, 'list_events', {
          ...args,
          start: '2026-12-10',
          end: '2026-12-01',
        });
        expect(inverted.error).toBe('end must be after start');
        const unreadable = await call(this.client, 'list_events', {
          ...args,
          start: 'next tuesday',
          end: '2026-12-01',
        });
        expect(unreadable.error).toContain('ISO 8601');
        const overlong = await call(this.client, 'list_events', {
          ...args,
          start: '2026-01-01',
          end: '2028-01-01',
        });
        expect(overlong.error).toContain('at most 400 days');
      });
    });
  });

  describe('create_event', function () {
    it('queues the calendar task with the event as ICS and returns the new event', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'Parents meeting',
          start: '2026-12-04T18:00:00',
          end: '2026-12-04T19:00:00',
          location: 'School',
          description: 'Room 12',
        });
        expect(this.queued.length).toBe(1);
        const task = this.queued[0];
        expect(task instanceof SyncbackEventTask).toBe(true);
        expect(task.calendarId).toBe('cal-family');
        expect(task.accountId).toBe('acc-1');
        const ics = unfold(task.event.ics);
        expect(ics).toContain('SUMMARY:Parents meeting');
        expect(ics).toContain('LOCATION:School');
        expect(ics).toContain('DESCRIPTION:Room 12');
        expect(ics).not.toContain('ATTENDEE');

        expect(result.eventId).toBe('ev-new');
        expect(result.icsuid).toBe(task.event.icsuid);
        expect(result.title).toBe('Parents meeting');
        expect(result.start).toBe(moment('2026-12-04T18:00:00').format());
        expect(result.end).toBe(moment('2026-12-04T19:00:00').format());
        expect(result.isAllDay).toBe(false);
      });
    });

    it('makes an all-day event from dates, a single date covering that one day', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'Birthday',
          start: '2026-12-17',
          end: '2026-12-17',
        });
        const ics = this.queued[0].event.ics;
        expect(ics).toContain('DTSTART;VALUE=DATE:20261217');
        expect(ics).toContain('DTEND;VALUE=DATE:20261218');
        expect(result.isAllDay).toBe(true);
        expect(result.start).toBe('2026-12-17');
        expect(result.end).toBe('2026-12-18');
      });
    });

    it('marks an all-day event as having no alert, as the calendar does', function () {
      waitsForPromise(async () => {
        await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'Birthday',
          start: '2026-12-17',
          end: '2026-12-17',
        });
        await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'Call',
          start: '2026-12-17T10:00',
          end: '2026-12-17T10:30',
        });
        const [allDay, timed] = this.queued.map((t) => t.event.ics);
        expect(allDay).toContain('ACTION:NONE');
        expect(ICSEventHelpers.getAlarmTriggers(allDay)).toEqual([]);
        expect(ICSEventHelpers.getAlarmTriggers(timed)).toEqual(['-PT10M']);
      });
    });

    it('refuses read-only calendars and calendars MCP may not see', function () {
      AppEnv.config.set('core.mcp.enabledAccounts', {
        'acc-1': { enabled: true },
        'acc-2': { enabled: false },
      });
      waitsForPromise(async () => {
        const args = { title: 'X', start: '2026-12-04T18:00', end: '2026-12-04T19:00' };
        const readOnly = await call(this.client, 'create_event', {
          ...args,
          calendarId: 'cal-holidays',
        });
        expect(readOnly.error).toContain('read-only');
        const hidden = await call(this.client, 'create_event', { ...args, calendarId: 'cal-work' });
        expect(hidden.error).toBe("Calendar 'cal-work' not found");
        expect(this.queued.length).toBe(0);
      });
    });

    it('rejects a timed event that ends before it starts', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'X',
          start: '2026-12-04T18:00',
          end: '2026-12-04T18:00',
        });
        expect(result.error).toBe('end must be after start');
        expect(this.queued.length).toBe(0);
      });
    });

    it('reports a failure the sync engine records while creating it', function () {
      jasmine.unspy(TaskQueue, 'waitForPerformLocal');
      spyOn(TaskQueue, 'waitForPerformLocal').andReturn(
        Promise.resolve({ error: { key: 'no-calendar' }, event: {} })
      );
      waitsForPromise(async () => {
        const result = await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'X',
          start: '2026-12-04T18:00',
          end: '2026-12-04T19:00',
        });
        expect(result.error).toContain('no-calendar');
      });
    });

    it('is a write: refused at Read Only, and recorded in the activity log', function () {
      AppEnv.config.set('core.mcp.accessLevel', 'read-only');
      waitsForPromise(async () => {
        const result = await call(this.client, 'create_event', {
          calendarId: 'cal-family',
          title: 'X',
          start: '2026-12-04T18:00',
          end: '2026-12-04T19:00',
        });
        expect(result.error).toContain("'write' operations require");
        expect(this.queued.length).toBe(0);
        expect(getAuditLog().map((e) => e.toolName)).toContain('create_event');

        const listed = await call(this.client, 'list_calendars', {});
        expect(listed.length).toBe(3);
      });
    });
  });

  describe('update_event', function () {
    beforeEach(function () {
      this.events = [
        eventRow('ev-dentist', 'cal-family', {
          summary: 'Dentist',
          start: new Date('2026-12-03T09:00:00Z'),
          end: new Date('2026-12-03T09:30:00Z'),
          location: 'Clinic',
        }),
        eventRow('ev-swim', 'cal-family', {
          summary: 'Swimming',
          start: new Date('2026-12-02T15:00:00Z'),
          end: new Date('2026-12-02T16:00:00Z'),
          recurrenceRule: 'FREQ=WEEKLY;COUNT=10',
        }),
      ];
    });

    const swimOn9th = `ev-swim-e${Date.UTC(2026, 11, 9, 15) / 1000}`;

    it('changes a one-off event, a new start alone keeping its length', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'update_event', {
          id: 'ev-dentist',
          scope: 'occurrence',
          title: 'Dentist (moved)',
          start: '2026-12-04T11:00:00Z',
          location: '',
        });
        expect(this.queued.length).toBe(1);
        const task = this.queued[0];
        expect(task instanceof SyncbackEventTask).toBe(true);
        const ics = unfold(task.event.ics);
        expect(ics).toContain('SUMMARY:Dentist (moved)');
        expect(ics).not.toContain('LOCATION:Clinic');
        expect(task.event.recurrenceStart).toBe(Date.UTC(2026, 11, 4, 11) / 1000);
        expect(task.event.recurrenceEnd).toBe(Date.UTC(2026, 11, 4, 11, 30) / 1000);

        expect(result.title).toBe('Dentist (moved)');
        expect(result.start).toBe(moment('2026-12-04T11:00:00Z').format());
        expect(result.end).toBe(moment('2026-12-04T11:30:00Z').format());
      });
    });

    it('requires a scope', function () {
      waitsForPromise(async () => {
        const result: any = await this.client.callTool({
          name: 'update_event',
          arguments: { id: swimOn9th, title: 'X' },
        });
        expect(result.isError).toBe(true);
        expect(this.queued.length).toBe(0);
      });
    });

    it('changes one occurrence of a series as an exception on its master', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'update_event', {
          id: swimOn9th,
          scope: 'occurrence',
          title: 'Swimming (pool B)',
        });
        const ics = unfold(this.queued[0].event.ics);
        expect(ics).toContain('RRULE:FREQ=WEEKLY;COUNT=10');
        expect(ics).toContain('RECURRENCE-ID');
        expect(ics).toContain('SUMMARY:Swimming (pool B)');
        expect(ics).toMatch(/SUMMARY:Swimming\r?\n/);
        expect(result.title).toBe('Swimming (pool B)');
        expect(result.isException).toBe(true);
      });
    });

    it('moves a whole series by as much as the occurrence moves', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'update_event', {
          id: swimOn9th,
          scope: 'series',
          start: '2026-12-09T17:00:00Z',
        });
        const event = this.queued[0].event;
        expect(unfold(event.ics)).not.toContain('RECURRENCE-ID');
        expect(event.recurrenceStart).toBe(Date.UTC(2026, 11, 2, 17) / 1000);
        expect(event.recurrenceEnd).toBe(Date.UTC(2026, 11, 2, 18) / 1000);
        expect(result.start).toBe(moment('2026-12-09T17:00:00Z').format());
      });
    });

    it('measures a series change from where a moved occurrence sits, not from its slot', function () {
      const movedTo17 = `ev-swim-e${Date.UTC(2026, 11, 9, 17) / 1000}`;
      waitsForPromise(async () => {
        await call(this.client, 'update_event', {
          id: swimOn9th,
          scope: 'occurrence',
          start: '2026-12-09T17:00:00Z',
        });
        const result = await call(this.client, 'update_event', {
          id: movedTo17,
          scope: 'series',
          end: '2026-12-09T19:00:00Z',
        });
        const event = this.queued[1].event;
        expect(event.recurrenceStart).toBe(Date.UTC(2026, 11, 2, 15) / 1000);
        expect(event.recurrenceEnd).toBe(Date.UTC(2026, 11, 2, 17) / 1000);
        expect(result.id).toBe(movedTo17);
      });
    });

    it("won't set a series' times from an occurrence moved as a row of its own", function () {
      const exception = eventRow('ev-swim-moved', 'cal-family', {
        summary: 'Swimming',
        start: new Date('2026-12-09T17:00:00Z'),
        end: new Date('2026-12-09T18:00:00Z'),
      });
      exception.icsuid = 'ev-swim@example.com';
      exception.recurrenceId = String(Date.UTC(2026, 11, 9, 15) / 1000);
      this.events.push(exception);
      waitsForPromise(async () => {
        const times = await call(this.client, 'update_event', {
          id: 'ev-swim-moved-e0',
          scope: 'series',
          end: '2026-12-09T19:00:00Z',
        });
        expect(times.error).toContain('moved on its own');
        expect(this.queued.length).toBe(0);

        const own = await call(this.client, 'update_event', {
          id: 'ev-swim-moved-e0',
          scope: 'occurrence',
          end: '2026-12-09T19:00:00Z',
        });
        expect(this.queued[0].event.id).toBe('ev-swim-moved');
        expect(own.end).toBe(moment('2026-12-09T19:00:00Z').format());
      });
    });

    it('refuses a series whose master has guests, from an occurrence that has none', function () {
      const series = this.events.find((e) => e.id === 'ev-swim');
      series.ics = ICSEventHelpers.createICSString({
        uid: series.icsuid,
        timezone: 'UTC',
        summary: 'Swimming',
        start: new Date('2026-12-02T15:00:00Z'),
        end: new Date('2026-12-02T16:00:00Z'),
        recurrenceRule: 'FREQ=WEEKLY;COUNT=10',
        organizer: { email: 'me@example.com' },
        attendees: [{ email: 'coach@example.com' }],
      } as any);
      const exception = eventRow('ev-swim-moved', 'cal-family', {
        summary: 'Swimming',
        start: new Date('2026-12-09T17:00:00Z'),
        end: new Date('2026-12-09T18:00:00Z'),
      });
      exception.icsuid = series.icsuid;
      exception.recurrenceId = String(Date.UTC(2026, 11, 9, 15) / 1000);
      this.events.push(exception);
      waitsForPromise(async () => {
        for (const scope of ['occurrence', 'series']) {
          const result = await call(this.client, 'update_event', {
            id: 'ev-swim-moved-e0',
            scope,
            title: 'X',
          });
          expect(result.error).toContain('has guests');
        }
        expect(this.queued.length).toBe(0);
      });
    });

    it('refuses events with guests, on read-only calendars, or out of sight', function () {
      AppEnv.config.set('core.mcp.enabledAccounts', {
        'acc-1': { enabled: true },
        'acc-2': { enabled: false },
      });
      const meeting = { start: new Date('2026-12-05T10:00Z'), end: new Date('2026-12-05T11:00Z') };
      this.events.push(
        eventRow('ev-meeting', 'cal-family', {
          ...meeting,
          summary: 'Meeting',
          organizer: { email: 'me@example.com' },
          attendees: [{ email: 'me@example.com' }, { email: 'teacher@example.com' }],
        }),
        eventRow('ev-holiday', 'cal-holidays', { ...meeting, summary: 'Holiday' }),
        eventRow('ev-work', 'cal-work', { ...meeting, summary: 'Standup' })
      );
      waitsForPromise(async () => {
        const guests = await call(this.client, 'update_event', {
          id: 'ev-meeting',
          scope: 'occurrence',
          title: 'X',
        });
        expect(guests.error).toContain('has guests');
        const readOnly = await call(this.client, 'update_event', {
          id: 'ev-holiday',
          scope: 'occurrence',
          title: 'X',
        });
        expect(readOnly.error).toContain('read-only');
        const hidden = await call(this.client, 'update_event', {
          id: 'ev-work',
          scope: 'occurrence',
          title: 'X',
        });
        expect(hidden.error).toBe("Event 'ev-work' not found");
        const nothing = await call(this.client, 'update_event', {
          id: 'ev-dentist',
          scope: 'occurrence',
        });
        expect(nothing.error).toBe('Nothing to change');
        expect(this.queued.length).toBe(0);
      });
    });
  });

  describe('delete_event', function () {
    beforeEach(function () {
      AppEnv.config.set('core.mcp.accessLevel', 'read-write-send');
      this.events = [
        eventRow('ev-dentist', 'cal-family', {
          summary: 'Dentist',
          start: new Date('2026-12-03T09:00:00Z'),
          end: new Date('2026-12-03T09:30:00Z'),
        }),
        eventRow('ev-swim', 'cal-family', {
          summary: 'Swimming',
          start: new Date('2026-12-02T15:00:00Z'),
          end: new Date('2026-12-02T16:00:00Z'),
          recurrenceRule: 'FREQ=WEEKLY;COUNT=10',
        }),
      ];
    });

    const swimOn9th = `ev-swim-e${Date.UTC(2026, 11, 9, 15) / 1000}`;

    it('destroys a one-off event', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'delete_event', {
          id: 'ev-dentist',
          scope: 'series',
        });
        expect(this.queued.length).toBe(1);
        expect(this.queued[0] instanceof DestroyEventTask).toBe(true);
        expect(this.queued[0].events.map((e) => e.id)).toEqual(['ev-dentist']);
        expect(result).toEqual({ deleted: 'event', id: 'ev-dentist', eventId: 'ev-dentist' });
      });
    });

    it('cancels one occurrence of a series on its master, undoably', function () {
      waitsForPromise(async () => {
        const result = await call(this.client, 'delete_event', {
          id: swimOn9th,
          scope: 'occurrence',
        });
        const task = this.queued[0];
        expect(task instanceof SyncbackEventTask).toBe(true);
        expect(task.canBeUndone).toBe(true);
        expect(unfold(task.event.ics)).toContain('EXDATE');
        expect(result.deleted).toBe('occurrence');
      });
    });

    it('destroys a whole series, and requires a scope', function () {
      waitsForPromise(async () => {
        const unscoped: any = await this.client.callTool({
          name: 'delete_event',
          arguments: { id: swimOn9th },
        });
        expect(unscoped.isError).toBe(true);
        expect(this.queued.length).toBe(0);

        const result = await call(this.client, 'delete_event', { id: swimOn9th, scope: 'series' });
        expect(this.queued[0] instanceof DestroyEventTask).toBe(true);
        expect(this.queued[0].events.map((e) => e.id)).toEqual(['ev-swim']);
        expect(result.deleted).toBe('series');
      });
    });

    it('refuses events with guests', function () {
      this.events.push(
        eventRow('ev-meeting', 'cal-family', {
          summary: 'Meeting',
          start: new Date('2026-12-05T10:00Z'),
          end: new Date('2026-12-05T11:00Z'),
          organizer: { email: 'teacher@example.com' },
          attendees: [{ email: 'me@example.com' }],
        })
      );
      waitsForPromise(async () => {
        const result = await call(this.client, 'delete_event', {
          id: 'ev-meeting',
          scope: 'occurrence',
        });
        expect(result.error).toContain('has guests');
        expect(this.queued.length).toBe(0);
      });
    });

    it("needs Full Access, since it can't be undone, and is recorded in the activity log", function () {
      AppEnv.config.set('core.mcp.accessLevel', 'read-write');
      waitsForPromise(async () => {
        const result = await call(this.client, 'delete_event', {
          id: 'ev-dentist',
          scope: 'occurrence',
        });
        expect(result.error).toContain("'send' operations require");
        expect(this.queued.length).toBe(0);
        expect(getAuditLog().map((e) => e.toolName)).toContain('delete_event');
      });
    });
  });
});
