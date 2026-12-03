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
import { Actions, localized, localizedReactFragment, WorkspaceStore } from 'mailspring-exports';
import { Value } from 'slate';

import { confirm } from '../../preferences/lib/tabs/confirm';
import TemplateStore, { TemplateItem } from './template-store';
import { parseTemplate, stringifyTemplate, ParsedTemplate } from './template-file';

const {
  Conversion: { convertFromHTML, convertToHTML },
} = ComposerSupport;

class TemplateEditor extends React.Component<
  {
    /** Null for a new template, which naming it creates. */
    template: TemplateItem | null;
    onCreate: (name: string, template: ParsedTemplate) => void;
  },
  { editorState: Value; subject: string }
> {
  _composer: ComposerEditor;
  _nameField = React.createRef<TextField>();
  _initialBody: string;

  constructor(props) {
    super(props);
    const { subject, body } = props.template
      ? parseTemplate(fs.readFileSync(props.template.path).toString())
      : { subject: '', body: localized('Insert content here!') };
    const editorState = convertFromHTML(body);
    this._initialBody = convertToHTML(editorState);
    this.state = { editorState, subject };
  }

  _name() {
    return this.props.template?.name ?? '';
  }

  focusName() {
    this._nameField.current?.focus();
  }

  /** Whether a new template has a subject or body that going back would lose. */
  hasChanges() {
    return !!this.state.subject || convertToHTML(this.state.editorState) !== this._initialBody;
  }

  // A new template is saved once it's named.
  _save(subject: string) {
    if (!this.props.template) return;
    const body = convertToHTML(this.state.editorState);
    fs.writeFileSync(this.props.template.path, stringifyTemplate({ subject, body }));
  }

  // Keeps the saved name, which changes once the store has renamed or created the file, so a name
  // the store refuses doesn't stay in the field.
  _onRename = (newName: string) => {
    const { template } = this.props;
    if (template) {
      Actions.renameTemplate(template.name, newName);
    } else {
      const { subject, editorState } = this.state;
      this.props.onCreate(newName, { subject, body: convertToHTML(editorState) });
    }
    return this._name();
  };

  _onSubjectSaved = (subject: string) => {
    this._save(subject);
    this.setState({ subject });
  };


  _onFocusEditor = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === ReactDOM.findDOMNode(this._composer)) {
      this._composer.focusEndAbsolute();
    }
  };

  render() {
    const { editorState, subject } = this.state;

    return (
      <>
        <SettingsGroup>
          <SettingsRow label={localized('Name')}>
            <TextField
              ref={this._nameField}
              aria-label={localized('Name')}
              value={this._name()}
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
              onBlur={() => this._save(this.state.subject)}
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
  /** A new template's page is open, and it hasn't been named yet. */
  adding: boolean;
}

const isPageOpen = ({ selected, adding }: PreferencesTemplatesState) => adding || !!selected;

export default class PreferencesTemplates extends React.Component<
  Record<string, unknown>,
  PreferencesTemplatesState
> {
  static displayName = 'PreferencesTemplates';

  state: PreferencesTemplatesState = {
    templates: TemplateStore.items(),
    selected: null,
    adding: false,
  };

  unsubscribers: Array<() => void>;
  _editor = React.createRef<TemplateEditor>();

  componentDidMount() {
    this.unsubscribers = [
      TemplateStore.listen(this._onTemplatesChanged),
      // Choosing Templates in the sidebar again goes back to the list.
      Actions.switchPreferencesTab.listen((tabId: string) => {
        if (tabId === 'Templates') this._onBack();
      }),
      // Asked before another Preferences page or section replaces this one.
      WorkspaceStore.setSectionLeaveGuard(this._mayDiscard),
    ];
  }

  componentDidUpdate(prevProps, prevState: PreferencesTemplatesState) {
    if (isPageOpen(prevState) !== isPageOpen(this.state)) {
      const page = ReactDOM.findDOMNode(this) as HTMLElement;
      page.closest('.scroll-region-content').scrollTop = 0;
      if (this.state.adding) this._editor.current.focusName();
      else page.querySelector('button')?.focus();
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

  // A new template you've changed is lost if you leave it before naming it.
  _mayDiscard = () => {
    if (!this.state.adding || !this._editor.current.hasChanges()) return true;
    const discard = confirm({
      message: localized('Discard this template?'),
      detail: localized('It needs a name to be saved.'),
      action: localized('Discard'),
    });
    if (!discard) this._editor.current.focusName();
    return discard;
  };

  _onBack = () => {
    if (this._mayDiscard()) this.setState({ selected: null, adding: false });
  };

  _onCreate = (name: string, template: ParsedTemplate) => {
    TemplateStore.saveNewTemplate(name, template, (created) =>
      // Not if you've gone back to the list since.
      this.setState(({ adding }) => (adding ? { selected: created, adding: false } : null))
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
        {isPageOpen(this.state) ? (
          <>
            <SettingsBackLink label={localized('Templates')} onClick={this._onBack} />
            <TemplateEditor ref={this._editor} template={selected} onCreate={this._onCreate} />
            {selected && (
              <button className="btn template-delete" onClick={this._onDelete}>
                {localized('Delete Template...')}
              </button>
            )}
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
            <SettingsAddRow
              label={localized('Add Template')}
              onClick={() => this.setState({ adding: true })}
            />
          </SettingsGroup>
        )}
      </div>
    );
  }
}
