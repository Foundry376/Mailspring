import moment from 'moment';
import Rx from 'rx-lite';
import {
  Event,
  Matcher,
  DatabaseStore,
  CalendarUtils,
  CalendarDateUtils,
  CalendarDate,
  ICSEventHelpers,
  AndCompositeMatcher,
  OrCompositeMatcher,
  AccountStore,
  Calendar,
  Utils,
  ICSParticipant,
} from 'mailspring-exports';

/** Participation status values from iCalendar spec */
export type ParticipationStatus = 'NEEDS-ACTION' | 'ACCEPTED' | 'DECLINED' | 'TENTATIVE' | string;

/**
 * Represents an attendee of a calendar event with basic contact info.
 * Compatible with Contact model for use with EventAttendeesInput.
 */
export interface EventAttendee {
  email: string;
  name?: string | null;
  partstat?: ParticipationStatus;
  role?: ICSParticipant['role'];
}

type ICAL = typeof import('ical.js').default;
type ICALEvent = InstanceType<ICAL['Event']>;
type ICALTime = InstanceType<ICAL['Time']>;
type ICALComponent = InstanceType<ICAL['Component']>;

/** An ICAL.Time's date, taken from its parts so no timezone is applied on the way. */
function dateFromICALTime(time: ICALTime): CalendarDate {
  return CalendarDateUtils.calendarDateFromParts(time.year, time.month, time.day);
}

/** Whether an occurrence covers the given day. */
export function eventCoversDate(event: EventOccurrence, date: CalendarDate): boolean {
  return event.startDate <= date && date <= event.endDate;
}

/**
 * Whether an occurrence is in the selection, compared by id. Selection holds occurrences captured
 * at click time; a data refresh gives every occurrence a fresh object identity, so an identity
 * (`includes`) check silently drops the highlight on the next render.
 */
export function isEventSelected(
  selectedEvents: EventOccurrence[],
  event: EventOccurrence
): boolean {
  return selectedEvents.some((e) => e.id === event.id);
}

/**
 * Narrowing guard. The app tsconfig omits `strictNullChecks`, so `if (e.isAllDay)` does NOT
 * narrow the union — only `=== true`/`=== false` and a guard like this do. Use it to reach
 * `start`/`end`, which exist on timed occurrences only.
 */
export function isTimed(e: EventOccurrence): e is TimedOccurrence {
  return e.isAllDay === false;
}

/**
 * Whether the week and day views draw it in the all-day row: an all-day event, or a timed one of
 * a day or more, counted to the same clock time a day later so a DST change doesn't tip it.
 */
export function inAllDayRow(e: EventOccurrence): boolean {
  return !isTimed(e) || e.end >= moment.unix(e.start).add(1, 'day').unix();
}

/**
 * An occurrence's start as an instant — its real start if timed, its first day's start if
 * all-day. For sort keys, the focus scroll target, and day-snap drag references; never stored.
 */
export function occurrenceStartUnix(e: EventOccurrence): number {
  return isTimed(e) ? e.start : CalendarDateUtils.dayStartUnix(e.startDate);
}

/**
 * An occurrence's end as an exclusive instant — its real end if timed, the midnight after its
 * last covered day if all-day. For drag hit-testing and time formatting; never stored, and not
 * for layout positioning (that stays in date space).
 */
export function occurrenceEndUnix(e: EventOccurrence): number {
  return isTimed(e) ? e.end : CalendarDateUtils.nextDayStartUnix(e.endDate);
}

/** Where its series' rule puts an occurrence, which moving that occurrence alone doesn't change. */
export function occurrenceSlot(e: EventOccurrence): number {
  return e.recurrenceIdStart ?? occurrenceStartUnix(e);
}

export function occurrenceTimes(e: EventOccurrence) {
  return { start: occurrenceStartUnix(e), end: occurrenceEndUnix(e), isAllDay: !isTimed(e) };
}

/** The occurrence at other times; an all-day one carries only the dates it covers. */
export function occurrenceAt(
  occurrence: EventOccurrence,
  { start, end, isAllDay }: ReturnType<typeof occurrenceTimes>
): EventOccurrence {
  const moved = { ...occurrence, ...coveredDates(start, end, isAllDay) };
  return isAllDay ? { ...moved, isAllDay: true } : { ...moved, isAllDay: false, start, end };
}

/**
 * The dates an event covers, inclusive, from its start and exclusive end instants.
 *
 * All-day ends land on a day boundary, so the last covered date is one date back; timed ends
 * are instants, so step inside the end before reading it — a 22:00-00:00 event covers one day,
 * not two. For events with parsed ICS, read the DATE parts instead; this is for callers that
 * only hold instants.
 */
export function coveredDates(
  startUnix: number,
  endUnix: number,
  isAllDay: boolean
): { startDate: CalendarDate; endDate: CalendarDate } {
  const startDate = CalendarDateUtils.calendarDateFromUnix(startUnix);
  const endDate = isAllDay
    ? CalendarDateUtils.addCalendarDays(CalendarDateUtils.calendarDateFromUnix(endUnix), -1)
    : CalendarDateUtils.calendarDateFromUnix(Math.max(endUnix - 1, startUnix));
  return { startDate, endDate: endDate > startDate ? endDate : startDate };
}

/**
 * The last day an all-day span covers, given an exclusive end date.
 *
 * Subtracted in date space rather than by a second. For ends parsed from ICS the two agree,
 * since ical.js hands back an exact midnight — but the expansion-failure path reads the
 * denormalized columns, which the sync engine writes an hour late for any date inside DST.
 * There `dateOf(end - 1s)` lands a day late and this doesn't. Floored at the start so a
 * malformed span can't end before it begins.
 */
function lastCoveredDate(exclusiveEnd: CalendarDate, startDate: CalendarDate): CalendarDate {
  return Math.max(CalendarDateUtils.addCalendarDays(exclusiveEnd, -1), startDate) as CalendarDate;
}

/** Fields common to all occurrences, all-day or timed. */
interface OccurrenceBase {
  /**
   * The days covered, inclusive both ends — a one-day event has `startDate === endDate`.
   *
   * The authoritative span for all-day events, and what month rows (layoutWeekBars) and agenda
   * days (eventCoversDate) place events by.
   */
  startDate: CalendarDate;
  endDate: CalendarDate;
  id: string;
  accountId: string;
  calendarId: string;
  title: string;
  location: string;
  description: string;
  isCancelled: boolean;
  /** Tentative, drawn striped: STATUS=TENTATIVE, or our own answer is Maybe. */
  isPending: boolean;
  /** An invitation we haven't answered, drawn with a dashed outline. */
  isAwaitingMyResponse?: boolean;
  /** An invitation we declined, drawn like a cancelled event. Exchange removes these itself. */
  isDeclined?: boolean;
  /** We organize it and a required guest declined: drawn like a Maybe. */
  hasRequiredDecline?: boolean;
  /**
   * True when this account organizes the event, or nobody does, or its ORGANIZER is the address
   * of the calendar it sits on and the server says that calendar is ours (Google writes a
   * secondary calendar's own id as ORGANIZER). Governs who may reschedule it.
   */
  isMine: boolean;
  /** TRANSP:TRANSPARENT on this occurrence's own VEVENT: it does not block time. */
  isFree?: boolean;
  isException: boolean;
  /**
   * For exception occurrences only: the Unix timestamp (seconds) of the **original**
   * unmodified occurrence start, taken from the RECURRENCE-ID property. This differs
   * from `start` when the exception has been moved to a different time.
   * Editing the exception upserts its inline VEVENT by this, not by `start`.
   */
  recurrenceIdStart?: number;
  /** True if this event is part of a recurring series (has RRULE/RDATE) */
  isRecurring: boolean;
  organizer: { email: string; name?: string } | null;
  attendees: EventAttendee[];

  /** True if this is a synthetic drag preview event (not a real event) */
  isDragPreview?: boolean;
  /** If this is a preview, the ID of the original event being dragged */
  originalEventId?: string;
}

/** An all-day occurrence: covered dates only, no instants. `isAllDay` discriminates the union. */
export interface AllDayOccurrence extends OccurrenceBase {
  isAllDay: true;
}

/** A timed occurrence: keeps its start/end instants. */
export interface TimedOccurrence extends OccurrenceBase {
  isAllDay: false;
  start: number; // unix
  end: number; // unix
}

export type EventOccurrence = AllDayOccurrence | TimedOccurrence;

/** Cancelled, or declined by us: either way it's off our calendar, so both draw alike. */
export function isOffCalendar(e: EventOccurrence): boolean {
  return e.isCancelled || !!e.isDeclined;
}

/** The class each view draws an event's answers with; off calendar beats unanswered beats Maybe. */
export function eventAppearance(
  e: EventOccurrence
): 'cancelled' | 'awaiting-response' | 'pending' | null {
  if (isOffCalendar(e)) return 'cancelled';
  if (e.isAwaitingMyResponse) return 'awaiting-response';
  if (e.isPending || e.hasRequiredDecline) return 'pending';
  return null;
}

// Minimal type for focusing/highlighting an event on the calendar
/**
 * What the calendar keeps to hold an event focused: its id and a scroll-to instant. `start`
 * is that instant — a timed event's real start, an all-day event's day start — so an all-day
 * occurrence (which has no start of its own) still scrolls the view somewhere sensible.
 */
export type FocusedEventInfo = { id: string; start: number };

/**
 * The address in a calendar's collection path, which on Google is the calendar's own id
 * (`/caldav/v2/c_1a2b%40group.calendar.google.com/events/`); '' when the path carries none.
 */
export function calendarAddress(calendar: Calendar): string {
  const segments = (calendar.path || '').split('/').map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch (e) {
      return segment;
    }
  });
  return segments.filter((segment) => segment.includes('@')).pop() || '';
}

/**
 * Calendar id to its own address, for the calendars the server (DAV:owner) says are this
 * account's; a nameless default is not. A meeting such a calendar organizes is ours.
 */
export function ownCalendarAddresses(calendars: Calendar[]): Map<string, string> {
  return new Map(
    calendars.filter((c) => c.ownership === 'mine').map((c) => [c.id, calendarAddress(c)])
  );
}

export function readOnlyCalendarIds(calendars: Calendar[]): Set<string> {
  return new Set(calendars.filter((c) => c.readOnly).map((c) => c.id));
}

type CalendarExpansionInputs = Pick<
  Parameters<typeof occurrencesForEvents>[1],
  'ownCalendarAddresses' | 'readOnlyCalendarIds'
>;

/**
 * What expansion reads from the Calendar rows, emitted only when it changes. A calendar sync
 * re-persists every row to record its sync state, and re-expanding every series for each of those
 * deltas stalls the window for a quarter second apiece just after the calendar opens.
 *
 * Google rewrites ORGANIZER on a secondary calendar to the calendar's own id, so a meeting
 * organized by the calendar it sits on is ours when the calendar is.
 */
export function calendarExpansionInputs(): Rx.Observable<CalendarExpansionInputs> {
  return Rx.Observable.fromQuery(DatabaseStore.findAll<Calendar>(Calendar))
    .map((cals: Calendar[]) => ({
      ownCalendarAddresses: ownCalendarAddresses(cals),
      readOnlyCalendarIds: readOnlyCalendarIds(cals),
    }))
    .distinctUntilChanged((inputs) =>
      JSON.stringify([
        [...inputs.ownCalendarAddresses].sort(),
        [...inputs.readOnlyCalendarIds].sort(),
      ])
    );
}

/** Strip mailto: prefix from email addresses (common in iCalendar data) */
function normalizeEmail(email: string): string {
  return email.replace(/^mailto:/i, '');
}

/** Every stored event (masters and exceptions) in the range, on calendars that aren't hidden. */
export function eventsInRangeQuery(
  startUnix: number,
  endUnix: number,
  disabledCalendars?: string[]
) {
  let matcher: AndCompositeMatcher | OrCompositeMatcher = CalendarUtils.eventsInRangeMatcher(
    startUnix,
    endUnix
  );
  if (disabledCalendars && disabledCalendars.length) {
    matcher = new Matcher.And([matcher, Event.attributes.calendarId.notIn(disabledCalendars)]);
  }
  return DatabaseStore.findAll<Event>(Event).where(matcher);
}

export class CalendarDataSource {
  observable: Rx.Observable<{ events: EventOccurrence[] }>;

  buildObservable({ startUnix, endUnix, disabledCalendars }) {
    this.observable = Rx.Observable.combineLatest(
      Rx.Observable.fromQuery(eventsInRangeQuery(startUnix, endUnix, disabledCalendars)),
      calendarExpansionInputs(),
      (results: Event[], inputs: CalendarExpansionInputs) => ({
        events: occurrencesForEvents(results, { startUnix, endUnix, ...inputs }),
      })
    );
    return this.observable;
  }

  subscribe(callback) {
    return this.observable.subscribe(callback);
  }
}

/**
 * One events query for the dates a view draws, reaching `marginDays` further each side. It
 * requeries only once the drawn dates leave what it covers, or the hidden calendars change.
 */
export class EventRangeSubscription {
  private covered?: { first: CalendarDate; end: CalendarDate; disabledCalendars: string[] };
  private subscription?: Rx.IDisposable;

  constructor(
    private dataSource: Pick<CalendarDataSource, 'buildObservable'>,
    private marginDays: number,
    private onEvents: (events: EventOccurrence[]) => void
  ) {}

  cover(drawn: { first: CalendarDate; end: CalendarDate }, disabledCalendars: string[]) {
    const covered = this.covered;
    if (
      covered &&
      covered.disabledCalendars === disabledCalendars &&
      covered.first <= drawn.first &&
      drawn.end <= covered.end
    ) {
      return;
    }
    const first = CalendarDateUtils.addCalendarDays(drawn.first, -this.marginDays);
    const end = CalendarDateUtils.addCalendarDays(drawn.end, this.marginDays);
    this.covered = { first, end, disabledCalendars };

    this.subscription?.dispose();
    this.subscription = this.dataSource
      .buildObservable({
        disabledCalendars,
        startUnix: CalendarDateUtils.dayStartUnix(first),
        endUnix: CalendarDateUtils.dayStartUnix(end) - 1,
      })
      .subscribe(({ events }) => this.onEvents(events));
  }

  dispose() {
    this.subscription?.dispose();
  }
}

/**
 * `startTime`/`endTime` are separate from `item` because an expanded occurrence's times differ
 * from the component its properties come from.
 */
function occurrenceFromICS(args: {
  id: string;
  event: Event;
  item: ICALEvent;
  startTime: ICALTime;
  endTime: ICALTime;
  isRecurring: boolean;
  /** Defaults to whether the component carries a RECURRENCE-ID */
  isException?: boolean;
  ownCalendarAddresses: Map<string, string>;
}): EventOccurrence {
  const { id, event, item, startTime, endTime, ownCalendarAddresses } = args;
  const startUnix = startTime.toJSDate().getTime() / 1000;
  const endUnix = endTime.toJSDate().getTime() / 1000;

  const statusValue = item.component?.getFirstPropertyValue('status');
  const status = (typeof statusValue === 'string' ? statusValue : '').toUpperCase();

  const attendees: EventAttendee[] = item.attendees.map((a) => ({
    email: normalizeEmail(String(a.getFirstValue() || '')),
    name: a.getFirstParameter('cn') || '',
    partstat: (a.getFirstParameter('partstat') || 'NEEDS-ACTION') as ParticipationStatus,
    // RFC 5545 3.2.16: a missing ROLE means a required participant
    role: String(
      a.getFirstParameter('role') || 'REQ-PARTICIPANT'
    ).toUpperCase() as ICSParticipant['role'],
  }));

  // "Me" is the account this event belongs to, not any connected account: an invitation from
  // another of our accounts is still somebody else's meeting here.
  const isThisAccount = (email: string) => {
    const account = AccountStore.accountForEmail(email);
    return !!account && account.id === event.accountId;
  };

  const myAttendee = attendees.find((a) => a.email && isThisAccount(a.email));
  const myPartstat = myAttendee?.partstat?.toUpperCase();
  const isAwaitingMyResponse =
    !!myAttendee && !['ACCEPTED', 'DECLINED', 'TENTATIVE'].includes(myPartstat);

  const organizerEmail = item.organizer
    ? normalizeEmail(CalendarUtils.emailFromParticipantURI(String(item.organizer)) || '')
    : '';
  const calendarOwnAddress = ownCalendarAddresses.get(event.calendarId);
  const isOurAddress = (email: string) =>
    isThisAccount(email) ||
    (!!calendarOwnAddress && Utils.emailIsEquivalent(email, calendarOwnAddress));
  const iAmOrganizer = !!organizerEmail && isOurAddress(organizerEmail);
  const isMine = !organizerEmail || iAmOrganizer;

  const hasRequiredDecline =
    isMine &&
    attendees.some((a, i) => {
      const cutype = String(item.attendees[i].getFirstParameter('cutype') || '').toUpperCase();
      return (
        a.partstat.toUpperCase() === 'DECLINED' &&
        (a.role === 'REQ-PARTICIPANT' || a.role === 'CHAIR') &&
        cutype !== 'ROOM' &&
        cutype !== 'RESOURCE' &&
        !isOurAddress(a.email)
      );
    });

  const isAllDay = !!startTime.isDate;
  const startDate = isAllDay
    ? dateFromICALTime(startTime)
    : CalendarDateUtils.calendarDateFromUnix(startUnix);
  const endDate = isAllDay
    ? lastCoveredDate(dateFromICALTime(endTime), startDate)
    : // the end instant is exclusive, so step inside it before reading the date
      CalendarDateUtils.calendarDateFromUnix(Math.max(endUnix - 1, startUnix));

  const rid = item.component?.getFirstPropertyValue('recurrence-id');

  const base: OccurrenceBase = {
    id,
    accountId: event.accountId,
    calendarId: event.calendarId,
    title: item.summary || '',
    location: item.location || '',
    description: item.description || '',
    startDate,
    endDate,
    isCancelled: status === 'CANCELLED',
    isPending: status === 'TENTATIVE' || myPartstat === 'TENTATIVE',
    isAwaitingMyResponse,
    isDeclined: myPartstat === 'DECLINED',
    hasRequiredDecline,
    isMine,
    isFree: item.component?.getFirstPropertyValue('transp') === 'TRANSPARENT',
    isException: args.isException ?? !!rid,
    recurrenceIdStart: rid ? (rid as any).toJSDate().getTime() / 1000 : undefined,
    isRecurring: args.isRecurring,
    organizer: organizerEmail
      ? {
          email: organizerEmail,
          name: item.component?.getFirstProperty('organizer')?.getFirstParameter('cn') || '',
        }
      : null,
    attendees,
  };

  return isAllDay
    ? { ...base, isAllDay: true }
    : { ...base, isAllDay: false, start: startUnix, end: endUnix };
}

interface ExceptionSource {
  exception: Event;
  /** Null when a later master copy no longer holds the occurrence. */
  event: ICALEvent | null;
  /** The row's copy is later than its master's, so it redraws the master's version of the slot. */
  replacesMasters: boolean;
}

/**
 * The VEVENT an exception row is drawn from, out of the later of its own copy and its series'
 * master row's copy. A sync gives every row of a UID the whole resource (Mailspring-Sync
 * DAVWorker.cpp storeResource, MicrosoftCalendarWorker.cpp ingestEvent), but a task's local phase
 * writes only its own row (TaskProcessor::performLocalSyncbackEvent), so rows disagree until a sync
 * stores the server's copy again, and an engine before Mailspring-Sync#187 left older rows behind.
 * A later master copy without the row's RECURRENCE-ID cancelled that occurrence or split it into a
 * new series.
 */
function exceptionSource(exception: Event, mastersCopy: ICALComponent | null): ExceptionSource {
  const ICAL: ICAL = require('ical.js');
  const named = (root: ICALComponent) =>
    root.getAllSubcomponents('vevent').find((vevent) => {
      const rid = vevent.getFirstPropertyValue('recurrence-id') as ICALTime | null;
      return rid && rid.toICALString() === exception.recurrenceId;
    });
  const own = CalendarUtils.parseICSString(exception.ics);
  if (mastersCopy && isLaterCopy(mastersCopy, own.root)) {
    const vevent = named(mastersCopy);
    return { exception, event: vevent ? new ICAL.Event(vevent) : null, replacesMasters: false };
  }
  const vevent = named(own.root);
  if (!vevent) {
    return { exception, event: own.event, replacesMasters: false };
  }
  return {
    exception,
    event: new ICAL.Event(vevent),
    replacesMasters: !!mastersCopy && isLaterCopy(own.root, mastersCopy),
  };
}

/**
 * Whether copy `a` of a resource changed after copy `b`, by the newest DTSTAMP on their VEVENTs.
 * Without a METHOD, DTSTAMP is when the store last revised the component (RFC 5545 3.8.7.2).
 * Google sets it to LAST-MODIFIED; Graph's copies carry it alone (GraphICS.cpp). A copy with a
 * VEVENT lacking one can't be judged, so neither copy is later.
 */
function isLaterCopy(a: ICALComponent, b: ICALComponent): boolean {
  return lastStamped(a) > lastStamped(b);
}

function lastStamped(root: ICALComponent): number {
  return Math.max(
    ...root
      .getAllSubcomponents('vevent')
      .map(
        (vevent) =>
          (vevent.getFirstPropertyValue('dtstamp') as ICALTime | null)?.toUnixTime() ?? NaN
      )
  );
}

function readableRoot(ics: string): ICALComponent | null {
  try {
    return CalendarUtils.parseICSString(ics).root;
  } catch (err) {
    return null;
  }
}

export function occurrencesForEvents(
  results: Event[],
  {
    startUnix,
    endUnix,
    ownCalendarAddresses = new Map<string, string>(),
    readOnlyCalendarIds = new Set<string>(),
    include = () => true,
  }: {
    startUnix: number;
    endUnix: number;
    ownCalendarAddresses?: Map<string, string>;
    /** Copies on these calendars are left out where another copy already draws that occurrence. */
    readOnlyCalendarIds?: Set<string>;
    /** Which occurrences to draw. One left out doesn't stand in for a read-only copy. */
    include?: (occurrence: EventOccurrence) => boolean;
  }
) {
  // A series is its master plus exception rows on one calendar. The same UID can sit on several
  // calendars at once (the organizer's and a guest's account, a room, a colleague's calendar),
  // and each copy is drawn on its own: its exceptions are judged against its own master.
  const seriesRows = new Map<string, Event[]>();
  for (const event of results) {
    const key = `${event.calendarId}:${event.icsuid}`;
    if (!seriesRows.has(key)) {
      seriesRows.set(key, []);
    }
    seriesRows.get(key).push(event);
  }

  // A read-only copy is one nobody can act on, such as a holiday calendar subscribed from
  // several accounts, so it is drawn only where no other copy of that UID has the same start.
  // Writable copies come first so every one of them is drawn. Read-only ones go in calendar order,
  // so the same copy, and its color, is drawn whatever order the rows were read in.
  const isReadOnly = (rows: Event[]) => readOnlyCalendarIds.has(rows[0].calendarId);
  const series = [...seriesRows.values()].sort(
    (a, b) =>
      +isReadOnly(a) - +isReadOnly(b) ||
      (isReadOnly(a) ? a[0].calendarId.localeCompare(b[0].calendarId) : 0)
  );
  const occurrences: EventOccurrence[] = [];
  const drawn = new Set<string>();
  for (const rows of series) {
    for (const occurrence of seriesOccurrences(rows, {
      startUnix,
      endUnix,
      ownCalendarAddresses,
    })) {
      const key = `${rows[0].icsuid}:${occurrenceStartUnix(occurrence)}`;
      if ((isReadOnly(rows) && drawn.has(key)) || !include(occurrence)) continue;
      drawn.add(key);
      occurrences.push(occurrence);
    }
  }
  return occurrences;
}

/** The occurrences one calendar's rows for a UID draw: its master's expansion and its exceptions. */
function seriesOccurrences(
  events: Event[],
  {
    startUnix,
    endUnix,
    ownCalendarAddresses,
  }: { startUnix: number; endUnix: number; ownCalendarAddresses: Map<string, string> }
): EventOccurrence[] {
  const occurrences: EventOccurrence[] = [];

  // Separate master from exceptions
  const master = events.find((e) => !e.recurrenceId);
  const exceptions = events.filter((e) => e.recurrenceId);
  const mastersCopy = master && exceptions.length > 0 ? readableRoot(master.ics) : null;
  const sources: ExceptionSource[] = [];
  for (const exception of exceptions) {
    try {
      sources.push(exceptionSource(exception, mastersCopy));
    } catch (err) {
      console.error(`Failed to parse ICS for exception ${exception.id}:`, err);
    }
  }
  // Slots a later exception row draws, so the master's older copy doesn't draw them too.
  const replacedSlots = new Set(
    sources
      .filter((source) => source.replacesMasters)
      .map((source) => source.event.recurrenceId.toUnixTime())
  );

  // Track occurrence start times generated from master expansion
  // to avoid duplicates when exceptions are in the same ICS file
  const expandedStartTimes = new Set<number>();

  // Expand the master event's ICS (handles exceptions in same ICS file)
  if (master) {
    try {
      // The budget is derived from the series' own frequency rather than fixed. It was
      // 100, which is not a limit on work but on how far back a series may begin: a
      // weekly meeting older than about two years never reached the present, so it
      // expanded to nothing and vanished from the calendar entirely.
      const expanded = ICSEventHelpers.expandBetween(
        master.ics,
        master.recurrenceStart,
        startUnix,
        endUnix
      );

      const masterIsRecurring = ICSEventHelpers.isRecurringEvent(master.ics);

      expanded.forEach((e) => {
        if (e.recurrenceId && replacedSlots.has(e.recurrenceId.toUnixTime())) {
          return;
        }
        const start = e.startDate.toJSDate().getTime() / 1000;
        const item = ICSEventHelpers.expandedEvent(e);
        expandedStartTimes.add(start);

        occurrences.push(
          occurrenceFromICS({
            // Key on the occurrence start, not the expansion index: idx depends on the query
            // range, so the same occurrence got a different id per view — breaking selection
            // (and React keys) when switching views. The start is stable across ranges.
            id: CalendarUtils.occurrenceId(master.id, start),
            event: master,
            item,
            startTime: e.startDate,
            endTime: e.endDate,
            ownCalendarAddresses,
            isRecurring: masterIsRecurring,
          })
        );
      });
    } catch (err) {
      console.error(`Failed to expand ICS for event ${master.id}:`, err);
      // Fallback: show the master event as a single occurrence so it doesn't vanish.
      // Push it only when rs/re are finite — null/non-finite derive to NaN or 1970 dates
      // that render nowhere. Guard the push, not the iteration: a bad master must still
      // fall through to this series' standalone exceptions below.
      if (Number.isFinite(master.recurrenceStart) && Number.isFinite(master.recurrenceEnd)) {
        const isAllDay = master.recurrenceEnd - master.recurrenceStart >= 82800;
        const { startDate, endDate } = coveredDates(
          master.recurrenceStart,
          master.recurrenceEnd,
          isAllDay
        );

        // Expansion failed, so there's no DATE flag to read — isAllDay fell back on
        // duration above. A recurring master's columns can hold one occurrence's span, so
        // a series can misread as all-day here.
        const errorBase: OccurrenceBase = {
          id: `${master.id}-e0`,
          accountId: master.accountId,
          calendarId: master.calendarId,
          title: '(Error expanding event)',
          location: '',
          description: '',
          startDate,
          endDate,
          isCancelled: false,
          isPending: false,
          isMine: true,
          isException: false,
          isRecurring: false,
          organizer: null,
          attendees: [],
        };
        occurrences.push(
          isAllDay
            ? { ...errorBase, isAllDay: true }
            : {
                ...errorBase,
                isAllDay: false,
                start: master.recurrenceStart,
                end: master.recurrenceEnd,
              }
        );
      }
    }
  }

  // Standalone exception rows, unless the master's expansion already drew them. The start
  // compared is the row's VEVENT read above, not its recurrenceStart column: the sync engine
  // computes that column, and it need not read a zoned time to the same second.
  for (const { exception, event: icsEvent } of sources) {
    if (!icsEvent) {
      continue;
    }
    try {
      const occStart = icsEvent.startDate.toJSDate().getTime() / 1000;
      const occEnd = icsEvent.endDate.toJSDate().getTime() / 1000;
      if (expandedStartTimes.has(occStart)) {
        continue;
      }

      // Skip if outside the visible range
      if (occEnd < startUnix || occStart > endUnix) {
        continue;
      }

      occurrences.push(
        occurrenceFromICS({
          id: `${exception.id}-e0`,
          event: exception,
          item: icsEvent,
          startTime: icsEvent.startDate,
          endTime: icsEvent.endDate,
          isRecurring: true, // exceptions only exist for a series
          isException: true,
          ownCalendarAddresses,
        })
      );
    } catch (err) {
      console.error(`Failed to parse ICS for exception ${exception.id}:`, err);
    }
  }
  return occurrences;
}

const UPCOMING_LOOKAHEAD_SECONDS = 366 * 86400;

/**
 * The occurrence of a series that `recurrenceIdStart` names. A moved occurrence is no longer
 * at that instant, so its own VEVENT is read for where it went.
 */
export function occurrenceForRecurrenceId(
  events: Event[],
  recurrenceIdStart: number
): EventOccurrence | undefined {
  const master = events.find((e) => !e.recurrenceId) || events[0];
  const start =
    inlineExceptions(master).find((e) => e.slot === recurrenceIdStart)?.start ?? recurrenceIdStart;
  return occurrencesForEvents(events, { startUnix: start, endUnix: start + 86400 }).find(
    (o) => occurrenceSlot(o) === recurrenceIdStart
  );
}

/** The moved occurrences a series' own calendar object holds: each one's slot and its start. */
function inlineExceptions(master: Event | undefined): { slot: number; start: number }[] {
  const unix = (time: ICALTime) => time.toJSDate().getTime() / 1000;
  try {
    return CalendarUtils.parseICSString(master.ics)
      .root.getAllSubcomponents('vevent')
      .flatMap((vevent) => {
        const rid = vevent.getFirstPropertyValue('recurrence-id') as ICALTime | null;
        const dtstart = vevent.getFirstPropertyValue('dtstart') as ICALTime;
        return rid ? [{ slot: unix(rid), start: unix(dtstart) }] : [];
      });
  } catch (err) {
    // No rows, or a calendar object that won't parse. occurrencesForEvents handles both.
    return [];
  }
}

/**
 * The occurrence of `row` an occurrence id names. An occurrence moved in from a later slot is
 * reached only from that slot, since the expander stops at the first regular occurrence past
 * the range.
 */
export function occurrenceForId(row: Event, id: string): EventOccurrence | undefined {
  const { start } = CalendarUtils.parseOccurrenceId(id);
  if (start === null || row.isRecurrenceException()) {
    // A one-off event, or an exception stored as its own row, has one occurrence.
    const all = occurrencesForEvents([row], {
      startUnix: row.recurrenceStart - 86400,
      endUnix: row.recurrenceEnd + 86400,
    });
    return all.length === 1 ? all[0] : undefined;
  }
  const near = occurrencesForEvents([row], { startUnix: start - 86400, endUnix: start + 86400 });
  const moved = inlineExceptions(row).find((e) => e.start === start);
  return near.find((o) => o.id === id) ?? (moved && occurrenceForRecurrenceId([row], moved.slot));
}

/**
 * The occurrence to focus for an event opened from outside the calendar: the one
 * `recurrenceIdStart` names when the request is about a single occurrence of a series,
 * otherwise the next one from `nowUnix`, or the event's first when none is upcoming.
 *
 * @param events - Every Event row sharing one UID, so a series' exceptions are placed.
 */
export function focusedEventInfoForEvents(
  events: Event[],
  nowUnix: number,
  recurrenceIdStart?: number
): FocusedEventInfo | null {
  const byStart = (a: EventOccurrence, b: EventOccurrence) =>
    occurrenceStartUnix(a) - occurrenceStartUnix(b);

  let occurrence =
    recurrenceIdStart !== undefined
      ? occurrenceForRecurrenceId(events, recurrenceIdStart)
      : undefined;

  if (!occurrence) {
    [occurrence] = occurrencesForEvents(events, {
      startUnix: nowUnix,
      endUnix: nowUnix + UPCOMING_LOOKAHEAD_SECONDS,
    }).sort(byStart);
  }

  if (!occurrence) {
    const firstStart = Math.min(...events.map((e) => e.recurrenceStart));
    [occurrence] = occurrencesForEvents(events, {
      startUnix: firstStart,
      endUnix: firstStart + 86400,
    });
  }

  return occurrence ? { id: occurrence.id, start: occurrenceStartUnix(occurrence) } : null;
}

/** An event named by UID, as an invitation's View in Calendar link names it. */
export interface EventRef {
  icsuid: string;
  accountId: string;
  /** Picks one copy when the account holds the event on several calendars. */
  calendarId?: string;
  recurrenceIdStart?: number;
}

/** The EventRef that opens `occurrence`, which `row` stores. */
export function eventRefFor(occurrence: EventOccurrence, row: Event): EventRef {
  return {
    icsuid: row.icsuid,
    accountId: row.accountId,
    calendarId: row.calendarId,
    recurrenceIdStart: occurrence.isRecurring ? occurrenceSlot(occurrence) : undefined,
  };
}

/** The occurrence `focusedEventInfoForEvents` picks for an event named by UID. */
export async function focusedOccurrenceForIcsuid(
  { icsuid, accountId, calendarId, recurrenceIdStart }: EventRef,
  calendars: Calendar[],
  nowUnix = Date.now() / 1000
): Promise<EventOccurrence | null> {
  const events = await DatabaseStore.findAll<Event>(Event).where(
    calendarId ? { icsuid, accountId, calendarId } : { icsuid, accountId }
  );
  const info = focusedEventInfoForEvents(events, nowUnix, recurrenceIdStart);
  if (!info) return null;
  // Expanded again with our calendars, so a meeting a secondary calendar of ours organizes is ours.
  const occurrences = occurrencesForEvents(events, {
    startUnix: info.start - 1,
    endUnix: info.start + 1,
    ownCalendarAddresses: ownCalendarAddresses(calendars),
  });
  return occurrences.find((o) => o.id === info.id) ?? null;
}

/**
 * Which panel a selection shows, null for none. A series' occurrences share an event id, but not
 * a field's just-saved text. The slot survives a move, so moving an occurrence keeps its panel.
 */
export function panelKey(selected: EventOccurrence[]) {
  if (selected.length !== 1) return null;
  const [event] = selected;
  const eventId = CalendarUtils.parseOccurrenceId(event.id).eventId;
  return event.isRecurring ? `${eventId}@${occurrenceSlot(event)}` : eventId;
}

/** An occurrence's id embeds its start; a series exception stored as its own row keeps its id. */
export function movedOccurrenceId(occurrence: EventOccurrence, event: Event, newStart: number) {
  return event.isRecurrenceException()
    ? occurrence.id
    : CalendarUtils.occurrenceId(event.id, newStart);
}

/** The occurrence as its row draws it now; null once it's gone or a move landed unpredicted. */
export async function currentOccurrence(
  occurrence: EventOccurrence,
  pendingMoves: Map<string, { start: number; staleIcs: string }>,
  calendars: Calendar[]
): Promise<EventOccurrence | null> {
  const event = await DatabaseStore.find<Event>(
    Event,
    CalendarUtils.parseOccurrenceId(occurrence.id).eventId
  );
  const pending = pendingMoves.get(occurrence.id);
  if (!event) return pending ? occurrence : null;
  if (pending && event.ics === pending.staleIcs) return occurrence;
  pendingMoves.delete(occurrence.id);

  const slot = occurrenceSlot(occurrence);
  const start = pending ? pending.start : occurrenceStartUnix(occurrence);
  // The expander stops at the first regular occurrence past the range, so an exception moved
  // in from a later slot is reached only when the range runs to that slot.
  // Re-expanded without the calendars, a meeting a secondary calendar of ours organizes would
  // come back as somebody else's and the next arrow key would refuse to move it.
  const sameId = occurrencesForEvents([event], {
    startUnix: Math.min(slot, start) - 86400,
    endUnix: Math.max(slot, start) + 86400,
    ownCalendarAddresses: ownCalendarAddresses(calendars),
  }).filter((o) => o.id === occurrence.id);
  // An occurrence moved onto another's start shares its id; their slots tell them apart.
  const current = sameId.find((o) => occurrenceSlot(o) === slot) || sameId[0];
  if (current || pending || occurrence.isRecurring) return current || null;
  // Retimed elsewhere (the editor, another device): a one-off event is still its only occurrence.
  const all = occurrencesForEvents([event], {
    startUnix: event.recurrenceStart - 86400,
    endUnix: event.recurrenceEnd + 86400,
    ownCalendarAddresses: ownCalendarAddresses(calendars),
  });
  return all.length === 1 ? all[0] : null;
}
