import { localized, React } from 'mailspring-exports';
import * as OnboardingActions from './onboarding-actions';
import {
  CameraTarget,
  IMAGE_HEIGHT,
  IMAGE_WIDTH,
  Point,
  TourImage as Image,
  TourWindow,
  WELCOME_CAMERA,
  cameraFor,
  takeWelcomeHandoff,
  toFrame,
} from './tour-frame';
import { WelcomeDesktop } from './page-welcome';

// How long the artwork takes to slide up from the welcome page's layout. Matches @camera.
const INTRO_SLIDE_MS = 800;

/**
 * One moment of a step. A step plays its beats in order and holds on the last. The camera
 * shows the whole window on the desktop, or moves in on a region of it.
 */
interface Beat {
  image: string;
  camera: CameraTarget;
  /** Dims everything around the camera's region. */
  spotlight?: boolean;
  /** Keeps a strip of desktop past the window's nearest edge, rather than filling the frame. */
  desktop?: boolean;
  /** Replaces the zoom that would fit the region. */
  zoom?: number;
  /** Where the pointer is, if it's showing. */
  cursor?: Point;
  /** The pointer clicks as the beat starts. */
  click?: boolean;
  /** How long the beat lasts before the next one. */
  duration?: number;
}

interface Step {
  id: string;
  title: string;
  description: string;
  beats: Beat[];
}

const Rail = {
  calendar: { x: 0.0167, y: 0.1159 },
  views: { x: 0.0167, y: 0.2705 },
};
const OpenTracking = { x: 0.6028, y: 0.5716 };
const LinkTracking = { x: 0.6285, y: 0.5716 };
const Composer = { x: 0.4, y: 0.25, w: 0.42, h: 0.36 };

const Steps: Step[] = [
  {
    id: 'views',
    title: localized('Views, built around your work.'),
    description: localized(
      'Describe a plugin, like a package tracker, a CRM sidebar, or a chart of your receipts, and Mailspring builds it. Views run privately on your computer.'
    ),
    beats: [
      { image: Image.mail, camera: 'window', duration: 500 },
      { image: Image.mail, camera: 'window', cursor: { x: 0.45, y: 0.55 }, duration: 700 },
      { image: Image.mail, camera: 'window', cursor: Rail.views, duration: 1000 },
      { image: Image.views, camera: 'window', cursor: Rail.views, click: true },
    ],
  },
  {
    id: 'calendar',
    title: localized('Calendars and contacts beside your mail.'),
    description: localized(
      "See every account's calendars side by side. Create and edit events, drag to reschedule and answer invitations without leaving Mailspring."
    ),
    beats: [
      { image: Image.views, camera: 'window', cursor: Rail.views, duration: 500 },
      { image: Image.views, camera: 'window', cursor: Rail.calendar, duration: 900 },
      { image: Image.calendar, camera: 'window', cursor: Rail.calendar, click: true },
    ],
  },
  {
    id: 'activity',
    title: localized('Know what happens after you send.'),
    description: localized(
      'With activity tracking, you’ll know as soon as someone reads your message. Sending to a group? Mailspring shows you which recipients opened your email so you can follow up with precision.'
    ),
    beats: [
      { image: Image.tracking[0], camera: Composer, cursor: { x: 0.55, y: 0.45 }, duration: 800 },
      { image: Image.tracking[0], camera: Composer, cursor: OpenTracking, duration: 900 },
      {
        image: Image.tracking[1],
        camera: Composer,
        cursor: OpenTracking,
        click: true,
        duration: 600,
      },
      { image: Image.tracking[1], camera: Composer, cursor: LinkTracking, duration: 700 },
      {
        image: Image.tracking[2],
        camera: Composer,
        cursor: LinkTracking,
        click: true,
        duration: 1600,
      },
      { image: Image.receipt, camera: { x: 0.59, y: 0.6, w: 0.235, h: 0.12 }, spotlight: true },
    ],
  },
  {
    id: 'people',
    title: localized('Compose with context.'),
    description: localized(
      'Mailspring shows you everything about your contacts right inside your inbox. See LinkedIn profiles, Twitter bios, message history, and more.'
    ),
    beats: [
      {
        image: Image.mail,
        camera: { x: 0.81, y: 0.12, w: 0.19, h: 0.4 },
        spotlight: true,
        desktop: true,
        zoom: 1,
      },
    ],
  },
  {
    id: 'send-later',
    title: localized('Send on your own schedule.'),
    description: localized(
      'Snooze emails to return at any time that suits you. Schedule messages to send at the ideal time. Mailspring makes it easy to control the fabric of spacetime!'
    ),
    beats: [
      { image: Image.sendLater, camera: { x: 0.4, y: 0.31, w: 0.44, h: 0.42 }, spotlight: true },
    ],
  },
];

const Images = [...new Set(Steps.flatMap((s) => s.beats.map((b) => b.image)))];

const PointerIcon = () => (
  <svg width="22" height="28" viewBox="0 0 22 28" aria-hidden="true">
    <path
      d="M2 2 L2 23 L7.2 18.2 L10.6 26 L14 24.6 L10.7 17 L18 17 Z"
      fill="#111"
      stroke="#fff"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
  </svg>
);

interface TutorialPageState {
  appeared: boolean;
  /** Still in the welcome page's layout, before sliding into this one. */
  intro: boolean;
  /** The welcome page's icons and title, shown until they've faded out. */
  welcomeLayer: boolean;
  current: number;
  beat: number;
}

export default class TutorialPage extends React.Component<
  Record<string, unknown>,
  TutorialPageState
> {
  static displayName = 'TutorialPage';

  _appearTimer: NodeJS.Timeout;
  _introTimers: NodeJS.Timeout[] = [];
  _beatTimer: NodeJS.Timeout;

  _arriving = takeWelcomeHandoff();

  state: TutorialPageState = {
    appeared: false,
    intro: this._arriving,
    welcomeLayer: this._arriving,
    current: 0,
    beat: 0,
  };

  componentDidMount() {
    this._appearTimer = setTimeout(() => this.setState({ appeared: true }), 200);
    if (this.state.intro) {
      // Starts the slide on the next frame, so the welcome page's layout is painted first.
      this._introTimers = [
        setTimeout(() => this.setState({ intro: false }), 50),
        setTimeout(() => {
          this.setState({ welcomeLayer: false });
          this._scheduleBeat();
        }, 50 + INTRO_SLIDE_MS),
      ];
    } else {
      this._scheduleBeat();
    }
  }

  componentDidUpdate(prevProps, prevState: TutorialPageState) {
    if (prevState.current !== this.state.current || prevState.beat !== this.state.beat) {
      this._scheduleBeat();
    }
  }

  componentWillUnmount() {
    clearTimeout(this._appearTimer);
    this._introTimers.forEach(clearTimeout);
    clearTimeout(this._beatTimer);
  }

  _scheduleBeat() {
    clearTimeout(this._beatTimer);
    const { beats } = Steps[this.state.current];
    const { duration } = beats[this.state.beat];
    if (this.state.beat < beats.length - 1) {
      this._beatTimer = setTimeout(() => this.setState({ beat: this.state.beat + 1 }), duration);
    }
  }

  _showStep = (current: number) => {
    this._introTimers.forEach(clearTimeout);
    // Schedules the beat itself: showing the step that's already at its first beat, such as
    // the first step during the intro, changes no state for componentDidUpdate to see.
    this.setState({ current, beat: 0, intro: false, welcomeLayer: false }, () =>
      this._scheduleBeat()
    );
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

  _renderFrame() {
    const { current, beat: beatIndex } = this.state;
    const beat = Steps[current].beats[beatIndex];
    const camera = this.state.intro ? WELCOME_CAMERA : cameraFor(beat.camera, beat);
    const region = beat.camera === 'window' ? null : beat.camera;

    return (
      <div className="tour-frame">
        {this.state.welcomeLayer && <WelcomeDesktop sprung leaving={!this.state.intro} />}
        <TourWindow images={Images} visible={beat.image} camera={camera} />
        {region && (
          <div
            className={`tour-spotlight ${beat.spotlight ? 'visible' : ''}`}
            style={{
              ...toFrame(camera, region),
              width: region.w * IMAGE_WIDTH * camera.scale,
              height: region.h * IMAGE_HEIGHT * camera.scale,
            }}
          />
        )}
        <div
          className={`tour-cursor ${beat.cursor ? 'visible' : ''}`}
          style={beat.cursor ? toFrame(camera, beat.cursor) : undefined}
        >
          {beat.click && <div key={`${current}-${beatIndex}`} className="tour-click" />}
          <PointerIcon />
        </div>
        <div className="tour-steps">
          {Steps.map((s, i) => (
            <button
              key={s.id}
              className={i === current ? 'active' : ''}
              aria-label={s.title}
              aria-current={i === current ? 'step' : undefined}
              onClick={() => this._showStep(i)}
            />
          ))}
        </div>
      </div>
    );
  }

  render() {
    const { current, appeared, intro } = this.state;
    const step = Steps[current];

    return (
      <div className={`page tutorial appeared-${appeared} ${intro ? 'intro' : ''}`}>
        {this._renderFrame()}
        <div className="tour-text">
          <h2>{step.title}</h2>
          <p>{step.description}</p>
        </div>
        <div className="footer">
          <button key="prev" className="btn btn-large btn-prev" onClick={this._onBack}>
            {localized('Back')}
          </button>
          <button key="next" className="btn btn-large btn-next" onClick={this._onNext}>
            {current < Steps.length - 1 ? localized('Next') : localized('Get Started')}
          </button>
        </div>
      </div>
    );
  }
}
