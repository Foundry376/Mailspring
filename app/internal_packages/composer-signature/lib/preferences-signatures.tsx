import React from 'react';
import ReactDOM from 'react-dom';
import {
  localized,
  getCurrentLocale,
  AccountStore,
  SignatureStore,
  WorkspaceStore,
  Actions,
  FocusedPerspectiveStore,
  Utils,
  ISignatureSet,
  ISignature,
  IDefaultSignatures,
  InlineStyleTransformer,
  SanitizeTransformer,
} from 'mailspring-exports';
import {
  SettingsAddRow,
  SettingsBackLink,
  SettingsGroup,
  SettingsLinkRow,
  SettingsRow,
  TextField,
} from 'mailspring-component-kit';

import { confirm } from '../../preferences/lib/tabs/confirm';
import { ResolveSignatureData, RenderSignatureData, DataShape } from './constants';
import SignatureTemplatePicker from './signature-template-picker';
import SignaturePhotoPicker from './signature-photo-picker';
import Templates from './templates';

/** The addresses whose new messages start with the signature, chosen on their account pages. */
const addressesUsing = (signatureId: string, defaults: IDefaultSignatures) =>
  AccountStore.emailAddresses().filter((email) => defaults[email] === signatureId);

interface SignatureEditorProps {
  signature: ISignature;
  addresses: string[];
  onChange: (signature: ISignature) => void;
}

class SignatureEditor extends React.Component<SignatureEditorProps> {
  _nameField = React.createRef<TextField>();

  focusName() {
    this._nameField.current?.focus();
  }

  // A signature always has a name, so clearing it puts the old one back.
  _onTitleSaved = (title: string) => {
    const sig = this.props.signature;
    if (!title.trim()) return sig.title;
    this.props.onChange({ ...sig, title });
  };

  _onRawBodyChange = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    this._saveRawBody(event.target.value);
  };

  // The raw source field is a plain <textarea>, so pasting rich content would normally
  // insert only the text/plain flavor of the clipboard. When the clipboard also carries
  // HTML (eg: copying a signature out of a webmail client), insert the markup itself so
  // the user gets the formatting they copied rather than a wall of unstyled text.
  _onRawBodyPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const plain = event.clipboardData.getData('text/plain');

    // If the plain text flavor already looks like markup, the user is copying HTML
    // source (from an editor, view-source, another signature) and expects it verbatim.
    if (/<[a-z!/][\s\S]*>/i.test(plain)) {
      return;
    }

    // Sanitize with the same rules we apply to pasted content in the composer — this
    // strips scripts, event handlers and unsafe URI schemes before the markup can be
    // saved and rendered into the preview / composer.
    const html = SanitizeTransformer.runSync(event.clipboardData.getData('text/html')).trim();
    if (!html) {
      return;
    }

    event.preventDefault();

    const el = event.currentTarget;

    // Prefer execCommand so the paste joins the textarea's native undo stack. It emits
    // an `input` event, which React surfaces as our onChange handler.
    if (document.execCommand('insertText', false, html)) {
      return;
    }

    const { selectionStart, selectionEnd, value } = el;
    el.value = `${value.slice(0, selectionStart)}${html}${value.slice(selectionEnd)}`;
    el.selectionStart = el.selectionEnd = selectionStart + html.length;
    this._saveRawBody(el.value);
  };

  _saveRawBody = async (value: string) => {
    const sig = this.props.signature;
    let body = value;
    try {
      body = await InlineStyleTransformer.run(body);
    } catch (err) {
      //no-op
    }
    this.props.onChange({ ...sig, body });
  };

  _onDataFieldChange = (event: { target: { id: string; value: string } }) => {
    const { id, value } = event.target;
    const sig = this.props.signature;

    // If you have raw selected and are switching back to a template,
    // display a warning UNLESS the html is an unmodified template HTML
    if (id === 'templateName' && !sig.data.templateName && value) {
      const htmlMatchesATemplate = Templates.find(
        (t) => sig.body === RenderSignatureData({ ...sig.data, templateName: t.name })
      );
      if (!htmlMatchesATemplate) {
        const idx = require('@electron/remote').dialog.showMessageBoxSync({
          type: 'warning',
          buttons: [localized('Cancel'), localized('Continue')],
          message: localized('Revert custom HTML?'),
          detail: localized(
            "Switching back to a signature template will overwrite the custom HTML you've entered."
          ),
        });
        if (idx === 0) {
          return;
        }
      }
    }

    const data = { ...sig.data, [id]: value };
    const usesTemplate = data.templateName && Templates.find((t) => t.name === data.templateName);
    const body = usesTemplate ? RenderSignatureData(data) : sig.body;
    this.props.onChange({ ...sig, data, body });
  };

  render() {
    const { signature, addresses } = this.props;
    const data = signature.data || {};
    const resolvedData = ResolveSignatureData(data);

    return (
      <>
        <SettingsGroup>
          <SettingsRow label={localized('Name')}>
            <TextField
              ref={this._nameField}
              // The Information box has a Name too.
              aria-label={localized('Signature Name')}
              value={signature.title}
              placeholder={localized('Name')}
              onSave={this._onTitleSaved}
              saveOnUnmount
            />
          </SettingsRow>
          <SettingsRow label={localized('Default for')}>
            <span className="settings-row-value">
              {addresses.length ? addresses.join(', ') : localized('None')}
            </span>
          </SettingsRow>
        </SettingsGroup>

        <SettingsGroup>
          <SignatureTemplatePicker resolvedData={resolvedData} onChange={this._onDataFieldChange} />
          <div className="signature-preview">
            <span className="settings-tag signature-preview-tag" aria-hidden="true">
              {localized('Preview')}
            </span>
            <div dangerouslySetInnerHTML={{ __html: signature.body }} />
          </div>
        </SettingsGroup>

        {resolvedData.templateName ? (
          <SettingsGroup heading={localized('Information')}>
            {DataShape.map((item) => (
              <SettingsRow key={item.key} label={item.label}>
                {/* Saves as you type, so the preview keeps up. */}
                <input
                  className="text-field"
                  id={item.key}
                  aria-label={item.label}
                  placeholder={item.placeholder}
                  value={data[item.key] || ''}
                  onChange={this._onDataFieldChange}
                />
              </SettingsRow>
            ))}
            <SignaturePhotoPicker
              id={signature.id}
              data={data}
              resolvedURL={resolvedData.photoURL}
              onChange={this._onDataFieldChange}
            />
          </SettingsGroup>
        ) : (
          <SettingsGroup
            heading={localized('Raw Source')}
            footnote={localized(
              'Moving from another mail app? Select your existing signature in an email and copy-paste it into the box above.'
            )}
          >
            <textarea
              key={signature.id}
              className="signature-raw-html"
              aria-label={localized('Signature HTML')}
              spellCheck={false}
              onChange={this._onRawBodyChange}
              onPaste={this._onRawBodyPaste}
              defaultValue={signature.body || ''}
            />
          </SettingsGroup>
        )}
      </>
    );
  }
}

interface PreferencesSignaturesState {
  signatures: ISignatureSet;
  defaults: IDefaultSignatures;
  /** The signature whose page is open; the list shows when there's none. */
  openId: string | null;
  /** A new signature, held here with any changes until it's named. */
  newSignature: ISignature | null;
}

const openSignature = ({ signatures, openId, newSignature }: PreferencesSignaturesState) =>
  signatures[openId] || (newSignature?.id === openId ? newSignature : null);

export default class PreferencesSignatures extends React.Component<
  Record<string, unknown>,
  PreferencesSignaturesState
> {
  static displayName = 'PreferencesSignatures';

  state: PreferencesSignaturesState = {
    signatures: SignatureStore.getSignatures(),
    defaults: SignatureStore.getDefaults(),
    openId: null,
    newSignature: null,
  };

  unsubscribers: Array<() => void>;
  _editor = React.createRef<SignatureEditor>();
  // The new signature as Add made it, to tell whether it's been changed since.
  _added: ISignature | null = null;

  componentDidMount() {
    this.unsubscribers = [
      SignatureStore.listen(() =>
        this.setState({
          signatures: SignatureStore.getSignatures(),
          defaults: SignatureStore.getDefaults(),
        })
      ),
      // Choosing Signatures in the sidebar again goes back to the list.
      Actions.switchPreferencesTab.listen((tabId: string) => {
        if (tabId === 'Signatures') this._onBack();
      }),
      // Asked before another Preferences page or section replaces this one.
      WorkspaceStore.setSectionLeaveGuard(this._mayDiscard),
    ];
  }

  componentDidUpdate(prevProps, prevState: PreferencesSignaturesState) {
    if (!openSignature(prevState) !== !openSignature(this.state)) {
      const page = ReactDOM.findDOMNode(this) as HTMLElement;
      page.closest('.scroll-region-content').scrollTop = 0;
      if (this._isUnnamed()) this._editor.current.focusName();
      else page.querySelector('button')?.focus();
    }
  }

  componentWillUnmount() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  _isUnnamed() {
    const { newSignature, signatures } = this.state;
    return !!newSignature && !signatures[newSignature.id];
  }

  _close = () => {
    this.setState({ openId: null, newSignature: null });
  };

  // A new signature you've changed is lost if you leave it before naming it.
  _mayDiscard = () => {
    if (!this._isUnnamed() || this.state.newSignature === this._added) return true;
    const discard = confirm({
      message: localized('Discard this signature?'),
      detail: localized('It needs a name to be saved.'),
      action: localized('Discard'),
    });
    if (!discard) this._editor.current.focusName();
    return discard;
  };

  _onBack = () => {
    if (this._mayDiscard()) this._close();
  };

  // Saving waits for a new signature's name.
  _onChange = (signature: ISignature) => {
    if (signature.title || this.state.signatures[signature.id]) {
      Actions.upsertSignature(signature, signature.id);
    } else {
      this.setState({ newSignature: signature });
    }
  };

  _onAdd = () => {
    const activeIds = FocusedPerspectiveStore.current().accountIds || AccountStore.accountIds();
    const activeAccount = AccountStore.accountForId(activeIds[0]);
    const data = {
      title: '',
      templateName: Templates[0].name,
      name: activeAccount.name,
      email: activeAccount.emailAddress,
    };
    const id = Utils.generateTempId();
    this._added = { id, title: '', body: RenderSignatureData(data), data };
    this.setState({ openId: id, newSignature: this._added });
  };

  _onDelete = () => {
    const signature = this.state.signatures[this.state.openId];
    const addresses = addressesUsing(signature.id, this.state.defaults);
    if (addresses.length) {
      const confirmed = confirm({
        message: localized('Delete Signature?'),
        detail: localized(
          "It's the signature for %@. New messages from them will start without a signature.",
          new Intl.ListFormat(getCurrentLocale(), { type: 'conjunction' }).format(addresses)
        ),
        action: localized('Delete'),
      });
      if (!confirmed) return;
    }
    Actions.removeSignature(signature);
    this._close();
  };

  render() {
    const { signatures, defaults } = this.state;
    const signature = openSignature(this.state);

    return (
      <div className="preferences-signatures-container">
        {signature ? (
          <>
            <SettingsBackLink label={localized('Signatures')} onClick={this._onBack} />
            <SignatureEditor
              ref={this._editor}
              signature={signature}
              addresses={addressesUsing(signature.id, defaults)}
              onChange={this._onChange}
            />
            {signatures[signature.id] && (
              <button className="btn signature-delete" onClick={this._onDelete}>
                {localized('Delete Signature')}
              </button>
            )}
          </>
        ) : (
          <SettingsGroup heading={localized('My Signatures')}>
            {Object.values(signatures).map((s) => (
              <SettingsLinkRow
                key={s.id}
                label={s.title}
                onClick={() => this.setState({ openId: s.id })}
              />
            ))}
            <SettingsAddRow label={localized('Add Signature')} onClick={this._onAdd} />
          </SettingsGroup>
        )}
      </div>
    );
  }
}
