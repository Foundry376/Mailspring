import React from 'react';
import classnames from 'classnames';
import { localized } from 'mailspring-exports';
import { RovingTabIndexToolbar } from 'mailspring-component-kit';
import Templates from './templates';

const StyleTile = ({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => {
  const choose = () => !active && onClick();
  return (
    <div
      className={classnames('signature-style', { active })}
      role="button"
      tabIndex={-1}
      aria-pressed={active}
      aria-label={label}
      onClick={choose}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          choose();
        }
      }}
    >
      <span className="signature-style-frame">
        <span className="signature-style-picture">{children}</span>
      </span>
    </div>
  );
};

/** A tile for each template, drawn with the signature's details, then Raw HTML. */
export default class SignatureTemplatePicker extends React.Component<{
  resolvedData: any;
  onChange: (e: { target: { id: string; value: string } }) => void;
}> {
  _choose(value: string) {
    this.props.onChange({ target: { id: 'templateName', value } });
  }

  render() {
    let { resolvedData } = this.props;

    const { name, email, title } = resolvedData;
    if (!name && !email && !title) {
      resolvedData = {
        ...resolvedData,
        name: localized('Your name'),
        email: 'you@domain.com',
        title: localized('Job Title'),
      };
    }
    return (
      <RovingTabIndexToolbar label={localized('Style')} className="signature-styles">
        {Templates.map((t, idx) => (
          <StyleTile
            key={t.name}
            label={localized('Style %@', idx + 1)}
            active={t.name === resolvedData.templateName}
            onClick={() => this._choose(t.name)}
          >
            <span className="signature-style-drawing">{t(resolvedData)}</span>
          </StyleTile>
        ))}
        {/* Raw HTML is saved as no template. */}
        <StyleTile
          label={localized('Raw HTML')}
          active={!resolvedData.templateName}
          onClick={() => this._choose('')}
        >
          {localized('Raw HTML')}
        </StyleTile>
      </RovingTabIndexToolbar>
    );
  }
}
