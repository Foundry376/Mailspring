import moment from 'moment';
import 'moment/locale/de';
import 'moment/locale/en-gb';
import 'moment/locale/gom-latn';
import 'moment/locale/ko';
import 'moment/locale/ne';
import 'moment/locale/sw';
import 'moment/locale/zh-tw';
import DateUtils from '../src/date-utils';
import { use24HourClock } from './fixtures/use-24-hour-clock';
import { useLanguage, resetLanguage } from './fixtures/use-language';

// Each moment/locale import above switches the global locale as it loads.
moment.locale('en');

describe('DateUtils.localeUses24HourClock', function () {
  afterEach(resetLanguage);

  it('is true where the locale writes 24-hour times', function () {
    useLanguage('de');
    expect(DateUtils.localeUses24HourClock()).toBe(true);
    useLanguage('en-GB');
    expect(DateUtils.localeUses24HourClock()).toBe(true);
  });

  it("is false where it writes AM/PM, even where moment's LT is 24-hour", function () {
    useLanguage('en-US');
    expect(DateUtils.localeUses24HourClock()).toBe(false);
    useLanguage('zh-TW');
    expect(moment.localeData().longDateFormat('LT')).toBe('HH:mm');
    expect(DateUtils.localeUses24HourClock()).toBe(false);
  });

  it('is the default of Use 24-hour clock in the language the app starts in', function () {
    const path = require.resolve('../src/config-schema');
    const cached = require.cache[path];
    const schemaDefault = () => {
      delete require.cache[path];
      return require('../src/config-schema').default.core.properties.workspace.properties
        .use24HourClock.default;
    };
    try {
      useLanguage('de');
      expect(schemaDefault()).toBe(true);
      useLanguage('en-US');
      expect(schemaDefault()).toBe(false);
    } finally {
      require.cache[path] = cached;
    }
  });
});

describe('DateUtils.localeTimeFormat', function () {
  afterEach(resetLanguage);

  describe('with Use 24-hour clock off', function () {
    beforeEach(() => use24HourClock(false));

    it("is a 12-hour locale's own format", function () {
      expect(DateUtils.localeTimeFormat()).toBe('h:mm A');
      useLanguage('ko');
      expect(DateUtils.localeTimeFormat()).toBe('A h:mm');
    });

    it("turns a 24-hour locale's hour into h, with a meridiem where Intl puts it", function () {
      useLanguage('de');
      expect(DateUtils.localeTimeFormat()).toBe('h:mm A');
      useLanguage('zh-TW');
      expect(DateUtils.localeTimeFormat()).toBe('Ah:mm');
    });
  });

  describe('with Use 24-hour clock on', function () {
    beforeEach(() => use24HourClock(true));

    it('drops a trailing meridiem', function () {
      expect(DateUtils.localeTimeFormat()).toBe('HH:mm');
    });

    it('drops a leading meridiem', function () {
      useLanguage('ko');
      expect(DateUtils.localeTimeFormat()).toBe('HH:mm');
    });

    it('drops the suffix a meridiem carries, and keeps the hour word', function () {
      useLanguage('ne');
      expect(DateUtils.localeTimeFormat()).toBe('HH:mm बजे');
    });

    it('keeps a bracketed literal', function () {
      useLanguage('gom-latn');
      expect(DateUtils.localeTimeFormat()).toBe('HH:mm [vazta]');
    });

    it('turns a padded 12-hour hour into HH', function () {
      useLanguage('sw');
      expect(DateUtils.localeTimeFormat()).toBe('HH:mm');
    });

    it('leaves a 24-hour locale as it is', function () {
      useLanguage('de');
      expect(DateUtils.localeTimeFormat()).toBe('HH:mm');
    });
  });
});
