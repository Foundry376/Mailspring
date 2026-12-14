import { localized, React } from 'mailspring-exports';
import * as OnboardingActions from './onboarding-actions';
import {
  FRAME_WIDTH,
  IMAGE_HEIGHT,
  TourImage,
  TourWindow,
  WELCOME_CAMERA,
  handOffFromWelcome,
} from './tour-frame';
import { WELCOME_CALENDAR_CENTER, WELCOME_ICON_SHEET, WelcomeIcons } from './background-icons';

// The drawn calendar's size, to match the icons from the sheet.
const CALENDAR_SIZE = 33;

// The icons spring out from behind the middle of the window.
const ORIGIN = {
  x: FRAME_WIDTH / 2,
  y: WELCOME_CAMERA.y + (IMAGE_HEIGHT * WELCOME_CAMERA.scale) / 2,
};

// A month calendar like the rail's, in the art's stroke.
const CalendarIcon = () => (
  <svg width="100%" height="100%" viewBox="0 0 48 46" aria-hidden="true">
    <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="7" width="42" height="36" rx="3" />
      <path d="M3 16h42M14 3v8M34 3v8" />
    </g>
    <g fill="currentColor">
      {[0, 1, 2].map((row) =>
        [0, 1, 2, 3].map((col) => (
          <rect
            key={`${row}-${col}`}
            x={10 + col * 8}
            y={21 + row * 7}
            width="4"
            height="4"
            rx="1"
          />
        ))
      )}
    </g>
  </svg>
);

interface Sprite {
  key: string;
  center: { x: number; y: number };
  width: number;
  height: number;
  content: React.ReactNode;
}

const Sprites: Sprite[] = [
  ...WelcomeIcons.map(([x, y, w, h, cx, cy, scale]) => ({
    key: `${x}-${cx}-${cy}`,
    center: { x: cx, y: cy },
    width: w * scale,
    height: h * scale,
    content: (
      <div
        className="welcome-icon-art"
        style={{
          backgroundSize: `${WELCOME_ICON_SHEET.width * scale}px ${WELCOME_ICON_SHEET.height * scale}px`,
          backgroundPosition: `${-x * scale}px ${-y * scale}px`,
        }}
      />
    ),
  })),
  {
    key: 'calendar',
    center: WELCOME_CALENDAR_CENTER,
    width: CALENDAR_SIZE,
    height: (CALENDAR_SIZE * 46) / 48,
    content: <CalendarIcon />,
  },
];

/**
 * The welcome page's icons and title, on the desktop around the window. The tutorial shows them
 * too as it opens, so it can fade them out as it slides into its own layout.
 */
export const WelcomeDesktop = ({ sprung, leaving }: { sprung: boolean; leaving?: boolean }) => (
  <div className={`welcome-desktop ${leaving ? 'leaving' : ''}`}>
    {Sprites.map((s, i) => (
      <div
        key={s.key}
        className="welcome-icon"
        style={{
          left: s.center.x - s.width / 2,
          top: s.center.y - s.height / 2,
          width: s.width,
          height: s.height,
          transitionDelay: `${(i % 4) * 70}ms`,
          ...(sprung
            ? {}
            : {
                opacity: 0,
                transform: `translate(${ORIGIN.x - s.center.x}px, ${
                  ORIGIN.y - s.center.y
                }px) scale(0.4)`,
              }),
        }}
      >
        {s.content}
      </div>
    ))}
    <h1 className="welcome-title">{localized('Welcome to Mailspring')}</h1>
  </div>
);

export default class WelcomePage extends React.Component<
  Record<string, unknown>,
  { appeared: boolean; sprung: boolean; windowShown: boolean }
> {
  static displayName = 'WelcomePage';

  _timers: NodeJS.Timeout[] = [];

  state = { appeared: false, sprung: false, windowShown: false };

  componentDidMount() {
    // The icons spring out from the middle of the desktop, then the window rises over it.
    this._timers = [
      setTimeout(() => this.setState({ sprung: true }), 150),
      setTimeout(() => this.setState({ appeared: true }), 300),
      setTimeout(() => this.setState({ windowShown: true }), 550),
    ];
  }

  componentWillUnmount() {
    this._timers.forEach(clearTimeout);
  }

  _onContinue = () => {
    handOffFromWelcome();
    OnboardingActions.moveToPage('tutorial');
  };

  render() {
    const { appeared, sprung, windowShown } = this.state;

    return (
      <div className={`page tutorial welcome appeared-${appeared}`}>
        <div className="tour-frame">
          <WelcomeDesktop sprung={sprung} />
          <div className={`welcome-window ${windowShown ? 'visible' : ''}`}>
            <TourWindow
              images={[TourImage.mail]}
              visible={TourImage.mail}
              camera={WELCOME_CAMERA}
            />
          </div>
        </div>
        <div className="footer">
          <button className="btn btn-large btn-next" onClick={this._onContinue}>
            {localized('Get Started')}
          </button>
        </div>
      </div>
    );
  }
}
