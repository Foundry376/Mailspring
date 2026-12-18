import React from 'react';
import moment from 'moment';
import 'moment/locale/de';
import 'moment/locale/ja';
import 'moment/locale/ko';
import 'moment/locale/lb';
import 'moment/locale/si';
import 'moment/locale/zh-tw';
import { render, fireEvent, cleanup } from '@testing-library/react';

import TimePicker from '../../src/components/time-picker';
import { use24HourClock } from '../fixtures/use-24-hour-clock';
import { useLanguage, resetLanguage } from '../fixtures/use-language';

// Requiring a locale file makes it the current one, so put the suite back where it was.
moment.locale('en');

// Clear of the 2026-03-08 transition, so a failed day assertion is a date bug, not a DST one.
const EVENT_DAY = '2026-03-10';
const VALUE = moment(`${EVENT_DAY} 15:00`, 'YYYY-MM-DD HH:mm').valueOf();

// The second 1:30 AM of a fall-back day, in the America/Chicago zone scripts/test.js pins.
// Re-parsing this field's own rendered text resolves the ambiguity to the earlier offset.
const REPEATED_HOUR_VALUE = Date.UTC(2026, 10, 1, 7, 30);

// An hour <= 7, so a 24-hour rendering of it ("05:30") is what _shouldAddTwelve reads as pm.
const MORNING_VALUE = moment(`${EVENT_DAY} 05:30`, 'YYYY-MM-DD HH:mm').valueOf();

describe('TimePicker', function timePicker() {
  afterEach(cleanup);

  function renderPicker(value = VALUE) {
    const onChange = jasmine.createSpy('onChange');
    const { container } = render(<TimePicker value={value} onChange={onChange} />);
    return { onChange, container, input: container.querySelector('input') as HTMLInputElement };
  }

  function lastEmitted(onChange: jasmine.Spy) {
    return moment(onChange.mostRecentCall.args[0]);
  }

  it('keeps the edited day when a new time is typed', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '4:30pm' } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalled();
    expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 16:30`);
  });

  it('keeps the edited day when a bare hour is typed and read as pm', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '4' } });
    fireEvent.blur(input);

    expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 16:00`);
  });

  // 1 through 7 are read as afternoon; 8 and later are taken as typed, so a morning meeting
  // does not need a meridiem. 0 is the one hour nobody writes to mean the afternoon.
  it('promotes a bare hour from one to seven only', () => {
    const typeBareHour = (hour: string) => {
      const { onChange, input } = renderPicker();
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: hour } });
      fireEvent.blur(input);
      return lastEmitted(onChange).format('HH:mm');
    };

    expect(typeBareHour('0')).toBe('00:00');
    expect(typeBareHour('1')).toBe('13:00');
    expect(typeBareHour('7')).toBe('19:00');
    expect(typeBareHour('8')).toBe('08:00');
    expect(typeBareHour('12')).toBe('12:00');
  });

  it('stays silent when the field is focused and blurred with no edit', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
  });

  it('stays silent on the repeated hour of a fall-back day', () => {
    const { onChange, input } = renderPicker(REPEATED_HOUR_VALUE);

    fireEvent.focus(input);
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
  });

  it('restores the canonical text when a typed time resolves to the value it already had', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe(moment(VALUE).format('h:mmA'));
  });

  it('puts the field back on its value when the text cannot be parsed', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe(moment(VALUE).format('h:mmA'));
  });

  it('refuses text with more than one time in it', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '10:15 PM1:00 AM' } });
    expect(input.classList.contains('invalid')).toBe(true);
    fireEvent.blur(input);

    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe(moment(VALUE).format('h:mmA'));
  });

  it('accepts a time with spaces around it', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: ' 4:30 pm ' } });
    fireEvent.blur(input);

    expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 16:30`);
  });

  it('commits the typed time on Enter', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '4:30pm' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 16:30`);
  });

  it('closes its list of times on Enter, where nothing moves focus on, and opens it to typing', () => {
    const { container, input } = renderPicker();
    const listed = () => !!container.querySelector('.time-options');

    fireEvent.focus(input);
    expect(listed()).toBe(true);
    fireEvent.change(input, { target: { value: '4:30pm' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(listed()).toBe(false);

    fireEvent.change(input, { target: { value: '5pm' } });
    expect(listed()).toBe(true);
  });

  it('commits a time once when Enter moves focus before the new value arrives', () => {
    const { onChange, input } = renderPicker();

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '4:30pm' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);

    expect(onChange.callCount).toBe(1);
  });

  describe('as an end field', () => {
    const at = (day: string, time: string) =>
      moment(`${day} ${time}`, 'YYYY-MM-DD HH:mm').valueOf();
    const typeEnd = (start: number, end: number, text: string, timeZone?: string) => {
      const onChange = jasmine.createSpy('onChange');
      const { container } = render(
        <TimePicker value={end} relativeTo={start} timeZone={timeZone} onChange={onChange} />
      );
      const input = container.querySelector('input');
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: text } });
      fireEvent.blur(input);
      return onChange.mostRecentCall.args[0];
    };

    it('reads a time before the start as the next day’s', () => {
      const end = typeEnd(at(EVENT_DAY, '22:00'), at(EVENT_DAY, '23:00'), '1:00am');
      expect(moment(end).format('YYYY-MM-DD HH:mm')).toBe('2026-03-11 01:00');
    });

    it('leaves a time after the start on its day', () => {
      const end = typeEnd(at(EVENT_DAY, '10:00'), at(EVENT_DAY, '11:00'), '11:30am');
      expect(moment(end).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 11:30`);
    });

    it('keeps the wall clock when the next day is across a DST change', () => {
      // Sunday 2026-03-08 springs forward at 2 AM, so 3 AM that day is 23 hours after Saturday's.
      const end = typeEnd(at('2026-03-07', '23:00'), at('2026-03-07', '23:30'), '3:00am');
      expect(moment(end).format('YYYY-MM-DD HH:mm')).toBe('2026-03-08 03:00');
    });

    it('adds the day in the zone the field shows', () => {
      // 10 PM to 11 PM in Los Angeles, which is midnight to 1 AM in Chicago.
      const start = Date.UTC(2026, 5, 23, 5);
      const end = typeEnd(start, Date.UTC(2026, 5, 23, 6), '1:00am', 'America/Los_Angeles');
      expect(end).toBe(Date.UTC(2026, 5, 23, 8));
    });
  });

  it('emits milliseconds from the arrow keys', () => {
    const { onChange, input } = renderPicker();

    fireEvent.keyDown(input, { key: 'ArrowDown' });

    expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 15:15`);
  });

  it('stops the arrow keys at the start an end field follows', () => {
    const start = moment(`${EVENT_DAY} 10:15`, 'YYYY-MM-DD HH:mm').valueOf();
    const end = moment(`${EVENT_DAY} 10:30`, 'YYYY-MM-DD HH:mm').valueOf();
    const onChange = jasmine.createSpy('onChange');
    const { container } = render(<TimePicker value={end} relativeTo={start} onChange={onChange} />);

    fireEvent.keyDown(container.querySelector('input'), { key: 'ArrowUp' });

    expect(onChange).not.toHaveBeenCalled();
  });

  // date-utils.ts runs moment.locale(navigator.language) at startup, and "Use 24-hour clock"
  // starts on in a 24-hour locale, so a German or Japanese user's field renders and accepts
  // 24-hour text.
  describe('in a 24-hour locale', () => {
    beforeEach(() => useLanguage('de'));
    afterEach(resetLanguage);

    it('stays silent when the field is focused and blurred with no edit', () => {
      const { onChange, input } = renderPicker(MORNING_VALUE);

      fireEvent.focus(input);
      fireEvent.blur(input);

      expect(input.value).toBe('05:30');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('reads a typed HH:mm as the hour that was typed', () => {
      const { onChange, input } = renderPicker();

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '06:30' } });
      fireEvent.blur(input);

      expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 06:30`);
    });

    it('reads a bare hour as the hour that was typed', () => {
      const { onChange, input } = renderPicker();

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '5' } });
      fireEvent.blur(input);

      expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 05:00`);
    });
  });

  // A meridiem test would get both of these wrong: lb is 24-hour but its LT carries a
  // bracketed "Auer", and si's LT, on a 12-hour clock, has a lowercase marker. Electron has no
  // Intl data for lb, so its clock is set by hand.
  describe('picking the clock a locale uses', () => {
    afterEach(resetLanguage);

    const typeBareFive = () => {
      const { onChange, input } = renderPicker();
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '5' } });
      fireEvent.blur(input);
      return lastEmitted(onChange).format('HH:mm');
    };

    it('accepts the words a locale writes around the time', () => {
      use24HourClock(true);
      useLanguage('lb');
      const { onChange, input } = renderPicker();

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '16:30 Auer' } });
      fireEvent.blur(input);

      expect(lastEmitted(onChange).format('HH:mm')).toBe('16:30');
    });

    it('reads a meridiem typed before the time', () => {
      const typeAndRead = (language: string, text: string) => {
        useLanguage(language);
        const { onChange, input } = renderPicker();
        fireEvent.focus(input);
        fireEvent.change(input, { target: { value: text } });
        fireEvent.blur(input);
        return lastEmitted(onChange).format('HH:mm');
      };
      expect(typeAndRead('ko', '오후 4:30')).toBe('16:30');
      expect(typeAndRead('zh-TW', '下午4:30')).toBe('16:30');
    });

    it('reads a 24-hour clock from the hour token, not a bracketed word', () => {
      use24HourClock(true);
      useLanguage('lb');
      expect(typeBareFive()).toBe('05:00');
    });

    it('reads a 12-hour clock from the hour token, not a lowercase marker', () => {
      use24HourClock(false);
      useLanguage('si');
      expect(typeBareFive()).toBe('17:00');
    });
  });

  describe('with Use 24-hour clock off, in a 24-hour locale', () => {
    beforeEach(() => use24HourClock(false));
    afterEach(resetLanguage);

    it('reads back an edit of the 12-hour text it shows', () => {
      useLanguage('ja');
      const { onChange, input } = renderPicker(
        moment(`${EVENT_DAY} 17:30`, 'YYYY-MM-DD HH:mm').valueOf()
      );
      expect(input.value).toBe('5:30午後');

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: input.value.replace('5:30', '6:30') } });
      fireEvent.blur(input);

      expect(lastEmitted(onChange).format('HH:mm')).toBe('18:30');
    });

    it('reads a bare hour as pm, as in a 12-hour locale', () => {
      useLanguage('de');
      const { onChange, input } = renderPicker();

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '5' } });
      fireEvent.blur(input);

      expect(lastEmitted(onChange).format('HH:mm')).toBe('17:00');
    });
  });

  describe('with Use 24-hour clock on, in a 12-hour locale', function () {
    beforeEach(() => use24HourClock(true));

    it('shows the time and the dropdown on a 24-hour clock', () => {
      const { input, container } = renderPicker();
      expect(input.value).toBe('15:00');
      fireEvent.focus(input);
      const options = Array.from(container.querySelectorAll('.time-options .option')).map(
        (o) => o.textContent
      );
      expect(options).toContain('15:00');
    });

    it('reads a bare hour as the hour that was typed', () => {
      const { onChange, input } = renderPicker();
      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '2' } });
      fireEvent.blur(input);
      expect(lastEmitted(onChange).format('HH:mm')).toBe('02:00');
    });
  });

  describe('in a zone other than the machine’s', () => {
    // 3 PM in Chicago on EVENT_DAY is 1 PM in Los Angeles.
    const renderInLosAngeles = () => {
      const onChange = jasmine.createSpy('onChange');
      const { container } = render(
        <TimePicker value={VALUE} timeZone="America/Los_Angeles" onChange={onChange} />
      );
      return { onChange, container, input: container.querySelector('input') as HTMLInputElement };
    };

    it('shows the wall clock of that zone', () => {
      const { input } = renderInLosAngeles();
      expect(input.value).toBe('1:00PM');
    });

    it('reads a typed time as that zone’s', () => {
      const { onChange, input } = renderInLosAngeles();

      fireEvent.focus(input);
      fireEvent.change(input, { target: { value: '2:00 pm' } });
      fireEvent.blur(input);

      expect(onChange.mostRecentCall.args[0]).toBe(Date.UTC(2026, 2, 10, 21, 0));
    });

    it('lists the times of that zone’s day', () => {
      const { onChange, input, container } = renderInLosAngeles();

      fireEvent.focus(input);
      fireEvent.mouseDown(container.querySelector('.time-options .option') as HTMLElement);

      expect(onChange.mostRecentCall.args[0]).toBe(Date.UTC(2026, 2, 10, 7, 0));
    });
  });

  it('emits milliseconds from the dropdown', () => {
    const { onChange, input, container } = renderPicker();

    fireEvent.focus(input);
    fireEvent.mouseDown(container.querySelector('.time-options .option') as HTMLElement);

    expect(lastEmitted(onChange).format('YYYY-MM-DD HH:mm')).toBe(`${EVENT_DAY} 00:00`);
  });
});
