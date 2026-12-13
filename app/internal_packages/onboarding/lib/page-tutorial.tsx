import { localized, React } from 'mailspring-exports';
import * as OnboardingActions from './onboarding-actions';

interface Step {
  id: string;
  title: string;
  image: string;
  description: string;
  /** Where the dot sits on app-screenshot@2x.webp, as a percentage of its width and height. */
  xDot: number;
  yDot: number;
}

// The magnifier draws app-screenshot@2x.webp (2880x1760) at half its pixel size, so it's sharp
// on 2x displays. This size against the thumbnail's sets the zoom.
const SCREENSHOT_WIDTH = 1440;
const SCREENSHOT_HEIGHT = 880;
// Matches .screenshot and .overlay.expanded in onboarding.less.
const THUMBNAIL_WIDTH = 520;
const MAGNIFIER_SIZE = 146;
const EXPANDED_SIZE = 150;

const Steps: Step[] = [
  {
    id: 'views',
    title: localized('Mail that fits your work'),
    image: 'feature-views@2x.png',
    description: localized(
      'Describe a new way to see your mail, like a package tracker or a chart of your receipts, and Mailspring builds it as a View. Views run privately on your computer.'
    ),
    xDot: 1.6,
    yDot: 27.0,
  },
  {
    id: 'calendar',
    title: localized('Your calendar, built in'),
    image: 'feature-calendar@2x.png',
    description: localized(
      "See every account's calendars side by side. Create events, drag to reschedule and answer invitations without leaving Mailspring. Your contacts sync too."
    ),
    xDot: 1.6,
    yDot: 11.6,
  },
  {
    id: 'activity',
    title: localized('Track opens and clicks'),
    image: 'feature-activity@2x.png',
    description: localized(
      'With activity tracking, you’ll know as soon as someone reads your message. Sending to a group? Mailspring shows you which recipients opened your email so you can follow up with precision.'
    ),
    xDot: 70.2,
    yDot: 72.1,
  },
  {
    id: 'people',
    title: localized('Compose with context'),
    image: 'feature-people@2x.png',
    description: localized(
      'Mailspring shows you everything about your contacts right inside your inbox. See LinkedIn profiles, Twitter bios, message history, and more.'
    ),
    xDot: 90.6,
    yDot: 17.8,
  },
  {
    id: 'snooze',
    title: localized('Send on your own schedule'),
    image: 'feature-snooze@2x.png',
    description: localized(
      'Snooze emails to return at any time that suits you. Schedule messages to send at the ideal time. Mailspring makes it easy to control the fabric of spacetime!'
    ),
    xDot: 79.8,
    yDot: 2.6,
  },
];

/** The background-position that centers the magnifier on a dot, given in percent. */
function magnifierPosition(dotPercent: number, imageSize: number) {
  const dot = (dotPercent / 100) * imageSize;
  return ((dot - MAGNIFIER_SIZE / 2) / (imageSize - MAGNIFIER_SIZE)) * 100;
}

/** Keeps an expanded magnifier inside the screenshot, so dots on the rail aren't cut off. */
function expandedLeft(xDot: number) {
  const x = (xDot / 100) * THUMBNAIL_WIDTH;
  const half = EXPANDED_SIZE / 2;
  return `${Math.min(Math.max(x, half), THUMBNAIL_WIDTH - half)}px`;
}

interface TutorialPageState {
  appeared: boolean;
  current: number;
  /** The ids of every step shown so far, which draw their dots as visited. */
  seen: string[];
}

export default class TutorialPage extends React.Component<
  Record<string, unknown>,
  TutorialPageState
> {
  static displayName = 'TutorialPage';

  _timer: NodeJS.Timeout;

  constructor(props) {
    super(props);

    this.state = {
      appeared: false,
      current: 0,
      seen: [Steps[0].id],
    };
  }

  componentDidMount() {
    this._timer = setTimeout(() => {
      this.setState({ appeared: true });
    }, 200);
  }

  componentWillUnmount() {
    clearTimeout(this._timer);
  }

  _showStep = (index: number) => {
    const { id } = Steps[index];
    this.setState(({ seen }) => ({
      current: index,
      seen: seen.includes(id) ? seen : [...seen, id],
    }));
  };

  _onBack = () => {
    if (this.state.current === 0) {
      OnboardingActions.moveToPreviousPage();
    } else {
      this._showStep(this.state.current - 1);
    }
  };

  _onNext = () => {
    if (this.state.current === Steps.length - 1) {
      OnboardingActions.moveToPage('authenticate');
    } else {
      this._showStep(this.state.current + 1);
    }
  };

  render() {
    const { seen, appeared } = this.state;
    const current = Steps[this.state.current];

    return (
      <div className={`page tutorial appeared-${appeared}`}>
        <div className="tutorial-container">
          <div className="left">
            <div className="screenshot">
              {Steps.map((step, index) => (
                <div
                  key={step.id}
                  className={`overlay ${seen.includes(step.id) ? 'seen' : ''} ${
                    current === step ? 'expanded' : ''
                  }`}
                  style={{
                    left: current === step ? expandedLeft(step.xDot) : `${step.xDot}%`,
                    top: `${step.yDot}%`,
                  }}
                  onMouseEnter={() => this._showStep(index)}
                >
                  <div
                    className="overlay-content"
                    style={{
                      backgroundSize: `${SCREENSHOT_WIDTH}px ${SCREENSHOT_HEIGHT}px`,
                      backgroundPosition: `${magnifierPosition(
                        step.xDot,
                        SCREENSHOT_WIDTH
                      )}% ${magnifierPosition(step.yDot, SCREENSHOT_HEIGHT)}%`,
                    }}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="right">
            <img
              src={`mailspring://onboarding/assets/${current.image}`}
              style={{ zoom: 0.5, margin: 'auto' }}
              alt=""
            />
            <h2>{current.title}</h2>
            <p>{current.description}</p>
          </div>
        </div>
        <div className="footer">
          <button key="prev" className="btn btn-large btn-prev" onClick={this._onBack}>
            {localized('Back')}
          </button>
          <button key="next" className="btn btn-large btn-next" onClick={this._onNext}>
            {this.state.current < Steps.length - 1 ? localized('Next') : localized('Get Started')}
          </button>
        </div>
      </div>
    );
  }
}
