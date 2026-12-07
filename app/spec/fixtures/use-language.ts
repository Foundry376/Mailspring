/**
 * Switches the locale date-utils formats in, which it reads from navigator.language, for one
 * spec. Call resetLanguage in afterEach.
 */
export function useLanguage(language: string) {
  Object.defineProperty(navigator, 'language', { value: language, configurable: true });
}

export function resetLanguage() {
  delete (navigator as any).language;
}
