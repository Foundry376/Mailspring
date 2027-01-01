import Rx from 'rx-lite';
import { Calendar, CalendarUtils, Contact, Event } from 'mailspring-exports';
import { isAccountAllowed } from '../../../../src/services/mail-access/grant';
import {
  eventsInRangeQuery,
  occurrencesForEvents,
  readOnlyCalendarIds,
  occurrenceStartUnix,
  occurrenceEndUnix,
  EventOccurrence,
} from '../../../main-calendar/lib/core/calendar-data-source';
import type { ViewGrant } from './grant';
import { ViewError } from './errors';
import { calendarsQuery, dateFromInput } from './calendar';

const DISABLED_CALENDARS = 'mailspring.disabledCalendars';
const MAX_RANGE_DAYS = 400;
const MAX_EVENTS = 2000;

export interface EventRange {
  startUnix: number;
  endUnix: number;
  search?: string;
  /** Only these calendars. Without it, every calendar that isn't unchecked in the calendar. */
  calendarIds?: string[];
  /** Only occurrences with this attendee (or organizer) email. */
  attendee?: string;
  /** Occurrences the user declined are left out unless this is set. */
  includeDeclined?: boolean;
}

export function parseRange({
  start,
  end,
  search,
  calendarIds,
  attendee,
  includeDeclined,
}: any): EventRange {
  const startUnix = Math.floor(dateFromInput(start).getTime() / 1000);
  const endUnix = Math.floor(dateFromInput(end).getTime() / 1000);
  if (!startUnix || !endUnix || endUnix <= startUnix) {
    throw new ViewError('invalid', 'start and end must be dates, with end after start');
  }
  if (endUnix - startUnix > MAX_RANGE_DAYS * 86400) {
    throw new ViewError('limit', `a range can span at most ${MAX_RANGE_DAYS} days`);
  }
  if (
    calendarIds !== undefined &&
    !(Array.isArray(calendarIds) && calendarIds.every((c) => typeof c === 'string'))
  ) {
    throw new ViewError('invalid', 'calendarIds must be an array of calendar ids');
  }
  return {
    startUnix,
    endUnix,
    search: typeof search === 'string' ? search : undefined,
    calendarIds: calendarIds && calendarIds.length ? calendarIds : undefined,
    attendee: typeof attendee === 'string' && attendee ? attendee.toLowerCase() : undefined,
    includeDeclined: includeDeclined === true,
  };
}

export function eventQuery({ startUnix, endUnix, calendarIds }: EventRange) {
  const disabledCalendars = calendarIds ? [] : AppEnv.config.get(DISABLED_CALENDARS);
  return eventsInRangeQuery(startUnix, endUnix, disabledCalendars);
}

const ATTENDEE_STATUS = {
  ACCEPTED: 'accepted',
  DECLINED: 'declined',
  TENTATIVE: 'tentative',
  'NEEDS-ACTION': 'needs-action',
};

const isMe = (email: string) => new Contact({ email }).isMe();

function serializeOccurrence(o: EventOccurrence) {
  const attendees = (o.attendees || []).map((a) => ({
    name: a.name || '',
    email: a.email,
    isMe: isMe(a.email),
    status: ATTENDEE_STATUS[(a.partstat || '').toUpperCase()] || null,
  }));
  const me = attendees.find((a) => a.isMe);
  const organizerEmail = o.organizer ? o.organizer.email : null;
  const organizerAttendee = organizerEmail
    ? attendees.find((a) => a.email.toLowerCase() === organizerEmail.toLowerCase())
    : null;
  return {
    id: o.id,
    eventId: CalendarUtils.parseOccurrenceId(o.id).eventId,
    calendarId: o.calendarId,
    accountId: o.accountId,
    title: o.title,
    start: new Date(occurrenceStartUnix(o) * 1000).toISOString(),
    end: new Date(occurrenceEndUnix(o) * 1000).toISOString(),
    isAllDay: o.isAllDay === true,
    location: o.location || null,
    description: o.description || null,
    status: o.isCancelled
      ? 'CANCELLED'
      : o.isPending || o.isAwaitingMyResponse
        ? 'TENTATIVE'
        : 'CONFIRMED',
    organizer: organizerEmail
      ? {
          name: organizerAttendee ? organizerAttendee.name : '',
          email: organizerEmail,
          isMe: isMe(organizerEmail),
        }
      : null,
    attendees,
    // The user's own response; null when they aren't an attendee (e.g. their own event).
    myStatus: me ? me.status : null,
    conferenceUrl: CalendarUtils.extractMeetingUrl(o.location, o.description),
    isRecurring: o.isRecurring,
    isException: o.isException,
  };
}

type SerializedOccurrence = ReturnType<typeof serializeOccurrence>;

function matchesRange(e: SerializedOccurrence, range: EventRange) {
  if (range.calendarIds && !range.calendarIds.includes(e.calendarId)) return false;
  if (!range.includeDeclined && e.myStatus === 'declined') return false;
  if (range.attendee) {
    const emails = e.attendees.map((a) => a.email.toLowerCase());
    if (e.organizer) emails.push(e.organizer.email.toLowerCase());
    if (!emails.includes(range.attendee)) return false;
  }
  return true;
}

export function serializeEvents(
  grant: ViewGrant,
  events: Event[],
  calendars: Calendar[],
  range: EventRange
) {
  const needle = range.search && range.search.toLowerCase();
  // Filtered before read-only copies are collapsed, so a copy the range leaves out (one we
  // declined, or on another calendar) doesn't hide the copy it does include.
  const serialized = new Map<EventOccurrence, SerializedOccurrence>();
  const include = (o: EventOccurrence) => {
    const text = [o.title, o.location, o.description];
    if (needle && !text.some((s) => (s || '').toLowerCase().includes(needle))) return false;
    serialized.set(o, serializeOccurrence(o));
    return matchesRange(serialized.get(o), range);
  };
  return occurrencesForEvents(
    events.filter((e) => isAccountAllowed(grant.scope, e.accountId)),
    { ...range, readOnlyCalendarIds: readOnlyCalendarIds(calendars), include }
  )
    .map((o) => serialized.get(o))
    .slice(0, MAX_EVENTS)
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** The range's events, sent again when they change or a calendar is checked or unchecked. */
export function observeEvents(grant: ViewGrant, range: EventRange) {
  return Rx.Observable.fromConfig(DISABLED_CALENDARS).flatMapLatest(() =>
    Rx.Observable.combineLatest(
      Rx.Observable.fromQuery(eventQuery(range)),
      Rx.Observable.fromQuery(calendarsQuery()),
      (events: Event[], calendars: Calendar[]) => serializeEvents(grant, events, calendars, range)
    )
  );
}

export interface BusyInterval {
  start: string;
  end: string;
}

/**
 * Busy time in the range: timed occurrences that aren't cancelled or declined, clipped to the
 * range and merged where they touch or overlap. All-day events are left out, the way calendar
 * apps treat them as free unless marked busy.
 */
export function freeBusy(events: SerializedOccurrence[], range: EventRange) {
  const intervals = events
    .filter((e) => !e.isAllDay && e.status !== 'CANCELLED' && e.myStatus !== 'declined')
    .map((e) => [
      Math.max(Date.parse(e.start) / 1000, range.startUnix),
      Math.min(Date.parse(e.end) / 1000, range.endUnix),
    ])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const merged: number[][] = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const busy: BusyInterval[] = merged.map(([s, e]) => ({
    start: new Date(s * 1000).toISOString(),
    end: new Date(e * 1000).toISOString(),
  }));
  const busySeconds = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return { busy, busyMinutes: Math.round(busySeconds / 60) };
}

/**
 * The events `ai.extract` reads for a range: one per stored event, taken from its first
 * occurrence in the range, so a weekly series is read once and its answer applies to every
 * occurrence (results are keyed by `eventId`).
 */
export async function eventsForExtraction(grant: ViewGrant, range: EventRange) {
  const seen = new Set<string>();
  const out = [];
  const events = serializeEvents(grant, await eventQuery(range), await calendarsQuery(), range);
  for (const e of events) {
    if (seen.has(e.eventId) || e.status === 'CANCELLED') continue;
    seen.add(e.eventId);
    out.push({
      eventId: e.eventId,
      title: e.title || '',
      start: new Date(e.start),
      isAllDay: e.isAllDay,
      location: e.location,
      organizer: e.organizer ? e.organizer.name || e.organizer.email : null,
      attendees: e.attendees.filter((a) => !a.isMe).map((a) => a.name || a.email),
      description: e.description,
    });
  }
  return out;
}
