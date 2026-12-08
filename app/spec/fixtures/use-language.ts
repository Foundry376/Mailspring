import moment from 'moment';

/**
 * Switches the user's language for one spec the way it is set at launch: navigator.language,
 * which Intl formats in, and moment's global locale, which date-utils sets from it. Import the
 * moment locale first, and call resetLanguage in afterEach.
 */
export function useLanguage(language: string) {
  Object.defineProperty(navigator, 'language', { value: language, configurable: true });
  moment.locale(language);
}

export function resetLanguage() {
  delete (navigator as any).language;
  moment.locale('en');
}
