import React from 'react';
import classnames from 'classnames';
import { localized } from 'mailspring-exports';
import { SVGIcons } from 'mailspring-component-kit';

interface Props {
  title: string;
  description: string;
  /** One .views-home-grid, laid out as a single row. */
  children: React.ReactNode;
}

interface State {
  atStart: boolean;
  atEnd: boolean;
}

/**
 * A titled row of cards that scrolls sideways. An edge fades while there are more cards past
 * it. The header's buttons are for mice that only scroll vertically.
 */
export class ScrollingSection extends React.Component<Props, State> {
  static displayName = 'ScrollingSection';

  _scroller = React.createRef<HTMLDivElement>();
  _resizeObserver: ResizeObserver = null;

  state: State = { atStart: true, atEnd: true };

  componentDidMount() {
    this._resizeObserver = new ResizeObserver(this._measure);
    this._resizeObserver.observe(this._scroller.current);
    this._measure();
  }

  componentWillUnmount() {
    this._resizeObserver.disconnect();
  }

  // scrollLeft is negative in right-to-left layouts, and fractional on scaled displays.
  _measure = () => {
    const el = this._scroller.current;
    if (!el) return;
    const scrolled = Math.abs(el.scrollLeft);
    const atStart = scrolled < 2;
    const atEnd = el.scrollWidth - el.clientWidth - scrolled < 2;
    if (atStart !== this.state.atStart || atEnd !== this.state.atEnd) {
      this.setState({ atStart, atEnd });
    }
  };

  // Moves by as many whole cards as are showing.
  _page = (direction: 1 | -1) => {
    const el = this._scroller.current;
    const [first, second] = Array.from(el.querySelectorAll<HTMLElement>('.views-home-card'));
    if (!second) return;
    const step = second.offsetLeft - first.offsetLeft;
    const cards = Math.max(1, Math.floor(el.clientWidth / Math.abs(step)));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: direction * cards * step, behavior: reduced ? 'auto' : 'smooth' });
  };

  render() {
    const { title, description, children } = this.props;
    const { atStart, atEnd } = this.state;
    return (
      <>
        <div className="views-home-section-header">
          <h2>{title}</h2>
          <span className="views-home-section-description">{description}</span>
          {!(atStart && atEnd) && (
            <div className="views-home-pager">
              <button
                className="btn views-home-icon-btn"
                aria-label={localized('Previous')}
                disabled={atStart}
                onClick={() => this._page(-1)}
              >
                <SVGIcons.ChevronLeft />
              </button>
              <button
                className="btn views-home-icon-btn"
                aria-label={localized('Next')}
                disabled={atEnd}
                onClick={() => this._page(1)}
              >
                <SVGIcons.ChevronRight />
              </button>
            </div>
          )}
        </div>
        <div
          ref={this._scroller}
          className={classnames('views-home-scroller', {
            'more-before': !atStart,
            'more-after': !atEnd,
          })}
          onScroll={this._measure}
        >
          {children}
        </div>
      </>
    );
  }
}
