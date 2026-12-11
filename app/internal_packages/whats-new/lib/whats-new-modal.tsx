import React from 'react';
import { shell } from 'electron';
import { localized, Actions } from 'mailspring-exports';
import { RetinaImg } from 'mailspring-component-kit';

export const LEARN_MORE_URL = 'https://www.getmailspring.com/mailspring-2.0';

interface Feature {
  id: string;
  icon: string;
  image: string;
  imageAlt: string;
  title: string;
  body: string;
  points: string[];
}

function features(): Feature[] {
  return [
    {
      id: 'calendar',
      icon: 'ic-calendar-month.png',
      image: 'mailspring://whats-new/assets/calendar.webp',
      imageAlt: localized('The Mailspring calendar showing a week of events'),
      title: localized('First-class calendar and contacts support'),
      body: localized(
        'Calendar and Contacts now sit in the new rail on the left, one click away from your inbox.'
      ),
      points: [
        localized(
          'Day, week and month views. Drag an event to reschedule it, and answer invitations in place.'
        ),
        localized(
          'Google, Office 365, Outlook.com, iCloud, Fastmail and any CalDAV calendar, side by side.'
        ),
        localized('Browse, search and edit your address books from Google and any CardDAV server.'),
        localized(
          'An agenda side panel allows you to explore your calendar while reading your email.'
        ),
      ],
    },
    {
      id: 'views',
      icon: 'plugins.png',
      image: 'mailspring://whats-new/assets/views.webp',
      imageAlt: localized('A Board View sorting threads into To do, Waiting and Done'),
      title: localized('Views reshape Mailspring around your work'),
      body: localized(
        'Describe what you want, like an order tracker, a queue of support tickets, or a sidebar that pulls data from your internal CRM, and Mailspring builds it.'
      ),
      points: [
        localized(
          "Mailspring's AI works with you to add your View to the app. Only emails you drag into the chat are shared."
        ),
        localized(
          'Once built, Views can leverage local AI to extract and structure data from your mailbox.'
        ),
        localized('Pin your favorites to the left rail and share them with your team as a link.'),
      ],
    },
  ];
}

interface WhatsNewModalState {
  // 0 is the welcome page; 1…n are the features.
  step: number;
  direction: 'forward' | 'back';
}

export class WhatsNewModal extends React.Component<Record<string, never>, WhatsNewModalState> {
  static displayName = 'WhatsNewModal';

  state: WhatsNewModalState = { step: 0, direction: 'forward' };

  _features = features();
  _primary = React.createRef<HTMLButtonElement>();

  componentDidUpdate(prevProps: unknown, prevState: WhatsNewModalState) {
    if (prevState.step !== this.state.step) this._primary.current?.focus();
  }

  _goTo = (step: number) => {
    const clamped = Math.max(0, Math.min(this._features.length, step));
    if (clamped === this.state.step) return;
    this.setState({ step: clamped, direction: clamped > this.state.step ? 'forward' : 'back' });
  };

  _onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    const rtl = document.documentElement.dir === 'rtl' || document.body.dir === 'rtl';
    const forward = (event.key === 'ArrowRight') !== rtl;
    // The welcome page asks before it moves on, so the arrows only page through the features.
    if (this.state.step === 0) return;
    if (!forward && this.state.step === 1) return;
    event.preventDefault();
    this._goTo(this.state.step + (forward ? 1 : -1));
  };

  _close = () => Actions.closeModal();

  _openViews = () => {
    this._close();
    AppEnv.commands.dispatch('views:show-home');
  };

  _renderWelcome() {
    return (
      <div className="whats-new-page whats-new-welcome">
        <div className="whats-new-welcome-hero">
          <RetinaImg
            className="whats-new-app-icon"
            name="mailspring.png"
            mode={RetinaImg.Mode.ContentPreserve}
            draggable={false}
          />
          <h1 id="whats-new-title">{localized('Welcome to Mailspring 2')}</h1>
          <p className="whats-new-lead">
            {localized(
              'Our biggest update yet: your calendar and contacts now live right beside your mail, and Views reshape the app around your work.'
            )}
          </p>
        </div>
        <div className="whats-new-actions">
          <button className="btn btn-large" onClick={this._close}>
            {localized('Not now')}
          </button>
          <button
            ref={this._primary}
            tabIndex={0}
            className="btn btn-large btn-emphasis"
            onClick={() => this._goTo(1)}
          >
            {localized("Explore what's new")}
          </button>
        </div>
      </div>
    );
  }

  _renderFeature(feature: Feature, idx: number) {
    const isLast = idx === this._features.length - 1;
    return (
      <div className={`whats-new-page whats-new-feature whats-new-${feature.id}`}>
        <div className="whats-new-media">
          <img src={feature.image} alt={feature.imageAlt} draggable={false} />
        </div>
        <div className="whats-new-copy">
          <div className="whats-new-eyebrow">
            <RetinaImg name={feature.icon} mode={RetinaImg.Mode.ContentIsMask} />
            {localized('New in Mailspring 2')}
          </div>
          <h2 id="whats-new-title">{feature.title}</h2>
          <p>{feature.body}</p>
          <ul className="whats-new-points">
            {feature.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
        <div className="whats-new-footer">
          <button className="whats-new-link" onClick={() => shell.openExternal(LEARN_MORE_URL)}>
            {localized('Learn more')}
          </button>
          {this._renderDots()}
          <div className="whats-new-footer-buttons">
            {isLast ? (
              <>
                <button className="btn" onClick={this._close}>
                  {localized('Done')}
                </button>
                <button
                  ref={this._primary}
                  tabIndex={0}
                  className="btn btn-emphasis"
                  onClick={this._openViews}
                >
                  {localized('Try Views')}
                </button>
              </>
            ) : (
              <button
                ref={this._primary}
                tabIndex={0}
                className="btn btn-emphasis"
                onClick={() => this._goTo(idx + 2)}
              >
                {localized('Next')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  _renderDots() {
    const { step } = this.state;
    return (
      <div className="whats-new-dots">
        {this._features.map((f, idx) => (
          <button
            key={f.id}
            className={`whats-new-dot ${step === idx + 1 ? 'active' : ''}`}
            aria-label={f.title}
            aria-current={step === idx + 1 ? 'step' : undefined}
            onClick={() => this._goTo(idx + 1)}
          />
        ))}
      </div>
    );
  }

  render() {
    const { step, direction } = this.state;
    return (
      <div
        className="whats-new"
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        onKeyDown={this._onKeyDown}
      >
        <div key={step} className={`whats-new-slide ${direction}`}>
          {step === 0
            ? this._renderWelcome()
            : this._renderFeature(this._features[step - 1], step - 1)}
        </div>
        <button
          className="whats-new-close"
          aria-label={localized('Close')}
          title={localized('Close')}
          onClick={this._close}
        />
      </div>
    );
  }
}
