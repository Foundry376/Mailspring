import React from 'react';
import ReactDOM from 'react-dom';
import moment, { Moment } from 'moment-timezone';
import classnames from 'classnames';
import { TabGroupContext } from 'mailspring-component-kit';
import { DateUtils } from 'mailspring-exports';
import withSmallMeridiem from './small-meridiem';

require('moment-round'); // overrides moment

const INTERVAL: [any, string] = [15, 'minutes'];

type TimePickerProps = {
  value?: number;
  onChange?: (ms: number) => void;
  /** The start an end field follows: its list begins there, the arrow keys stop there, and a
   * time typed before it is the next day's. */
  relativeTo?: number;
  /** The IANA zone the time is shown and typed in; the machine's own when omitted. */
  timeZone?: string;
};
type TimePickerState = {
  rawText: any;
  /** Whether the list of times shows: while the field has focus, until Enter picks one. */
  optionsOpen: boolean;
};

export default class TimePicker extends React.Component<TimePickerProps, TimePickerState> {
  static displayName = 'TimePicker';

  static contextType = TabGroupContext;
  context!: React.ContextType<typeof TabGroupContext>;

  static defaultProps = {
    value: moment().valueOf(),
    onChange: () => {},
  };

  _scrollToValueOnUpdate = false;
  // The text last emitted. Enter commits it and then moves focus, and the blur that follows comes
  // before the parent's batched update reaches props.value, so it would emit the same time again.
  _emittedText: string | null = null;

  constructor(props) {
    super(props);
    this.state = {
      optionsOpen: false,
      rawText: this._valToTimeString(props.value),
    };
  }

  componentDidMount() {
    this._scrollToValue();
  }

  componentDidUpdate(prevProps: TimePickerProps) {
    if (prevProps.value !== this.props.value || prevProps.timeZone !== this.props.timeZone) {
      this.setState({ rawText: this._valToTimeString(this.props.value) });
    }
    if (this._scrollToValueOnUpdate) {
      this._scrollToValue();
    }
  }

  _moment(ms: number): Moment {
    return this.props.timeZone ? moment.tz(ms, this.props.timeZone) : moment(ms);
  }

  _valToTimeString(value: number) {
    return this._moment(value).format(DateUtils.tightTimeFormat());
  }

  _onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this._onArrow(event.key);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this._onArrow(event.key);
    } else if (event.key === 'Enter') {
      // Committed here, not only on blur: the event panel has no TabGroup to move focus on, so
      // the list closes here too.
      this._saveIfValid(this.state.rawText);
      this.setState({ optionsOpen: false });
      this.context?.shiftFocus(1);
    }
  };

  _onArrow(key) {
    let newT = this._moment(this.props.value);
    newT = newT.round(...INTERVAL);
    if (key === 'ArrowUp') {
      newT = newT.subtract(...INTERVAL);
    } else if (key === 'ArrowDown') {
      newT = newT.add(...INTERVAL);
    }
    if (this._moment(this.props.value).day() !== newT.day()) {
      return;
    }
    // A typed end before the start is read as the next day's; a step down never means that.
    if (this.props.relativeTo && newT.valueOf() <= this.props.relativeTo) {
      return;
    }
    this._scrollToValueOnUpdate = true;
    this.setState({ optionsOpen: true });
    this.props.onChange(newT.valueOf());
  }

  _onFocus = () => {
    this.setState({ optionsOpen: true });
    this._scrollToValueOnUpdate = true;
    const el = ReactDOM.findDOMNode(this.refs.input) as HTMLInputElement;
    el.setSelectionRange(0, el.value.length);
  };

  _onBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    this.setState({ optionsOpen: false });
    if (
      event.relatedTarget &&
      Array.from((event.relatedTarget as Element).classList).includes('time-options')
    ) {
      return;
    }
    this._saveIfValid(this.state.rawText);
  };

  _onRawTextChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    this._emittedText = null;
    this.setState({ rawText: event.target.value, optionsOpen: true });
  };

  _saveIfValid(rawText = '') {
    // Compare the rendered text, not the parsed instant: re-parsing an ambiguous fall-back
    // wall clock re-resolves it to the earlier offset.
    if (
      rawText.trim() === this._valToTimeString(this.props.value) ||
      rawText === this._emittedText
    ) {
      return;
    }
    const parsedMoment = this._parse(rawText);
    if (parsedMoment) {
      let hour = parsedMoment.hour();
      if (this._shouldAddTwelve(rawText) && hour < 12) {
        hour += 12;
      }
      // 'h:ma' has no date tokens, so only the time of day is taken from the text.
      const typed = this._moment(this.props.value).set({
        hour,
        minute: parsedMoment.minute(),
        second: 0,
        millisecond: 0,
      });
      // An end field reads a time before its start as the next day's ("1:00 AM" after a 10 PM
      // start). The day is added on the field's clock, so the wall clock survives a DST change.
      if (this.props.relativeTo && typed.valueOf() < this.props.relativeTo) {
        typed.add(1, 'day');
      }
      const next = typed.valueOf();
      if (next !== this.props.value) {
        this._emittedText = rawText;
        this.props.onChange(next);
        return;
      }
    }
    // Nothing was emitted, so props.value will not change and componentDidUpdate will not
    // re-derive the text. Put the field back on the time it is meant to be showing.
    this.setState({ rawText: this._valToTimeString(this.props.value) });
  }

  // Locale-aware am/pm parsing, with the meridiem after the time or before it ("오후 3:30"). moment's
  // forgiving parse stops at the first time it reads, so a digit left over ("10:15 PM1:00 AM")
  // makes the entry invalid. Words are not: some locales write them around the time ("15:30 Auer").
  _parse(rawText: string): Moment | null {
    const parsed = moment(rawText, ['h:ma', 'ah:m']);
    const leftover = parsed.parsingFlags().unusedInput.some((s) => /\p{Nd}/u.test(s));
    return parsed.isValid() && !leftover ? parsed : null;
  }

  // localeTimeFormat uses h for a 12-hour clock and H for a 24-hour one. Test the hour token
  // rather than the meridiem: lb writes "H:mm [Auer]" and si writes "a h:mm".
  _usesTwelveHourClock() {
    return /h/.test(DateUtils.localeTimeFormat());
  }

  /*
   * If you're going to punch only "2" into the time field, you probably
   * mean 2pm instead of 2am. The regex explicitly checks for only digits
   * (no meridiem indicators) and very basic use cases.
   */
  _shouldAddTwelve(rawText) {
    if (!this._usesTwelveHourClock()) {
      return false;
    }
    const simpleDigitMatch = rawText.match(/^(\d{1,2})(:\d{1,2})?$/);
    if (simpleDigitMatch && simpleDigitMatch.length > 0) {
      const hr = parseInt(simpleDigitMatch[1], 10);
      if (hr >= 1 && hr <= 7) {
        return true;
      }
    }
    return false;
  }

  // Puts the option for the current time second in the list, so it sits just under the field
  // with one earlier option above it to show the list scrolls both ways.
  _scrollToValue() {
    this._scrollToValueOnUpdate = false;
    const el = ReactDOM.findDOMNode(this) as HTMLElement;
    const target = el.querySelector('.scroll-target') as HTMLElement;
    const scrollWrap = el.querySelector('.time-options');
    if (target && scrollWrap) {
      scrollWrap.scrollTop = target.offsetTop - target.offsetHeight;
    }
  }

  _onSelectOption(val) {
    this.props.onChange(val);
  }

  _renderTimeOptions() {
    if (!this.state.optionsOpen) {
      return false;
    }

    const enteredMoment = this._moment(this.props.value);

    // The selected option, or the next one when the time is between options.
    const scrollTargetMoment = enteredMoment.clone();
    scrollTargetMoment.ceil(...INTERVAL);

    let startVal = this._moment(this.props.value).startOf('day').valueOf();
    startVal = Math.max(startVal, this.props.relativeTo || 0);

    const startMoment = this._moment(startVal);
    if (this.props.relativeTo) {
      startMoment.ceil(...INTERVAL).add(...INTERVAL);
    }
    const endMoment = this._moment(startVal).endOf('day');
    const opts = [];

    const relStart = moment(this.props.relativeTo);
    const timeIter = startMoment.clone();
    while (timeIter.isSameOrBefore(endMoment)) {
      const val = timeIter.valueOf();
      const className = classnames({
        option: true,
        selected: timeIter.isSame(enteredMoment),
        'scroll-target': timeIter.isSame(scrollTargetMoment),
      });

      let relTxt: React.ReactElement | null = null;
      if (this.props.relativeTo) {
        relTxt = (
          <span className="rel-text">
            {DateUtils.formatDuration(timeIter.diff(relStart, 'seconds'))}
          </span>
        );
      }

      opts.push(
        <div className={className} key={val} onMouseDown={() => this._onSelectOption(val)}>
          <span>{withSmallMeridiem(timeIter.format(DateUtils.tightTimeFormat()))}</span>
          {relTxt}
        </div>
      );
      timeIter.add(...INTERVAL);
    }

    const className = classnames({
      'time-options': true,
      'relative-to': this.props.relativeTo,
    });

    return (
      <div className={className} tabIndex={-1}>
        {opts}
      </div>
    );
  }

  render() {
    const className = classnames({
      'time-picker': true,
      'no-select-end': true,
      invalid: !this._parse(this.state.rawText),
    });
    return (
      <div className="time-picker-wrap">
        <input
          className={className}
          type="text"
          ref="input"
          value={this.state.rawText}
          onChange={this._onRawTextChange}
          onKeyDown={this._onKeyDown}
          onFocus={this._onFocus}
          onBlur={this._onBlur}
        />
        {this._renderTimeOptions()}
      </div>
    );
  }
}
