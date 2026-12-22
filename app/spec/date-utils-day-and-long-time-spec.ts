import moment from 'moment-timezone';
import DateUtils from '../src/date-utils';
import { use24HourClock } from './fixtures/use-24-hour-clock';
import { useLanguage, resetLanguage } from './fixtures/use-language';

// "Now" is 9 December 2026. 7 December 2020 was a Monday.
const now = new Date(2026, 11, 9, 10, 0);
const mondayThisYear = new Date(2026, 11, 7, 15, 4, 5);
const monday2020 = new Date(2020, 11, 7, 15, 4, 5);

describe('DateUtils.dayString, mediumTimeString and fullTimeString', function () {
  beforeEach(() => spyOn(Date, 'now').andReturn(now.getTime()));
  afterEach(resetLanguage);

  describe('with Use 24-hour clock off', function () {
    beforeEach(() => use24HourClock(false));

    it('writes the weekday and date, with the year when it is not this year', function () {
      expect(DateUtils.dayString(moment(mondayThisYear))).toBe('Mon, Dec 7');
      expect(DateUtils.dayString(moment(monday2020))).toBe('Mon, Dec 7, 2020');
    });

    it('writes the date in full and the time to the second', function () {
      expect(DateUtils.mediumTimeString(monday2020)).toBe('December 7, 2020 at 3:04:05 PM');
      expect(DateUtils.fullTimeString(monday2020)).toBe('Monday, December 7, 2020 at 3:04:05 PM');
    });

    it("reads a moment's own wall date", function () {
      // Noon UTC on 7 December is already 8 December in Auckland.
      const auckland = moment.tz(monday2020, 'UTC').hour(12).tz('Pacific/Auckland');
      expect(DateUtils.dayString(auckland)).toBe('Tue, Dec 8, 2020');
    });

    it("follows the locale's own order and words", function () {
      useLanguage('de');
      expect(DateUtils.dayString(moment(monday2020))).toBe('Mo., 7. Dez. 2020');
      expect(DateUtils.mediumTimeString(monday2020)).toBe('7. Dezember 2020 um 3:04:05 PM');
      useLanguage('ja');
      expect(DateUtils.fullTimeString(monday2020)).toBe('2020年12月7日月曜日 午後3:04:05');
    });

    it('reads values that are not Dates, and gives "" for an invalid one', function () {
      expect(DateUtils.dayString(monday2020)).toBe('Mon, Dec 7, 2020');
      expect(DateUtils.mediumTimeString(monday2020.getTime())).toBe(
        'December 7, 2020 at 3:04:05 PM'
      );
      expect(DateUtils.fullTimeString(moment(monday2020).utc().format())).toBe(
        'Monday, December 7, 2020 at 3:04:05 PM'
      );
      expect(DateUtils.dayString(new Date(NaN))).toBe('');
      expect(DateUtils.mediumTimeString(new Date(NaN))).toBe('');
      expect(DateUtils.fullTimeString(null as any)).toBe('');
    });
  });

  describe('with Use 24-hour clock on', function () {
    beforeEach(() => use24HourClock(true));

    it('writes the time on a 24-hour clock', function () {
      expect(DateUtils.mediumTimeString(monday2020)).toBe('December 7, 2020 at 15:04:05');
    });
  });
});
