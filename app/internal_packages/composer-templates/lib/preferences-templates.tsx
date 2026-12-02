import fs from 'fs';
import React from 'react';
import ReactDOM from 'react-dom';
import {
  ComposerEditor,
  ComposerSupport,
  SettingsAddRow,
  SettingsBackLink,
  SettingsGroup,
  SettingsLinkRow,
  SettingsRow,
  TextField,
} from 'mailspring-component-kit';
import { Actions, localized, localizedReactFragment } from 'mailspring-exports';
import { Value } from 'slate';

import { confirm } from '../../preferences/lib/tabs/confirm';
import TemplateStore, { TemplateItem } from './template-store';
import { parseTemplate, stringifyTemplate } from './template-file';

const {
  Conversion: { convertFromHTML, convertToHTML },
} = ComposerSupport;

class TemplateEditor extends React.Component<
  { template: TemplateItem },
  { editorState: Value; subject: string }
> {
  _composer: ComposerEditor;

  constructor(props) {
    super(props);
    const { subject, body } = parseTemplate(fs.readFileSync(props.template.path).toString());
    this.state = { editorState: convertFromHTML(body), subject };
  }

  _save({ subject = this.state.subject, editorState = this.state.editorState } = {}) {
    fs.writeFileSync(
      this.props.template.path,
      stringifyTemplate({ subject, body: convertToHTML(editorState) })
    );
  }

  // Keeps the saved name, which changes once the store has renamed the file, so a name the store
  // refuses doesn't stay in the field.
  _onRename = (newName: string) => {
    const { name } = this.props.template;
    Actions.renameTemplate(name, newName);
    return name;
  };

  _onSubjectSaved = (subject: string) => {
    this._save({ subject });
    this.setState({ subject });
  };

  _onFocusEditor = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === ReactDOM.findDOMNode(this._composer)) {
      this._composer.focusEndAbsolute();
    }
  };

  render() {
    const { template } = this.props;
    const { editorState, subject } = this.state;

    return (
      <>
        <SettingsGroup>
          <SettingsRow label={localized('Name')}>
            <TextField
              aria-label={localized('Name')}
              value={template.name}
              placeholder={localized('Name')}
              onSave={this._onRename}
              saveOnUnmount
            />
          </SettingsRow>
          <SettingsRow label={localized('Subject')}>
            <TextField
              aria-label={localized('Subject')}
              value={subject}
              placeholder={localized('Optional')}
              onSave={this._onSubjectSaved}
              saveOnUnmount
            />
          </SettingsRow>
        </SettingsGroup>
        <SettingsGroup
          footnote={
            <>
              {localized(
                'The subject is filled into your draft when you use the template. Leave it blank to keep the subject you already have.'
              )}{' '}
              {localizedReactFragment(
                'Changes are saved automatically. View the %@ for tips and tricks.',
                <a href="https://getmailspring.com/docs/reply-faster-with-email-templates">
                  {localized('Templates Guide')}
                </a>
              )}
            </>
          }
        >
          <div className="template-body" onClick={this._onFocusEditor}>
            <ComposerEditor
              ref={(c) => (this._composer = c)}
              value={editorState}
              propsForPlugins={{ inTemplateEditor: true }}
              onChange={(change) => this.setState({ editorState: change.value })}
              onBlur={() => this._save()}
            />
          </div>
        </SettingsGroup>
      </>
    );
  }
}

interface PreferencesTemplatesState {
  templates: TemplateItem[];
  /** The template whose page is open; the list shows when there's none. */
  selected: TemplateItem | null;
}

export default class PreferencesTemplates extends React.Component<
  Record<string, unknown>,
  PreferencesTemplatesState
> {
  static displayName = 'PreferencesTemplates';

  state: PreferencesTemplatesState = { templates: TemplateStore.items(), selected: null };

  unsubscribers: Array<() => void>;

  componentDidMount() {
    this.unsubscribers = [
      TemplateStore.listen(this._onTemplatesChanged),
      // Choosing Templates in the sidebar again goes back to the list.
      Actions.switchPreferencesTab.listen((tabId: string) => {
        if (tabId === 'Templates') this.setState({ selected: null });
      }),
    ];
  }

  componentDidUpdate(prevProps, prevState: PreferencesTemplatesState) {
    if (!prevState.selected !== !this.state.selected) {
      const page = ReactDOM.findDOMNode(this) as HTMLElement;
      page.closest('.scroll-region-content').scrollTop = 0;
      page.querySelector('button')?.focus();
    }
  }

  componentWillUnmount() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  // The store renames a template in place, so the open one is found by its new name.
  _onTemplatesChanged = () => {
    const templates = TemplateStore.items();
    this.setState(({ selected }) => ({
      templates,
      selected: selected && (templates.find((t) => t.name === selected.name) || null),
    }));
  };

  _onAdd = () => {
    TemplateStore.saveNewTemplate(
      localized('Untitled'),
      { subject: '', body: localized('Insert content here!') },
      (template) => this.setState({ selected: template })
    );
  };

  _onDelete = () => {
    const confirmed = confirm({
      message: localized('Delete Template?'),
      detail: localized('The template and its file will be permanently deleted.'),
      action: localized('Delete'),
    });
    if (confirmed) {
      Actions.deleteTemplate(this.state.selected.name);
      this.setState({ selected: null });
    }
  };

  _onShowFolder = () => {
    require('@electron/remote').shell.showItemInFolder(TemplateStore.directory());
  };

  render() {
    const { templates, selected } = this.state;

    return (
      <div className="preferences-templates-container">
        {selected ? (
          <>
            <SettingsBackLink
              label={localized('Templates')}
              onClick={() => this.setState({ selected: null })}
            />
            <TemplateEditor template={selected} />
            <button className="btn template-delete" onClick={this._onDelete}>
              {localized('Delete Template...')}
            </button>
          </>
        ) : (
          <SettingsGroup
            heading={localized('My Templates')}
            footnote={<a onClick={this._onShowFolder}>{localized('Show Templates Folder...')}</a>}
          >
            {templates.map((template) => (
              <SettingsLinkRow
                key={template.id}
                label={template.name}
                onClick={() => this.setState({ selected: template })}
              />
            ))}
            <SettingsAddRow label={localized('Add Template')} onClick={this._onAdd} />
          </SettingsGroup>
        )}
      </div>
    );
  }
}
