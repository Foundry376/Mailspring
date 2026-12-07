import moment from 'moment';
import { snoozedUntilMessage } from '../lib/snooze-utils';

describe('snoozedUntilMessage', function () {
  const until = new Date(new Date().getFullYear(), 11, 7, 15, 4);

  it('is "Snoozed" alone without a date', function () {
    expect(snoozedUntilMessage(null)).toBe('Snoozed');
  });

  // The popover passes the UTC string it stores; the mail label passes the Date metadata reads back.
  it('reads the stored string and the Date alike', function () {
    expect(snoozedUntilMessage(moment(until).utc().format())).toBe('Snoozed Dec 7, 3:04 PM');
    expect(snoozedUntilMessage(until)).toBe('Snoozed Dec 7, 3:04 PM');
  });
});
