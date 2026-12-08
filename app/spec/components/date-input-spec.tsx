import React from 'react';
import moment from 'moment';
import { render, fireEvent, cleanup } from '@testing-library/react';

import { DateUtils } from 'mailspring-exports';
import DateInput from '../../src/components/date-input';

describe('DateInput', function dateInput() {
  afterEach(cleanup);

  describe('onInputKeyDown', () => {
    it('should submit the input if Enter or Return pressed', () => {
      // fakeMoment satisfies both code paths that run during this test:
      //   1. onInputKeyDown calls futureDateFromString → passes result to onDateSubmitted
      //   2. React's controlled-input reconciliation detects the DOM value changed and
      //      calls onInputChange, which calls nextDate.clone() and nextDate.format(dateFormat)
      const fakeMoment = { clone: () => fakeMoment, format: () => 'formatted' };
      spyOn(DateUtils, 'futureDateFromString').andReturn(fakeMoment);

      ['Enter', 'Return'].forEach((key) => {
        const onDateSubmitted = jasmine.createSpy('onDateSubmitted');
        const { container } = render(
          <DateInput onDateSubmitted={onDateSubmitted} dateFormat="blah" />
        );
        const inputEl = container.querySelector('input') as HTMLInputElement;

        // Set the DOM input's value directly so onInputKeyDown sees value.length > 0,
        // then fire the keyDown event.
        inputEl.value = 'tomorrow';
        fireEvent.keyDown(inputEl, { key });

        expect(onDateSubmitted).toHaveBeenCalledWith(fakeMoment, 'tomorrow');
      });
    });
  });

  describe('render', () => {
    const inputDate = moment(new Date(2026, 11, 7, 15, 4));

    it('shows the interpreted date with DateUtils.dateTimeString', () => {
      spyOn(DateUtils, 'dateTimeString').andReturn('formatted');
      const { container } = render(<DateInput initialTestState={{ inputDate }} />);
      const dateInterpretation = container.querySelector('.date-interpretation');
      expect(dateInterpretation.textContent).toEqual('formatted');
      expect(DateUtils.dateTimeString).toHaveBeenCalledWith(inputDate, { weekday: true });
    });

    it("shows it in a plugin's moment format when one is given", () => {
      const { container } = render(
        <DateInput dateFormat="YYYY-MM-DD" initialTestState={{ inputDate }} />
      );
      expect(container.querySelector('.date-interpretation').textContent).toEqual('2026-12-07');
    });

    it('should not render a date interpretation if no input date available', () => {
      const { container } = render(<DateInput initialTestState={{ inputDate: null }} />);
      // When inputDate is falsy the component renders an empty <span /> with no class.
      expect(container.querySelector('.date-interpretation')).toBe(null);
    });
  });
});
