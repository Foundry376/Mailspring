import React from 'react';
import Rx, { Disposable } from 'rx-lite';

import { localized } from '../intl';
import { Template } from './scenario-editor-models';
import { SettingsRemoveButton, SettingsRow } from './settings-group';
import { TextSelect } from './text-select';

const SOURCE_SELECT_NULL = 'NULL';

interface Item {
  value: string;
  name: string;
}
type SourceSelectProps = {
  value?: string;
  placeholder?: string;
  onChange: (...args: any[]) => any;
  options: Rx.Observable<Item[]> | Item[];
};
type SourceSelectState = {
  options: Item[];
};

class SourceSelect extends React.Component<SourceSelectProps, SourceSelectState> {
  static displayName = 'SourceSelect';

  _subscription?: Disposable;

  constructor(props) {
    super(props);
    this.state = {
      options: [],
    };
  }

  componentDidMount() {
    this._setupValuesSubscription();
  }

  componentDidUpdate(prevProps: SourceSelectProps) {
    if (prevProps.options !== this.props.options) {
      this._setupValuesSubscription();
    }
  }

  componentWillUnmount() {
    if (this._subscription) {
      this._subscription.dispose();
    }
    this._subscription = null;
  }

  _setupValuesSubscription(props = this.props) {
    if (this._subscription) {
      this._subscription.dispose();
    }
    this._subscription = null;
    if (props.options instanceof (Rx.Observable as any)) {
      this._subscription = (props.options as Rx.Observable<Item[]>).subscribe((options) =>
        this.setState({ options })
      );
    } else {
      this.setState({ options: props.options as Item[] });
    }
  }

  _onChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value === SOURCE_SELECT_NULL ? null : event.target.value;
    const option = this.state.options.find((o) => o.value === value);
    this.props.onChange({
      target: {
        value,
        name: option ? option.name : undefined,
      },
    });
  };

  render() {
    // The React <select> component won't select the correct option if the value
    // is null or undefined - it just leaves the selection whatever it was in the
    // previous render. To work around this, we coerce null/undefined to SOURCE_SELECT_NULL.

    return (
      <TextSelect
        className={this.props.value ? undefined : 'placeholder'}
        value={this.props.value || SOURCE_SELECT_NULL}
        onChange={this._onChange}
      >
        {/* The select sizes to its choice, so an empty one would show nothing to click. */}
        <option key={SOURCE_SELECT_NULL} value={SOURCE_SELECT_NULL} hidden>
          {this.props.placeholder || localized('Choose')}
        </option>
        {this.state.options.map(({ value, name }) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </TextSelect>
    );
  }
}

interface ScenarioEditorRowValue {
  templateKey: string;
  comparatorKey: string;
  value: string;
  valueName?: string;
}

interface ScenarioEditorRowProps {
  instance: ScenarioEditorRowValue;
  warning?: string;
  removable: boolean;
  removeLabel: string;
  templates: Template[];
  onChange: (item: ScenarioEditorRowValue) => void;
  onRemove: () => void;
  /** Focus moved into the row, or between its own fields. */
  onFocusIn: () => void;
  /** Focus left the row, not just moved between its own fields. */
  onFocusOut: () => void;
}
export default class ScenarioEditorRow extends React.Component<ScenarioEditorRowProps> {
  static displayName = 'ScenarioEditorRow';

  _onBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) this.props.onFocusOut();
  };

  _onChangeValue = (event: { target: { value: string; name?: string } }) => {
    const instance = JSON.parse(JSON.stringify(this.props.instance));
    instance.value = event.target.value;
    // Enum options (folders, labels) are keyed by ids that can change on the server,
    // so the human-readable name is kept as a fallback for resolving the value later.
    // A DOM <input> reports `name` as "" rather than undefined, so test for content.
    if (event.target.name) {
      instance.valueName = event.target.name;
    } else {
      delete instance.valueName;
    }
    this.props.onChange(instance);
  };

  _onChangeComparator = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const instance = JSON.parse(JSON.stringify(this.props.instance));
    instance.comparatorKey = event.target.value;
    this.props.onChange(instance);
  };

  _onChangeTemplate = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const instance = JSON.parse(JSON.stringify(this.props.instance));
    const oldTemplate = this.props.templates.find((t) => t.key === instance.templateKey);
    const newTemplate = this.props.templates.find((t) => t.key === event.target.value);
    // Typed text means nothing to a menu, nor a menu's choice to a text field.
    if (oldTemplate?.type !== newTemplate.type) {
      delete instance.value;
      delete instance.valueName;
    }
    this.props.onChange(newTemplate.coerceInstance(instance));
  };

  _renderTemplateSelect() {
    const options = this.props.templates.map(({ key, name }) => (
      <option value={key} key={key}>
        {name}
      </option>
    ));
    return (
      <TextSelect value={this.props.instance.templateKey} onChange={this._onChangeTemplate}>
        {options}
      </TextSelect>
    );
  }

  _renderComparator(template: Template) {
    const options = Object.keys(template.comparators).map((key) => (
      <option key={key} value={key}>
        {template.comparators[key].name}
      </option>
    ));
    if (options.length === 0) {
      return false;
    }
    return (
      <TextSelect value={this.props.instance.comparatorKey} onChange={this._onChangeComparator}>
        {options}
      </TextSelect>
    );
  }

  _renderValue(template: Template) {
    if (template.type === Template.Type.Enum) {
      return (
        <SourceSelect
          value={this.props.instance.value}
          placeholder={template.placeholder}
          onChange={this._onChangeValue}
          options={template.values}
        />
      );
    }

    if (template.type === Template.Type.String || template.type === Template.Type.InputString) {
      return (
        <input
          className="text-field"
          placeholder={template.placeholder}
          value={this.props.instance.value || ''}
          onChange={this._onChangeValue}
        />
      );
    }
    return false;
  }

  render() {
    const template = this.props.templates.find((t) => t.key === this.props.instance.templateKey);
    if (!template) {
      return (
        <SettingsRow>
          Could not find template for instance key: {this.props.instance.templateKey}
        </SettingsRow>
      );
    }
    const { warning } = this.props;
    return (
      <SettingsRow
        onFocus={this.props.onFocusIn}
        onBlur={this._onBlur}
        hint={warning && { type: 'warning', message: warning }}
      >
        {/* Takes the focus a menu choice leaves, so choosing doesn't count as leaving the row. */}
        <span className="scenario-editor-fields" tabIndex={-1}>
          {this._renderTemplateSelect()}
          {this._renderComparator(template)}
          {template.valueLabel && (
            <span className="scenario-editor-value-label">{template.valueLabel}</span>
          )}
          {this._renderValue(template)}
        </span>
        {this.props.removable && (
          <SettingsRemoveButton label={this.props.removeLabel} onClick={this.props.onRemove} />
        )}
      </SettingsRow>
    );
  }
}
