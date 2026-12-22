/* eslint global-require:0 */
import * as Attributes from '../attributes';
import { ModelWithMetadata } from './model-with-metadata';
import { AttributeValues } from './model';
import { MailsyncProcessExit } from 'mailspring-exports';

let CategoryStore = null;
let Contact = null;

// The hosts of a Google account added as plain IMAP. imap.googlemail.com is Google's older name
// for the same server.
const GMAIL_IMAP_HOSTS = ['imap.gmail.com', 'imap.googlemail.com'];

export interface AccountAutoaddress {
  value: string;
  type: 'cc' | 'bcc';
}
/*
 * Public: The Account model represents a Account served by the Mailspring Platform API.
 * Every object on the Mailspring platform exists within a Account, which typically represents
 * an email account.
 *
 * ## Attributes
 *
 * `name`: {AttributeString} The name of the Account.
 *
 * `provider`: {AttributeString} The Account's mail provider  (ie: `gmail`)
 *
 * `emailAddress`: {AttributeString} The Account's email address
 * (ie: `ben@mailspring.com`). Queryable.
 *
 * This class also inherits attributes from {Model}
 *
 * Section: Models
 */
export class Account extends ModelWithMetadata {
  static SYNC_STATE_OK = 'ok';

  static SYNC_STATE_AUTH_FAILED = 'invalid';

  static SYNC_STATE_ERROR = 'sync_error';

  static attributes = {
    ...ModelWithMetadata.attributes,

    name: Attributes.String({
      modelKey: 'name',
    }),

    provider: Attributes.String({
      modelKey: 'provider',
    }),

    emailAddress: Attributes.String({
      queryable: true,
      modelKey: 'emailAddress',
    }),

    settings: Attributes.Obj({
      modelKey: 'settings',
    }),

    label: Attributes.String({
      modelKey: 'label',
    }),

    autoaddress: Attributes.Obj({
      modelKey: 'autoaddress',
    }),

    aliases: Attributes.Obj({
      modelKey: 'aliases',
    }),

    defaultAlias: Attributes.Obj({
      modelKey: 'defaultAlias',
    }),

    syncState: Attributes.String({
      modelKey: 'syncState',
    }),

    syncError: Attributes.Obj({
      modelKey: 'syncError',
    }),

    authedAt: Attributes.DateTime({
      modelKey: 'authedAt',
    }),

    color: Attributes.String({
      modelKey: 'color',
    }),
  };

  public name: string;
  public provider: string;
  public emailAddress: string;
  public authedAt: Date;
  public settings: {
    imap_host: string;
    imap_port: number;
    imap_username: string;
    imap_password: string;
    imap_allow_insecure_ssl: boolean;
    imap_security: 'SSL / TLS' | 'STARTTLS' | 'none';
    smtp_host: string;
    smtp_port: number;
    smtp_username: string;
    smtp_password: string;
    smtp_allow_insecure_ssl: boolean;
    smtp_security: 'SSL / TLS' | 'STARTTLS' | 'none';
    // SHA-256 of a certificate that failed validation and the user accepted. The sync engine
    // trusts exactly that certificate for the server, until it presents a different one.
    imap_certificate_sha256?: string;
    smtp_certificate_sha256?: string;
    refresh_token: string;
    // Microsoft accounts only: send through Microsoft Graph instead of SMTP. Set at sign-in
    // when the user granted Mail.Send; accounts authorized earlier get it by reconnecting.
    graph_send?: boolean;
    container_folder: string;
    // The DAV server the user entered for calendars and contacts, as an https URL or a bare
    // host. The sync engine discovers one when this is empty.
    dav_url?: string;
    // A login for that server only, for one hosted apart from the mail (a NAS, Nextcloud).
    // Empty means the IMAP login; a password alone goes with the IMAP username. The password
    // is kept in the keychain like the others.
    dav_username?: string;
    dav_password?: string;
    // Whether calendars and contacts use the server and login above; missing means they do.
    // One that doesn't keeps discovery and the IMAP login.
    dav_calendar?: boolean;
    dav_contacts?: boolean;
  };
  public label: string;
  public autoaddress: AccountAutoaddress;
  public aliases: string[];
  public defaultAlias: string;
  public syncState: string;
  public syncError: MailsyncProcessExit | null;
  public color: string;

  constructor(args: AttributeValues<typeof Account.attributes>) {
    super(args);
    this.aliases = this.aliases || [];
    this.label = this.label || this.emailAddress;
    this.syncState = this.syncState || Account.SYNC_STATE_OK;
    this.authedAt = this.authedAt || new Date(0);
    this.autoaddress = this.autoaddress || {
      type: 'bcc',
      value: '',
    };
    this.color = this.color || '';
  }

  toJSON() {
    // ensure we deep-copy our settings object into the JSON
    const json = super.toJSON();
    json.settings = Object.assign({}, json.settings);
    return json;
  }

  fromJSON(json: any) {
    super.fromJSON(json);
    if (!this.label) {
      this.label = this.emailAddress;
    }
    return this;
  }

  // Returns a {Contact} model that represents the current user.
  me() {
    Contact = Contact || require('./contact').Contact;

    return new Contact({
      // used to give them random strings, let's try for something consistent
      id: `local-${this.id}-me`,
      accountId: this.id,
      name: this.name,
      email: this.emailAddress,
    });
  }

  meUsingAlias(alias: string) {
    Contact = Contact || require('./contact').Contact;

    if (!alias) {
      return this.me();
    }
    const contact = Contact.fromString(alias, {
      accountId: this.id,
    });

    // Aliases are user-provided and may not contain an email address at all
    // (eg: legacy or hand-edited data.) Treat the alias as a display name over
    // the account's own address - which is what the preferences UI saves for
    // the same input - rather than returning a contact that can't send mail.
    if (!contact.email) {
      contact.email = this.emailAddress;
      contact.name = contact.name || this.name;
      contact.id = `local-${this.id}-${this.emailAddress}`;
    }
    return contact;
  }

  defaultMe() {
    if (this.defaultAlias) {
      return this.meUsingAlias(this.defaultAlias);
    }
    return this.me();
  }

  usesLabels() {
    return this.provider === 'gmail';
  }

  usesOAuth() {
    return ['gmail', 'office365', 'outlook'].includes(this.provider);
  }

  // Gmail's system labels have fixed roles, which the sync engine sets again on every pass on any
  // server advertising X-GM-EXT-1, so a role chosen in Mailspring would not last.
  rolesAreFixedByServer() {
    return this.provider === 'gmail' || GMAIL_IMAP_HOSTS.includes(this.settings.imap_host);
  }

  // Graph addresses one message to all its recipients, so it cannot send each recipient a
  // body of their own (per-recipient open and link tracking).
  sendsViaGraph() {
    return !!(this.settings && this.settings.graph_send);
  }

  // Public: Returns the localized, properly capitalized provider name,
  // like Gmail, Exchange, or Outlook 365
  displayProvider() {
    if (this.provider === 'eas') {
      return 'Exchange';
    } else if (this.provider === 'gmail') {
      return 'Gmail';
    } else if (this.provider === 'yahoo') {
      return 'Yahoo';
    } else if (this.provider === 'imap') {
      return 'IMAP';
    } else if (this.provider === 'yandex') {
      return 'Yandex';
    } else if (this.provider === 'office365') {
      return 'Office 365';
    } else if (this.provider === 'outlook') {
      return 'Outlook';
    }
    return this.provider;
  }

  canArchiveThreads() {
    CategoryStore = CategoryStore || require('../stores/category-store').default;
    return CategoryStore.getArchiveCategory(this);
  }

  canTrashThreads() {
    CategoryStore = CategoryStore || require('../stores/category-store').default;
    return CategoryStore.getTrashCategory(this);
  }

  preferredRemovalDestination() {
    CategoryStore = CategoryStore || require('../stores/category-store').default;
    const preferDelete = AppEnv.config.get('core.reading.backspaceDelete');
    if (preferDelete || !CategoryStore.getArchiveCategory(this)) {
      return CategoryStore.getTrashCategory(this);
    }
    return CategoryStore.getArchiveCategory(this);
  }

  // The server presented a certificate that is untrusted, or not the one the user accepted.
  hasCertificateSyncError() {
    return JSON.stringify(this.syncError || {}).includes('ErrorCertificate');
  }

  hasSyncStateError() {
    return this.syncState !== Account.SYNC_STATE_OK;
  }
}
