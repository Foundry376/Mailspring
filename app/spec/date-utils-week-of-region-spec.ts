import { firstDayOfWeekInRegion } from '../src/date-utils';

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
