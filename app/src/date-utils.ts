import moment, { Moment } from 'moment-timezone';
import { localized } from './intl';

/**
 * The first day of the week in a locale's region, 0 for Sunday, or null when Intl can't read the
 * locale. Electron's ICU has week data for every region, even those whose dates it can't write.
 */
export function firstDayOfWeekInRegion(locale: string): number | null {
  try {
    // Chromium has getWeekInfo; TypeScript's lib doesn't declare it yet. It counts Monday as 1.
    const { firstDay } = (
      new Intl.Locale(locale) as Intl.Locale & { getWeekInfo(): { firstDay: number } }
    ).getWeekInfo();
    return firstDay % 7;
  } catch (err) {
    return null;
  }
}

/**
 * Converts a POSIX locale string (e.g. `de_CH.UTF-8`, `sr_RS@latin`) to a BCP-47 tag (`de-CH`,
 * `sr-RS`), or null for empty/generic POSIX locales (`C`, `POSIX`).
 */
export function posixLocaleToBcp47(posixLocale: string | undefined): string | null {
  if (!posixLocale) return null;
  const base = posixLocale.split(/[.@]/)[0].trim();
  if (!base || base === 'C' || base === 'POSIX') return null;
  return base.replace(/_/g, '-');
}

/**
 * The first day of the week for the current OS region, 0 for Sunday, or null when unreadable.
 * On Linux, Electron's `app.getSystemLocale()` follows `LANG`/`LC_MESSAGES` and ignores `LC_TIME`,
 * so an English desktop configured with a regional format like `LC_TIME=de_CH.UTF-8` reports
 * `en-US`. Respect POSIX `LC_ALL` / `LC_TIME` first on Linux before falling back to `systemLocale`.
 */
export function firstDayOfWeekForSystem(
  systemLocale: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): number | null {
  if (platform === 'linux') {
    const timeLocale = posixLocaleToBcp47(env.LC_ALL || env.LC_TIME);
    if (timeLocale) {
      const fromTimeLocale = firstDayOfWeekInRegion(timeLocale);
      if (fromTimeLocale !== null) return fromTimeLocale;
    }
  }
  return firstDayOfWeekInRegion(systemLocale);
}

// Dates follow the OS, never the language chosen in Preferences. Formats come from
// navigator.language (see below). The first day of the week comes from the OS region instead,
// because navigator.language follows the display language: English macOS or Windows set to
// Finland's region reports en-US, which starts weeks on Sunday. On Linux, regional date formats
// live in LC_TIME while app.getSystemLocale() still reports LANG. Moving the start keeps the
// locale's rule for which January day falls in week 1.
moment.locale(navigator.language);
const regionFirstDay = firstDayOfWeekForSystem(require('@electron/remote').app.getSystemLocale());
if (regionFirstDay !== null) {
  const week = moment.localeData();
  moment.updateLocale(moment.locale(), {
    week: {
      dow: regionFirstDay,
      doy: week.firstDayOfYear() + regionFirstDay - week.firstDayOfWeek(),
    },
  });
}

// Building an Intl.DateTimeFormat is far slower than formatting with one, and the thread
// list formats a timestamp for every row on every render.
//
// A formatter fixes the host's zone when it's built (see calendar-date.ts), so the cache is
// dropped when the host zone changes, e.g. a laptop waking in a new one. Reading offsets is
// cheap enough to do on every lookup.
//
// navigator.language is always one of the locales Electron ships UI for (a Mac set to Basque
// reports en-US), and Electron's ICU data writes dates in all of them. It has no data for many
// languages Preferences offers, though: eu, gl, is or mn come out in English, and az, kk or uz
// print months as "M12". Measured in Electron 45. Formatting in the interface language instead
// would need a fallback for those.
const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();
let dateTimeFormatsZone: string | null = null;

const thisYear = new Date().getFullYear();
const january = Date.UTC(thisYear, 0, 1);
const july = Date.UTC(thisYear, 6, 1);

/**
 * The host zone's UTC offsets now, in January and in July. The seasonal offsets tell apart
 * zones that share today's offset but not their DST rules: Denver and Phoenix in winter.
 */
function hostZoneOffsets() {
  const now = new Date().getTimezoneOffset();
  return `${now},${new Date(january).getTimezoneOffset()},${new Date(july).getTimezoneOffset()}`;
}

function cachedDateTimeFormat(opts: Intl.DateTimeFormatOptions) {
  const zone = hostZoneOffsets();
  if (zone !== dateTimeFormatsZone) {
    dateTimeFormats.clear();
    dateTimeFormatsZone = zone;
  }
  const key = `${navigator.language}|${JSON.stringify(opts)}`;
  let format = dateTimeFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(navigator.language, opts);
    dateTimeFormats.set(key, format);
  }
  return format;
}

/**
 * What callers handed moment() before they formatted with Intl. Plugin metadata says Date but
 * holds an ISO string until it round-trips through the database (snooze writes one), so
 * these are parsed with moment's rules, not the Date constructor's.
 */
export type DateLike = Date | Moment | string | number;

function toDate(value: DateLike): Date {
  return moment(value).toDate();
}

/**
 * The current IANA name of a zone: America/Indiana/Indianapolis for America/Indianapolis,
 * Asia/Kolkata for Asia/Calcutta. The machine reports whatever name its zone is configured under,
 * and every TZID this app writes for local time uses it. SabreDAV 4.7 (Baikal 0.10.1, measured
 * 2026-10-09) resolves only current names and reads any other TZID as UTC in free/busy, despite
 * the VTIMEZONE beside it.
 *
 * Current means listed in tzdata's zone.tab, as moment-timezone's metadata carries it. CLDR's
 * names for the same location are tried first: tzdata links zones of different countries that
 * share rules (Africa/Asmara to Africa/Nairobi), and only CLDR keeps them apart. Its list predates
 * a few renames (Europe/Kyiv), which tzdata's links then supply. A name with no current zone
 * (UTC, Etc/GMT+5) is returned unchanged.
 */
export function canonicalZoneName(name: string): string {
  const current = require('moment-timezone/data/meta/latest.json').zones;
  const isCurrent = (zone: string) => !!current[zone];
  const sameLocation: string[] = require('windows-iana').findAlias(name) || [];
  return sameLocation.find(isCurrent) || linkedZoneNames(name).find(isCurrent) || name;
}

// The name and every name tzdata links to it, directly or through another link.
function linkedZoneNames(name: string): string[] {
  const pairs: string[][] = require('moment-timezone/data/packed/latest.json').links.map(
    (link: string) => link.split('|')
  );
  const group = new Set([name]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [a, b] of pairs) {
      if (group.has(a) !== group.has(b)) {
        group.add(a);
        group.add(b);
        grew = true;
      }
    }
  }
  return [...group];
}

// Initialise moment timezone
const tz = canonicalZoneName(moment.tz.guess());
if (!tz) {
  console.error('DateUtils: TimeZone could not be determined. This should not happen!');
}

/**
 * The year in a moment long date format, with the words that only exist to carry it: "de YYYY" in
 * Spanish and Portuguese, the 年/년 suffix in Chinese, Japanese and Korean, "г."/"р." in Russian,
 * Belarusian and Ukrainian, the dot after the year in Hungarian, Latvian and Serbian, and "m." and
 * "gada" in Lithuanian and Latvian. Removing the token alone leaves "年12月7日" or "7 de dic. de".
 */
const yearRegex = /( \[de\])? ?YY(YY)?(年|년|\.)?( [гр]\.| \[(m\.|gada)\])?/;

/** A moment long date format with its year removed, for dates the reader knows the year of. */
export function withoutYear(format: string): string {
  return format.replace(yearRegex, '').trim();
}

const Hours = {
  Morning: 9,
  Evening: 20,
  Midnight: 24,
};

const Days = {
  // The value for next monday and next weekend varies depending if the current
  // day is saturday or sunday. See http://momentjs.com/docs/#/get-set/day/
  NextMonday: (day: number) => (day === 0 ? 1 : 8),
  ThisWeekend: (day: number) => (day === 6 ? 13 : 6),
};

function oclock(momentDate: Moment) {
  return momentDate.minute(0).second(0);
}

function morning(momentDate: Moment, morningHour = Hours.Morning) {
  return oclock(momentDate.hour(morningHour));
}

function evening(momentDate: Moment, eveningHour = Hours.Evening) {
  return oclock(momentDate.hour(eveningHour));
}

function midnight(momentDate: Moment, midnightHour = Hours.Midnight) {
  return oclock(momentDate.hour(midnightHour));
}

function isPastDate(
  inputDateObj: { month: number; [key: string]: unknown },
  currentDate: Date | Moment | string
) {
  const inputMoment = moment({ ...inputDateObj, month: inputDateObj.month - 1 });
  const currentMoment = moment(currentDate);

  return inputMoment.isBefore(currentMoment);
}

let _chronoPast = null;
let _chronoFuture = null;
let _chrono = null;

function getChrono() {
  if (!_chrono) {
    _chrono = require('chrono-node'); //eslint-disable-line
  }
  return _chrono;
}

function getChronoFuture() {
  if (_chronoFuture) {
    return _chronoFuture;
  }

  const chrono = getChrono();

  _chronoFuture = chrono.casual.clone();
  _chronoFuture.refiners.push({
    refine: (text, results) => {
      results.forEach((result) => {
        const current = Object.assign({}, result.start.knownValues, result.start.impliedValues);

        if (result.start.isCertain('weekday') && !result.start.isCertain('day')) {
          if (isPastDate(current, result.ref)) {
            result.start.imply('day', result.start.impliedValues.day + 7);
          }
        }

        if (result.start.isCertain('day') && !result.start.isCertain('month')) {
          if (isPastDate(current, result.ref)) {
            result.start.imply('month', result.start.impliedValues.month + 1);
          }
        }
        if (result.start.isCertain('month') && !result.start.isCertain('year')) {
          if (isPastDate(current, result.ref)) {
            result.start.imply('year', result.start.impliedValues.year + 1);
          }
        }
      });
      return results;
    },
  });
  return _chronoFuture;
}

function getChronoPast() {
  if (_chronoPast) {
    return _chronoPast;
  }

  const chrono = getChrono();

  _chronoPast = chrono.casual.clone();
  _chronoPast.refiners.push({
    refine: (text, results) => {
      results.forEach((result) => {
        const current = Object.assign({}, result.start.knownValues, result.start.impliedValues);

        if (result.start.isCertain('weekday') && !result.start.isCertain('day')) {
          if (!isPastDate(current, result.ref)) {
            result.start.imply('day', result.start.impliedValues.day - 7);
          }
        }

        if (result.start.isCertain('day') && !result.start.isCertain('month')) {
          if (!isPastDate(current, result.ref)) {
            result.start.imply('month', result.start.impliedValues.month - 1);
          }
        }
        if (result.start.isCertain('month') && !result.start.isCertain('year')) {
          if (!isPastDate(current, result.ref)) {
            result.start.imply('year', result.start.impliedValues.year - 1);
          }
        }
      });
      return results;
    },
  });
  return _chronoPast;
}

function expandDateLikeString(dateLikeString: string) {
  // Short format: 123 => 1:23 or 1234 => 12:34
  if (/^\d{3,4}$/.test(dateLikeString)) {
    const len = dateLikeString.length;
    dateLikeString = dateLikeString.slice(0, len - 2) + ':' + dateLikeString.slice(len - 2); // Insert colon
  }

  // Short format: 2h
  if (/^\d+h$/.test(dateLikeString)) {
    const numHours = dateLikeString.match(/^\d+/)[0]; // Extract number
    return `${numHours} hours`;
  }

  // Short format: 2d
  if (/^\d+d$/.test(dateLikeString)) {
    const numDays = dateLikeString.match(/^\d+/)[0]; // Extract number
    return `${numDays} days`;
  }

  // Short format: 2w
  if (/^\d+w$/.test(dateLikeString)) {
    const numWeeks = dateLikeString.match(/^\d+/)[0]; // Extract number
    return `${numWeeks} weeks`;
  }

  // Short format: 2m, 2mo
  if (/^\d+mo?$/.test(dateLikeString)) {
    const numMonths = dateLikeString.match(/^\d+/)[0]; // Extract number
    return `${numMonths} months`;
  }

  // Short format: t, to, tom => tomorrow
  if (['t', 'to', 'tom', 'tom '].indexOf(dateLikeString) >= 0) {
    return `tomorrow morning`;
  }

  // Short format: nw, next week => next week
  if (['nw', 'next week'].indexOf(dateLikeString) >= 0) {
    return `next Monday`;
  }

  if (dateLikeString.indexOf('tom ') === 0) {
    return dateLikeString.replace('tom ', 'tomorrow ');
  }

  return dateLikeString; // Return original string if no match
}

/** Off is a 12-hour clock even in German: the setting's default already follows the locale. */
function hourCycle(): Intl.DateTimeFormatOptions['hourCycle'] {
  return AppEnv.config.get('core.workspace.use24HourClock') ? 'h23' : 'h12';
}

function editOutsideLiterals(format: string, edit: (tokens: string) => string): string {
  return format
    .split(/(\[[^\]]*\])/)
    .map((part) => (part.startsWith('[') ? part : edit(part)))
    .join('');
}

/** Adds a meridiem to a moment time format where Intl puts it: ja's "午後3:04", tr's "ÖS 3:04". */
function withLocaleMeridiem(format: string): string {
  const [first, second] = cachedDateTimeFormat({
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h12',
  }).formatToParts();
  if (first.type !== 'dayPeriod') {
    return `${format} A`;
  }
  return second.type === 'literal' ? `A ${format}` : `A${format}`;
}

/** mediumTimeString and fullTimeString: the date in full and the time to the second. */
function longDateTimeString(value: DateLike, weekday: boolean) {
  const datetime = value instanceof Date ? value : toDate(value);
  if (isNaN(datetime.getTime())) {
    return '';
  }
  return cachedDateTimeFormat({
    weekday: weekday ? 'long' : undefined,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    // The defaults toLocaleTimeString adds. A 2-digit minute changes the pattern ICU picks: de's
    // "09:05:07" becomes "9:05:07" and bg loses its "ч.".
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: hourCycle(),
  }).format(datetime);
}

const DateUtils = {
  /*
   * Moment format strings, kept for plugins: new code should call dateTimeString. Moment has no
   * format without the year, so these cut it out of lll and llll, which leaves stray words behind
   * in locales withoutYear doesn't know, and they ignore "Use 24-hour clock".
   */

  /** @deprecated Moment's llll: "Mon, Dec 7, 2026 3:04 PM". Use dateTimeString. */
  DATE_FORMAT_LONG: 'llll',

  /** @deprecated "Mon, Dec 7 3:04 PM". Use dateTimeString(date, { weekday: true }). */
  DATE_FORMAT_LONG_NO_YEAR: withoutYear(moment.localeData().longDateFormat('llll')),

  /** @deprecated "Dec 7, 3:04 PM". Use dateTimeString. */
  DATE_FORMAT_SHORT: withoutYear(moment.localeData().longDateFormat('lll')),

  /** @deprecated Removes only a 12-hour time, so most 24-hour locales keep theirs. */
  DATE_FORMAT_llll_NO_TIME: moment
    .localeData()
    .longDateFormat('llll')
    .replace(/h:mm/, '')
    .replace(' A', ''),

  /** @deprecated Removes only a 12-hour time, so most 24-hour locales keep theirs. */
  DATE_FORMAT_LLLL_NO_TIME: moment
    .localeData()
    .longDateFormat('LLLL')
    .replace(/h:mm/, '')
    .replace(' A', ''),

  timeZone: tz,

  /** @deprecated moment's format, kept for plugins. Use dateTimeString or another method here. */
  format(momentDate, formatString?) {
    if (!momentDate) return null;
    return momentDate.format(formatString);
  },

  utc(momentDate) {
    if (!momentDate) return null;
    return momentDate.utc();
  },

  minutesFromNow(minutes, now = moment()) {
    return now.add(minutes, 'minutes');
  },

  hoursFromNow(hours, now = moment()) {
    return now.add(hours, 'hours');
  },

  in1Hour() {
    return DateUtils.minutesFromNow(60);
  },

  in2Hours() {
    return DateUtils.minutesFromNow(120);
  },

  laterToday(now = moment()) {
    return oclock(now.add(3, 'hours'));
  },

  tonight(now = moment()) {
    if (now.hour() >= Hours.Evening) {
      return midnight(now);
    }
    return evening(now);
  },

  tomorrow(now = moment()) {
    return morning(now.add(1, 'day'));
  },

  tomorrowEvening(now = moment()) {
    return evening(now.add(1, 'day'));
  },

  thisWeekend(now = moment()) {
    return morning(now.day(Days.ThisWeekend(now.day())));
  },

  weeksFromNow(weeks, now = moment()) {
    return now.add(weeks, 'weeks');
  },

  nextWeek(now = moment()) {
    return morning(now.day(Days.NextMonday(now.day())));
  },

  monthsFromNow(months, now = moment()) {
    return now.add(months, 'months');
  },

  nextMonth(now = moment()) {
    return morning(now.add(1, 'month').date(1));
  },

  getChronoPast,

  parseDateString(dateLikeString: string): {
    leftoverText: string;
    start: Moment;
    end: Moment;
  } {
    // Events start on the minute: createICSString writes the seconds into DTSTART.
    const now = moment().startOf('minute');
    const parsed = getChrono().parse(dateLikeString, now.toDate());
    const gotTime = { start: false, end: false };
    const gotDay = { start: false, end: false };
    const results = { start: moment(now), end: moment(now), leftoverText: dateLikeString };
    for (const item of parsed) {
      for (const val of ['start', 'end']) {
        const components = item[val];
        if (!components) {
          continue;
        }
        const year = components.get('year');
        const month = components.get('month');
        const day = components.get('day');
        const hour = components.get('hour');
        const minute = components.get('minute');

        if (!gotTime[val] && components.isCertain('hour')) {
          gotTime[val] = true;
          results[val].minute(minute);
          results[val].hour(hour);

          if (!gotDay[val]) {
            results[val].date(day);
            results[val].month(month - 1); // moment zero-indexes month
            results[val].year(year);
          }

          results.leftoverText = results.leftoverText.replace(item.text, '');
        }
        if (!gotDay[val] && (components.isCertain('day') || components.isCertain('weekday'))) {
          gotDay[val] = true;
          results[val].year(year);
          results[val].month(month - 1); // moment zero-indexes month
          results[val].date(day);

          // Chrono reads a bare weekday as the nearest one, up to three days back; an event
          // named for "Friday" on a Saturday means next Friday.
          const bareWeekday =
            components.isCertain('weekday') &&
            !components.isCertain('day') &&
            !/^(last|past|previous)\b/i.test(item.text);
          if (bareWeekday && results[val].isBefore(now, 'day')) {
            results[val].add(7, 'days');
          }

          // A day named without a time ("Coffee Monday") starts at 9 AM. Chrono fills in the
          // current time of day, which isn't a time anyone meant.
          if (!gotTime[val]) {
            results[val].hour(9);
            results[val].minute(0);
          }

          results.leftoverText = results.leftoverText.replace(item.text, '');
        }
      }
    }
    results.leftoverText = results.leftoverText.replace(/\s+/g, ' ').trim();

    // Nothing named a day or a time: start on the next half hour.
    if (!gotTime.start && !gotDay.start) {
      results.start.add((30 - (now.minute() % 30)) % 30, 'minutes');
    }

    // Make the event a default 1 hour long if it looks like the end date
    // wasn't assigned, or if it's before the start date.
    if (results.end.valueOf() === now.valueOf() || results.end <= results.start) {
      results.end = moment(results.start);
      results.end.hour(results.end.hour() + 1);
    }

    return results;
  },

  /**
   * Can take almost any string.
   * e.g. "Next Monday at 2pm"
   * @param {string} dateLikeString - a string representing a date.
   * @return {moment} - moment object representing date
   */
  futureDateFromString(dateLikeString) {
    const expanded = expandDateLikeString(dateLikeString);
    const date = getChronoFuture().parseDate(expanded);
    if (!date) {
      return null;
    }
    const inThePast = date.valueOf() < Date.now();
    if (inThePast) {
      return null;
    }
    return moment(date);
  },

  localeUses24HourClock(): boolean {
    return !new Intl.DateTimeFormat(navigator.language, { hour: 'numeric' }).resolvedOptions()
      .hour12;
  },

  /**
   * The locale's time format (moment's LT) on the clock "Use 24-hour clock" picks. On, the
   * meridiem goes, with any suffix it carries (ne's "Aको"), and the hour becomes HH, as in
   * getTimeFormat. Off, a 24-hour locale's hour becomes h and gains a meridiem. Bracketed literals
   * (gom-latn's "[vazta]") are kept. A moment format rather than Intl because the time pickers
   * parse what is typed with it too.
   */
  localeTimeFormat(): string {
    const lt = moment.localeData().longDateFormat('LT');
    if (AppEnv.config.get('core.workspace.use24HourClock')) {
      return editOutsideLiterals(lt, (tokens) =>
        tokens.replace(/[aA][^\s[]*/g, '').replace(/h+/g, 'HH')
      ).trim();
    }
    if (/h/.test(lt)) {
      return lt;
    }
    return withLocaleMeridiem(editOutsideLiterals(lt, (tokens) => tokens.replace(/H+/g, 'h')));
  },

  /** localeTimeFormat with no space before a trailing meridiem: "1:30AM". */
  tightTimeFormat(): string {
    return DateUtils.localeTimeFormat().replace(/\s+([aA])$/, '$1');
  },

  /**
   * "Wed, Nov 11", with the year when it isn't this year. Reads the day's own wall date, so a
   * moment in an event's zone gives that zone's day. An invalid date gives "".
   */
  dayString(value: DateLike): string {
    const day = moment.isMoment(value) ? value : moment(value);
    if (!day.isValid()) {
      return '';
    }
    return cachedDateTimeFormat({
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: day.year() === moment().year() ? undefined : 'numeric',
    }).format(new Date(day.year(), day.month(), day.date()));
  },

  /**
   * "Dec 7, 3:04 PM", or "Mon, Dec 7, 3:04 PM" with weekday, for when something is scheduled:
   * a snooze, send later or reminder. The year appears when it isn't this year. Formats in the
   * host's zone, on the clock "Use 24-hour clock" picks. An invalid date gives "", since Intl
   * throws on one and this runs in render.
   */
  dateTimeString(value: DateLike, { weekday = false }: { weekday?: boolean } = {}): string {
    const date = toDate(value);
    if (isNaN(date.getTime())) {
      return '';
    }
    return cachedDateTimeFormat({
      weekday: weekday ? 'short' : undefined,
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: hourCycle(),
    }).format(date);
  },

  /**
   * @deprecated A moment time format, kept for plugins: "h:mm a", with seconds, an uppercase
   * meridiem or the zone as opts asks. It ignores the locale. Use localeTimeFormat, or Intl.
   */
  getTimeFormat(opts) {
    const use24HourClock = AppEnv.config.get('core.workspace.use24HourClock');
    let timeFormat = use24HourClock ? 'HH:mm' : 'h:mm';

    if (opts && opts.seconds) {
      timeFormat += ':ss';
    }

    // Append meridian if not using 24 hour clock
    if (!use24HourClock) {
      if (opts && opts.upperCase) {
        timeFormat += ' A';
      } else {
        timeFormat += ' a';
      }
    }

    if (opts && opts.timeZone) {
      timeFormat += ' z';
    }

    return timeFormat;
  },

  /**
   * A timestamp for a list row, shorter the more recent it is: the time today, the weekday and
   * time within five days, the month and day within a year, and the date with its year beyond
   * that. An invalid date gives "", since Intl throws on one and this runs in render.
   */
  shortTimeString(value: DateLike) {
    const datetime = value instanceof Date ? value : toDate(value);
    if (isNaN(datetime.getTime())) {
      return '';
    }
    const now = moment();
    const diff = now.diff(datetime, 'days', true);
    const isSameDay = now.isSame(datetime, 'days');
    let opts: Intl.DateTimeFormatOptions;
    if (diff <= 1 && isSameDay) {
      opts = { hour: 'numeric', minute: '2-digit' };
    } else if (diff < 5 && !isSameDay) {
      opts = { weekday: 'short', hour: 'numeric', minute: '2-digit' };
    } else if (diff < 365) {
      opts = { month: 'short', day: 'numeric' };
    } else {
      opts = { year: 'numeric', month: 'short', day: 'numeric' };
    }
    // Every branch names the fields it shows, so this matches toLocaleDateString and
    // toLocaleTimeString, which only add default fields when none are given.
    return cachedDateTimeFormat({ ...opts, hourCycle: hourCycle() }).format(datetime);
  },

  /**
   * "October 24, 1982 at 10:45:00 PM": a message's date with its header expanded. An invalid date
   * gives "".
   */
  mediumTimeString(value: DateLike) {
    return longDateTimeString(value, false);
  },

  /** "Sunday, October 24, 1982 at 10:45:00 PM", for a timestamp's tooltip. An invalid date gives "". */
  fullTimeString(value: DateLike) {
    return longDateTimeString(value, true);
  },

  /** How long something lasts or took: "3d 4h", "2h 15m", "12m", "< 1m". */
  formatDuration(seconds: number) {
    const MINUTE = 60;
    const HOUR = 60 * MINUTE;
    const DAY = 24 * HOUR;
    if (seconds < MINUTE) {
      return localized('< 1m');
    }
    const days = Math.floor(seconds / DAY);
    const hours = Math.floor((seconds % DAY) / HOUR);
    const minutes = Math.floor((seconds % HOUR) / MINUTE);
    if (days > 0) {
      return hours > 0 ? localized('%@d %@h', days, hours) : localized('%@d', days);
    }
    if (hours > 0) {
      return minutes > 0 ? localized('%@h %@m', hours, minutes) : localized('%@h', hours);
    }
    return localized('%@m', minutes);
  },
};

export default DateUtils;
