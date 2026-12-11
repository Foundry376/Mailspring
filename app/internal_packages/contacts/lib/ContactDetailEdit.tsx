import React from 'react';
import { AccountStore, Contact, localized } from 'mailspring-exports';
import { ContactProfilePhoto, SVGIcons } from 'mailspring-component-kit';
import { ContactBase, ContactInteractorMetadata } from './ContactInfoMapping';
import { BirthdayInput } from './BirthdayInput';
import { ListEditor } from './ListEditor';
import { TypeaheadFreeInput } from './TypeaheadFreeInput';
import { ContactField, ContactTextField } from './ContactField';

const BaseTypes = ['Home', 'Work', 'Other'];

const PhoneTypes = [
  'Home',
  'Work',
  'Other',
  'Mobile',
  'Main',
  'Home Fax',
  'Work Fax',
  'Google Voice',
  'Pager',
];

const WebTypes = ['Profile', 'Blog', 'Home Page', 'Work'];

const RelationTypes = [
  'Spouse',
  'Child',
  'Mother',
  'Father',
  'Parent',
  'Brother',
  'Sister',
  'Friend',
  'Relative',
  'Manager',
  'Assistant',
  'Reference',
  'Partner',
  'Domestic Partner',
];

const EditSection = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => (
  <div className="contact-edit-section">
    <div className="contact-edit-section-icon" aria-hidden="true">
      {icon}
    </div>
    <div className="contact-edit-section-content">{children}</div>
  </div>
);

/** A free label with `suggestions`, a choice of `options` when the service stores no others, or
 nothing when `options` is empty: the service keeps no label. */
const TypeField = ({
  value,
  suggestions,
  options,
  onChange,
}: {
  value: string | undefined;
  suggestions: string[];
  options?: string[];
  onChange: (value: string) => void;
}) =>
  options && options.length === 0 ? null : (
    <ContactField label={localized('Label')} className="type">
      {options ? (
        <select value={value || ''} onChange={(e) => onChange(e.currentTarget.value)}>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <TypeaheadFreeInput
          suggestions={suggestions}
          value={value || ''}
          onChange={(e) => onChange(e.currentTarget.value)}
        />
      )}
    </ContactField>
  );

/** The labels in `limits` still free beside `others`, keeping `own` so a row shows its label. */
function freeTypes(
  limits: { [type: string]: number },
  others: { type?: string }[],
  own?: string
): string[] {
  return Object.keys(limits).filter(
    (type) => type === own || others.filter((o) => o.type === type).length < limits[type]
  );
}

export class ContactDetailEdit extends React.Component<{
  data: ContactBase;
  contact: Contact;
  metadata?: ContactInteractorMetadata;
  onChange: (changes: Partial<ContactBase>) => void;
}> {
  render() {
    const { onChange, contact, data, metadata } = this.props;
    const account = AccountStore.accountForId(contact.accountId);
    const limits = metadata?.limits || {};
    const fixed = metadata?.fixedTypes || {};
    // For a list whose labels the service fixes: what a row may be labelled beside the others.
    const labelOptions = <T extends { type?: string }>(
      key: keyof ContactBase,
      items: T[],
      item: T
    ) =>
      fixed[key] &&
      freeTypes(
        fixed[key],
        items.filter((i) => i !== item),
        item.type
      );
    // A new row's label: the first still free beside the rows already filled in.
    const newLabel = <T extends { type?: string }>(
      key: keyof ContactBase,
      items: T[],
      filled: (item: T) => boolean
    ) => (fixed[key] && freeTypes(fixed[key], items.filter(filled))[0]) || '';

    return (
      <div className="contact-detail-content-wrap editing">
        <div className="contact-hero">
          <ContactProfilePhoto contact={contact} loading={false} avatar={data.photoURL} />
          <div className="contact-hero-text">
            <h1>{contact.id ? localized('Edit Contact') : localized('New Contact')}</h1>
            {account && <div className="contact-hero-subtitle">{account.label}</div>}
          </div>
        </div>

        <EditSection icon={<SVGIcons.PersonRound />}>
          <ContactTextField
            label={localized('First Name')}
            autoFocus
            value={data.name.givenName}
            onChange={(givenName) => onChange({ name: { ...data.name, givenName } })}
          />
          <ContactTextField
            label={localized('Last Name')}
            value={data.name.familyName}
            onChange={(familyName) => onChange({ name: { ...data.name, familyName } })}
          />
          <ListEditor<ContactBase['nicknames'][0]>
            items={data.nicknames || []}
            itemTemplate={{ value: '' }}
            addLabel={localized('Add nickname')}
            maxItems={limits.nicknames}
            onChange={(items) => onChange({ nicknames: items })}
          >
            {(item, onChange) => (
              <ContactTextField
                label={localized('Nickname')}
                value={item.value}
                onChange={(value) => onChange({ value })}
              />
            )}
          </ListEditor>
        </EditSection>

        <EditSection icon={<SVGIcons.BriefcaseOutline />}>
          <ContactTextField
            label={localized('Company')}
            value={data.company}
            onChange={(company) => onChange({ company })}
          />
          <ContactTextField
            label={localized('Job Title')}
            value={data.title}
            onChange={(title) => onChange({ title })}
          />
        </EditSection>

        <EditSection icon={<SVGIcons.EnvelopeOutline />}>
          <ListEditor<ContactBase['emailAddresses'][0]>
            items={data.emailAddresses || []}
            itemTemplate={{
              type: newLabel('emailAddresses', data.emailAddresses || [], (e) => !!e.value),
              value: '',
            }}
            addLabel={localized('Add email')}
            maxItems={limits.emailAddresses}
            onChange={(items) => onChange({ emailAddresses: items })}
          >
            {(item, onChange) => (
              <div className="contact-field-row">
                <ContactTextField
                  type="email"
                  label={localized('Email')}
                  value={item.value}
                  onChange={(value) => onChange({ value })}
                />
                <TypeField
                  value={item.type}
                  suggestions={BaseTypes}
                  options={labelOptions('emailAddresses', data.emailAddresses || [], item)}
                  onChange={(type) => onChange({ type })}
                />
              </div>
            )}
          </ListEditor>
        </EditSection>

        <EditSection icon={<SVGIcons.Phone />}>
          <ListEditor<ContactBase['phoneNumbers'][0]>
            items={data.phoneNumbers || []}
            itemTemplate={{
              type: newLabel('phoneNumbers', data.phoneNumbers || [], (p) => !!p.value),
              value: '',
            }}
            addLabel={localized('Add phone')}
            maxItems={limits.phoneNumbers}
            onChange={(items) => onChange({ phoneNumbers: items })}
          >
            {(item, onChange) => (
              <div className="contact-field-row">
                <ContactTextField
                  type="tel"
                  label={localized('Phone')}
                  value={item.value}
                  onChange={(value) => onChange({ value })}
                />
                <TypeField
                  value={item.type}
                  suggestions={PhoneTypes}
                  options={labelOptions('phoneNumbers', data.phoneNumbers || [], item)}
                  onChange={(type) => onChange({ type })}
                />
              </div>
            )}
          </ListEditor>
        </EditSection>

        <EditSection icon={<SVGIcons.MapPin />}>
          <ListEditor<ContactBase['addresses'][0]>
            items={data.addresses || []}
            itemTemplate={{
              type: newLabel('addresses', data.addresses || [], (a) =>
                [a.streetAddress, a.city, a.region, a.postalCode, a.country].some(Boolean)
              ),
              formattedValue: '',
              city: '',
              country: '',
              postalCode: '',
              region: '',
              streetAddress: '',
              extendedAddress: '',
            }}
            addLabel={localized('Add address')}
            maxItems={limits.addresses}
            onChange={(items) => onChange({ addresses: items })}
          >
            {(item, onChange) => (
              <div className="contact-address-fields">
                <ContactTextField
                  label={localized('Street Address')}
                  value={item.streetAddress}
                  onChange={(streetAddress) => onChange({ streetAddress })}
                />
                <ContactTextField
                  label={localized('Street Address Line 2')}
                  value={item.extendedAddress}
                  onChange={(extendedAddress) => onChange({ extendedAddress })}
                />
                <div className="contact-field-row">
                  <ContactTextField
                    label={localized('City')}
                    value={item.city}
                    onChange={(city) => onChange({ city })}
                  />
                  <ContactTextField
                    label={localized('State / Region')}
                    value={item.region}
                    onChange={(region) => onChange({ region })}
                  />
                  <ContactTextField
                    label={localized('Postal Code')}
                    className="postal-code"
                    value={item.postalCode}
                    onChange={(postalCode) => onChange({ postalCode })}
                  />
                </div>
                <div className="contact-field-row">
                  <ContactTextField
                    label={localized('Country')}
                    value={item.country}
                    onChange={(country) => onChange({ country })}
                  />
                  <TypeField
                    value={item.type}
                    suggestions={BaseTypes}
                    options={labelOptions('addresses', data.addresses || [], item)}
                    onChange={(type) => onChange({ type })}
                  />
                </div>
              </div>
            )}
          </ListEditor>
        </EditSection>

        <EditSection icon={<SVGIcons.Cake />}>
          <ListEditor<ContactBase['birthdays'][0]>
            items={data.birthdays || []}
            itemTemplate={{ date: { year: null, month: null, day: null } }}
            addLabel={localized('Add birthday')}
            maxItems={limits.birthdays}
            onChange={(items) => onChange({ birthdays: items })}
          >
            {(item, onChange) => (
              <BirthdayInput value={item.date} onChange={(date) => onChange({ date })} />
            )}
          </ListEditor>
        </EditSection>

        {data.relations !== undefined && (
          <EditSection icon={<SVGIcons.People />}>
            <ListEditor<ContactBase['relations'][0]>
              items={data.relations || []}
              itemTemplate={{
                person: '',
                type: newLabel('relations', data.relations || [], (r) => !!r.person),
              }}
              addLabel={localized('Add relationship')}
              onChange={(items) => onChange({ relations: items })}
            >
              {(item, onChange) => (
                <div className="contact-field-row">
                  <ContactTextField
                    label={localized('Relationship')}
                    value={item.person}
                    onChange={(person) => onChange({ person })}
                  />
                  <TypeField
                    value={item.type}
                    suggestions={RelationTypes}
                    options={labelOptions('relations', data.relations || [], item)}
                    onChange={(type) => onChange({ type })}
                  />
                </div>
              )}
            </ListEditor>
          </EditSection>
        )}

        <EditSection icon={<SVGIcons.Link />}>
          <ListEditor<ContactBase['urls'][0]>
            items={data.urls || []}
            itemTemplate={{ value: '', type: newLabel('urls', data.urls || [], (u) => !!u.value) }}
            addLabel={localized('Add website')}
            maxItems={limits.urls}
            onChange={(items) => onChange({ urls: items })}
          >
            {(item, onChange) => (
              <div className="contact-field-row">
                <ContactTextField
                  type="url"
                  label={localized('Website')}
                  value={item.value}
                  onChange={(value) => onChange({ value })}
                />
                <TypeField
                  value={item.type}
                  suggestions={WebTypes}
                  options={labelOptions('urls', data.urls || [], item)}
                  onChange={(type) => onChange({ type })}
                />
              </div>
            )}
          </ListEditor>
        </EditSection>

        <EditSection icon={<SVGIcons.Note />}>
          <ContactField label={localized('Notes')}>
            <textarea
              value={data.notes || ''}
              onChange={(e) => onChange({ notes: e.currentTarget.value })}
              rows={4}
            />
          </ContactField>
        </EditSection>
      </div>
    );
  }
}
