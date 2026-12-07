import moment from 'moment';
import DateUtils from '../src/date-utils';
import { use24HourClock } from './fixtures/use-24-hour-clock';

const thisYear = new Date().getFullYear();
const decemberThisYear = new Date(thisYear, 11, 7, 15, 4);
// A Monday, so the weekday is fixed.
const december2020 = new Date(2020, 11, 7, 15, 4);

/** The locale date-utils formats in, which it reads from navigator.language. */
function useLanguage(language: string) {
  Object.defineProperty(navigator, 'language', { value: language, configurable: true });
}

describe('DateUtils.dateTimeString', function () {
  afterEach(() => {
    delete (navigator as any).language;
  });

  it('leaves out the year when it is this year', function () {
    use24HourClock(false);
    expect(DateUtils.dateTimeString(decemberThisYear)).toBe('Dec 7, 3:04 PM');
  });

  it('shows the year and weekday when asked', function () {
    expect(DateUtils.dateTimeString(december2020)).toBe('Dec 7, 2020, 3:04 PM');
    expect(DateUtils.dateTimeString(december2020, { weekday: true })).toBe(
      'Mon, Dec 7, 2020, 3:04 PM'
    );
  });

  it('uses a 24-hour clock when Use 24-hour clock is on', function () {
    use24HourClock(true);
    expect(DateUtils.dateTimeString(decemberThisYear)).toBe('Dec 7, 15:04');
  });

  it('reads every value moment() read', function () {
    const expected = 'Dec 7, 3:04 PM';
    expect(DateUtils.dateTimeString(moment(decemberThisYear))).toBe(expected);
    expect(DateUtils.dateTimeString(decemberThisYear.getTime())).toBe(expected);
    // What the snooze popover stores, before the database turns it into a Date.
    expect(DateUtils.dateTimeString(moment(decemberThisYear).utc().format())).toBe(expected);
    expect(DateUtils.dateTimeString(`${thisYear}-12-07T15:04:00`)).toBe(expected);
  });

  it('gives an empty string for an invalid date', function () {
    expect(DateUtils.dateTimeString(new Date(NaN))).toBe('');
    expect(DateUtils.dateTimeString(null as any)).toBe('');
  });

  it("follows the locale's own order and words", function () {
    useLanguage('ja');
    expect(DateUtils.dateTimeString(decemberThisYear)).toBe('12月7日 15:04');
    useLanguage('ko');
    expect(DateUtils.dateTimeString(decemberThisYear)).toBe('12월 7일 오후 3:04');
    useLanguage('ru');
    expect(DateUtils.dateTimeString(decemberThisYear)).toBe('7 дек., 15:04');
    useLanguage('pt-BR');
    expect(DateUtils.dateTimeString(decemberThisYear)).toBe('7 de dez., 15:04');
  });
});
