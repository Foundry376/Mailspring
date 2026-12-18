import moment from 'moment';
import DateUtils from '../../src/date-utils';

/**
 * Switches the user's language for one spec the way it is set at launch: navigator.language,
 * which Intl formats in, moment's global locale, which date-utils sets from it, and the default of
 * "Use 24-hour clock", which follows the locale. Import the moment locale first, and call
 * resetLanguage in afterEach.
 */
export function useLanguage(language: string) {
  Object.defineProperty(navigator, 'language', { value: language, configurable: true });
  moment.locale(language);
  defaultToLocaleClock();
}

export function resetLanguage() {
  delete (navigator as any).language;
  moment.locale('en');
  defaultToLocaleClock();
}

function defaultToLocaleClock() {
  AppEnv.config.setDefaults('core.workspace.use24HourClock', DateUtils.localeUses24HourClock());
}
