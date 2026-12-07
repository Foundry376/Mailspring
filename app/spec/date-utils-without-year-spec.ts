import moment from 'moment';
import 'moment/locale/es';
import 'moment/locale/hu';
import 'moment/locale/ja';
import 'moment/locale/ko';
import 'moment/locale/lv';
import 'moment/locale/pt-br';
import 'moment/locale/ru';
import 'moment/locale/sr';
import 'moment/locale/zh-cn';
import { withoutYear } from '../src/date-utils';

// Each moment/locale import above switches the global locale as it loads.
moment.locale('en');

const lll = (locale: string) => withoutYear(moment.localeData(locale).longDateFormat('lll'));

describe('withoutYear', function () {
  it('removes the year and the space before it', function () {
    expect(lll('en')).toBe('MMM D, h:mm A');
  });

  it('removes the year suffix in Chinese, Japanese and Korean', function () {
    expect(lll('ja')).toBe('M月D日 HH:mm');
    expect(lll('zh-cn')).toBe('M月D日 HH:mm');
    expect(lll('ko')).toBe('MMMM D일 A h:mm');
    expect(withoutYear(moment.localeData('ja').longDateFormat('llll'))).toBe('M月D日(ddd) HH:mm');
  });

  it('removes the "de" that joins the year in Spanish and Portuguese', function () {
    expect(lll('es')).toBe('D [de] MMM H:mm');
    expect(lll('pt-br')).toBe('D [de] MMM [às] HH:mm');
  });

  it('removes the abbreviation for "year" in Russian', function () {
    expect(lll('ru')).toBe('D MMM, H:mm');
  });

  it('removes the dot and word that follow a leading year', function () {
    expect(lll('hu')).toBe('MMM D. H:mm');
    expect(lll('lv')).toBe('D. MMM, HH:mm');
  });

  it('removes the dot that follows a trailing year', function () {
    expect(lll('sr')).toBe('D. MMM H:mm');
  });
});
