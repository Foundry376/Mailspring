import React from 'react';
import { RetinaImg } from 'mailspring-component-kit';
import { localized } from 'mailspring-exports';
import { ADAPT_EMAILS_KEY } from './email-frame-styles-store';

interface SubjectLineIconsProps {
  canCollapse: boolean;
  hasCollapsedItems: boolean;

  onPrint: () => void;
  onPopIn: () => void;
  onPopOut: () => void;
  onToggleAllExpanded: () => void;
}

/** Shown only in dark themes, the only place the setting has an effect. */
class AdaptEmailsToggle extends React.Component<
  Record<string, never>,
  { adapt: boolean; themeIsDark: boolean }
> {
  _disposables: { dispose: () => void }[] = [];

  constructor(props: Record<string, never>) {
    super(props);
    this.state = this._getState();
  }

  componentDidMount() {
    const refresh = () => this.setState(this._getState());
    this._disposables = [
      AppEnv.config.onDidChange(ADAPT_EMAILS_KEY, refresh),
      AppEnv.themes.onDidChangeActiveThemes(refresh),
    ];
  }

  componentWillUnmount() {
    this._disposables.forEach((d) => d.dispose());
  }

  _getState = () => ({
    adapt: !!AppEnv.config.get(ADAPT_EMAILS_KEY),
    themeIsDark: AppEnv.themes.isActiveThemeDark(),
  });

  _onToggle = () => {
    AppEnv.config.set(ADAPT_EMAILS_KEY, !this.state.adapt);
  };

  render() {
    if (!this.state.themeIsDark) return null;
    const { adapt } = this.state;
    const title = adapt
      ? localized('Switch email view to light mode')
      : localized('Switch email view to dark mode');
    const imageName = adapt ? 'toolbar-bulb-on.png' : 'toolbar-bulb-off.png';

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={title}
        title={title}
        onClick={this._onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            this._onToggle();
          }
        }}
      >
        <RetinaImg
          name={imageName}
          mode={RetinaImg.Mode.ContentIsMask}
          style={{ width: 16, height: 16 }}
          aria-hidden="true"
        />
      </div>
    );
  }
}

export const SubjectLineIcons: React.FunctionComponent<SubjectLineIconsProps> = (props) => (
  <div className="message-icons-wrap">
    {props.canCollapse && (
      <div
        role="button"
        tabIndex={0}
        aria-label={props.hasCollapsedItems ? localized('Expand All') : localized('Collapse All')}
        title={props.hasCollapsedItems ? localized('Expand All') : localized('Collapse All')}
        onClick={props.onToggleAllExpanded}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            props.onToggleAllExpanded();
          }
        }}
      >
        <RetinaImg
          name={props.hasCollapsedItems ? 'expand.png' : 'collapse.png'}
          mode={RetinaImg.Mode.ContentIsMask}
          aria-hidden="true"
        />
      </div>
    )}
    <div
      role="button"
      tabIndex={0}
      aria-label={localized('Print Thread')}
      title={localized('Print Thread')}
      onClick={props.onPrint}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          props.onPrint();
        }
      }}
    >
      <RetinaImg name="print.png" mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />
    </div>
    <AdaptEmailsToggle />
    {AppEnv.isThreadWindow() ? (
      <div
        role="button"
        tabIndex={0}
        aria-label={localized('Pop thread in')}
        title={localized('Pop thread in')}
        onClick={props.onPopIn}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            props.onPopIn();
          }
        }}
      >
        <RetinaImg name="thread-popin.png" mode={RetinaImg.Mode.ContentIsMask} aria-hidden="true" />
      </div>
    ) : (
      <div
        role="button"
        tabIndex={0}
        aria-label={localized('Popout thread')}
        title={localized('Popout thread')}
        onClick={props.onPopOut}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            props.onPopOut();
          }
        }}
      >
        <RetinaImg
          name="thread-popout.png"
          mode={RetinaImg.Mode.ContentIsMask}
          aria-hidden="true"
        />
      </div>
    )}
  </div>
);
