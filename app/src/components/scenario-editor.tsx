import React from 'react';
import { Comparator, Template, invalidReasonFor } from './scenario-editor-models';
import ScenarioEditorRow from './scenario-editor-row';
import { SettingsAddRow } from './settings-group';

type ScenarioEditorProps = {
  instances: any[];
  onChange: (...args: any[]) => any;
  templates: Template[];
  /** The last row, which adds an instance, such as Add Condition. */
  addLabel: string;
  removeLabel: string;
  /** Rows whose warning is hidden: the one being edited, rows added here until focus first
   * leaves them, and any the caller starts quiet, such as a new item's. */
  quietRows: ReadonlySet<number>;
  onQuietRowsChange: (quietRows: Set<number>) => void;
};

/** Each row's warning about a value that can't work, or null, as it is for a quiet row. */
export function valueWarnings(
  instances: any[],
  templates: Template[],
  quietRows: ReadonlySet<number>
) {
  return instances.map(
    (instance, idx) =>
      (!quietRows.has(idx) && invalidReasonFor(instance, templates)?.message) || null
  );
}

/**
The ScenarioEditor takes an array of ScenarioTemplate objects which define the
scenario value space. Each ScenarioTemplate defines a `key` and it's valid
`comparators` and `values`. The ScenarioEditor gives the user the option to
create and combine instances of different templates to create a scenario.

For example:

  Scenario Space:
   - ScenarioFactory("user-name", "The name of the user")
      + valueType: String
      + comparators: "contains", "starts with", etc.
    - SecnarioFactor("profession", "The profession of the user")
      + valueType: Enum
      + comparators: 'is'

  Scenario Value:
    [{
      'key': 'user-name'
      'comparator': 'contains'
      'value': 'Ben'
    },{
      'key': 'profession'
      'comparator': 'is'
      'value': 'Engineer'
    }]
*/

export default class ScenarioEditor extends React.Component<ScenarioEditorProps> {
  static displayName = 'ScenarioEditor';

  static Template = Template;
  static Comparator = Comparator;

  _performChange(block) {
    const instances = JSON.parse(JSON.stringify(this.props.instances));
    block(instances);
    this.props.onChange(instances);
  }

  _onRemoveRule = (idx) => {
    this._performChange((instances) => {
      if (instances.length > 1) {
        instances.splice(idx, 1);
      }
    });
  };

  _onInsertRule = () => {
    const index = this.props.instances.length;
    this._performChange((instances) => {
      instances.push(this.props.templates[0].createDefaultInstance());
    });
    this.props.onQuietRowsChange(new Set(this.props.quietRows).add(index));
  };

  _onRowFocusIn = (idx: number) => {
    if (this.props.quietRows.has(idx)) return;
    this.props.onQuietRowsChange(new Set(this.props.quietRows).add(idx));
  };

  _onRowFocusOut = (idx: number) => {
    if (!this.props.quietRows.has(idx)) return;
    const quietRows = new Set(this.props.quietRows);
    quietRows.delete(idx);
    this.props.onQuietRowsChange(quietRows);
  };

  _onChangeRowValue = (newInstance, idx) => {
    this._performChange((instances) => {
      instances[idx] = newInstance;
    });
  };

  /** Rows for a `SettingsGroup`, ending in one that adds another. */
  render() {
    const { instances } = this.props;
    const warnings = valueWarnings(instances, this.props.templates, this.props.quietRows);
    return (
      <>
        {instances.map((instance, idx) => (
          <ScenarioEditorRow
            key={idx}
            instance={instance}
            warning={warnings[idx]}
            removable={instances.length > 1}
            removeLabel={this.props.removeLabel}
            templates={this.props.templates}
            onRemove={() => this._onRemoveRule(idx)}
            onFocusIn={() => this._onRowFocusIn(idx)}
            onFocusOut={() => this._onRowFocusOut(idx)}
            onChange={(updatedInstance) => this._onChangeRowValue(updatedInstance, idx)}
          />
        ))}
        <SettingsAddRow label={this.props.addLabel} onClick={this._onInsertRule} />
      </>
    );
  }
}
