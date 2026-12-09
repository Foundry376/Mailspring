import React from 'react';
import { ipcRenderer, shell } from 'electron';
import { localized, Actions } from 'mailspring-exports';
import { RetinaImg } from 'mailspring-component-kit';

export const LEARN_MORE_URL = 'https://www.getmailspring.com/mailspring-2.0';

interface Feature {
  id: string;
  icon: string;
  teaser: string;
  teaserDetail: string;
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
      teaser: localized('Calendar & Contacts'),
      teaserDetail: localized('One click from your inbox'),
      image: 'mailspring://whats-new/assets/calendar.webp',
      imageAlt: localized('The Mailspring calendar showing a week of events'),
      title: localized('Your calendar and contacts, built in'),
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
      ],
    },
    {
      id: 'views',
      icon: 'plugins.png',
      teaser: localized('Views'),
      teaserDetail: localized('Your mail, shaped around your work'),
      image: 'mailspring://whats-new/assets/views.webp',
      imageAlt: localized('A Board View sorting threads into To do, Waiting and Done'),
      title: localized('Views: the perfect view for your work'),
      body: localized(
        'Describe what you want, like a package tracker or a board of what needs a reply, and Mailspring builds it from the mail on your computer.'
      ),
      points: [
        localized('Finished Views run on your computer, each one in a sealed sandbox.'),
        localized('A local AI model reads your messages only when you allow it.'),
        localized('Pin your favorites to the rail, and share them with your team as a link.'),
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

  _openCalendar = () => {
    this._close();
    ipcRenderer.send('command', 'application:show-calendar');
  };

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
              'Our biggest update yet. Your calendar and contacts now live right beside your mail, and Views reshape your inbox around the way you work.'
            )}
          </p>
        </div>
        <ul className="whats-new-teasers">
          {this._features.map((f, idx) => (
            <li key={f.id}>
              <button className="whats-new-teaser" onClick={() => this._goTo(idx + 1)}>
                <span className="whats-new-teaser-icon">
                  <RetinaImg name={f.icon} mode={RetinaImg.Mode.ContentIsMask} />
                </span>
                <span className="whats-new-teaser-text">
                  <span className="whats-new-teaser-title">{f.teaser}</span>
                  <span className="whats-new-teaser-detail">{f.teaserDetail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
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
              <>
                <button className="btn" onClick={this._openCalendar}>
                  {localized('Open Calendar')}
                </button>
                <button
                  ref={this._primary}
                  tabIndex={0}
                  className="btn btn-emphasis"
                  onClick={() => this._goTo(idx + 2)}
                >
                  {localized('Next')}
                </button>
              </>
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
