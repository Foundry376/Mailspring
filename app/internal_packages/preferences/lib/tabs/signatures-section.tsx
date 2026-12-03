import React from 'react';
import {
  Account,
  Actions,
  IDefaultSignatures,
  ISignatureSet,
  localized,
  SignatureStore,
} from 'mailspring-exports';
import {
  ListensToFluxStore,
  SettingsGroup,
  SettingsRow,
  TextSelect,
} from 'mailspring-component-kit';

interface SignaturesSectionProps {
  account: Account;
  signatures: ISignatureSet;
  defaults: IDefaultSignatures;
}

/** The signature each of the account's addresses starts new messages with. */
const SignaturesSectionWithStores = ({ account, signatures, defaults }: SignaturesSectionProps) => {
  // Signatures go by address, and an alias can be another name for the account's own address.
  const emails = [
    ...new Set([
      account.emailAddress,
      ...account.aliases.map((a) => account.meUsingAlias(a).email),
    ]),
  ];

  return (
    <SettingsGroup heading={localized('Signatures')}>
      {emails.map((email) => (
        <SettingsRow key={email} label={email}>
          <TextSelect
            aria-label={email}
            value={defaults[email] || ''}
            onChange={(e) => Actions.setDefaultSignature(email, e.target.value || null)}
          >
            <option value="">{localized('None')}</option>
            {Object.values(signatures).map((signature) => (
              <option key={signature.id} value={signature.id}>
                {signature.title}
              </option>
            ))}
          </TextSelect>
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
};
SignaturesSectionWithStores.displayName = 'SignaturesSection';

export const SignaturesSection = ListensToFluxStore(SignaturesSectionWithStores, {
  stores: [SignatureStore],
  getStateFromStores: () => ({
    signatures: SignatureStore.getSignatures(),
    defaults: SignatureStore.getDefaults(),
  }),
});
