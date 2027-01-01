import {
  firstDayOfWeekForSystem,
  firstDayOfWeekInRegion,
  posixLocaleToBcp47,
} from '../src/date-utils';

describe('firstDayOfWeekInRegion', function () {
  it('is Sunday in the US', function () {
    expect(firstDayOfWeekInRegion('en-US')).toBe(0);
  });

  it('is Monday in Finland, for an English system as for a Finnish one', function () {
    expect(firstDayOfWeekInRegion('en-FI')).toBe(1);
    expect(firstDayOfWeekInRegion('fi-FI')).toBe(1);
  });

  it('is Saturday in Egypt', function () {
    expect(firstDayOfWeekInRegion('ar-EG')).toBe(6);
  });

  it('reads the region of a language Electron cannot write dates in', function () {
    expect(firstDayOfWeekInRegion('eu-ES')).toBe(1);
  });

  it('is null for a locale Intl rejects', function () {
    expect(firstDayOfWeekInRegion('')).toBe(null);
  });
});

describe('posixLocaleToBcp47', function () {
  it('strips codesets and modifiers and converts underscores to hyphens', function () {
    expect(posixLocaleToBcp47('de_CH.UTF-8')).toBe('de-CH');
    expect(posixLocaleToBcp47('de_DE.UTF-8@euro')).toBe('de-DE');
    expect(posixLocaleToBcp47('sr_RS@latin')).toBe('sr-RS');
  });

  it('returns null for empty or generic POSIX locales', function () {
    expect(posixLocaleToBcp47(undefined)).toBe(null);
    expect(posixLocaleToBcp47('')).toBe(null);
    expect(posixLocaleToBcp47('C')).toBe(null);
    expect(posixLocaleToBcp47('C.UTF-8')).toBe(null);
    expect(posixLocaleToBcp47('POSIX')).toBe(null);
  });
});

describe('firstDayOfWeekForSystem', function () {
  it('prefers LC_TIME over app.getSystemLocale() on Linux', function () {
    expect(firstDayOfWeekForSystem('en-US', { LC_ALL: '', LC_TIME: 'de_CH.UTF-8' }, 'linux')).toBe(
      1
    );
  });

  it('prefers LC_ALL over LC_TIME on Linux', function () {
    expect(
      firstDayOfWeekForSystem('en-US', { LC_ALL: 'ar_EG.UTF-8', LC_TIME: 'de_CH.UTF-8' }, 'linux')
    ).toBe(6);
  });

  it('falls back to systemLocale when LC_TIME is unset, generic, or unreadable on Linux', function () {
    expect(firstDayOfWeekForSystem('en-US', {}, 'linux')).toBe(0);
    expect(firstDayOfWeekForSystem('fi-FI', { LC_TIME: 'C.UTF-8' }, 'linux')).toBe(1);
    expect(firstDayOfWeekForSystem('fi-FI', { LC_TIME: '!!!' }, 'linux')).toBe(1);
  });

  it('ignores LC_TIME on non-Linux platforms', function () {
    expect(firstDayOfWeekForSystem('en-US', { LC_TIME: 'de_CH.UTF-8' }, 'darwin')).toBe(0);
    expect(firstDayOfWeekForSystem('en-US', { LC_TIME: 'de_CH.UTF-8' }, 'win32')).toBe(0);
  });
});
