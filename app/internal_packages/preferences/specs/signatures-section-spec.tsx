import React from 'react';
import { cleanup, fireEvent, render, RenderResult } from '@testing-library/react';
import { Account, AccountStore, Actions, SignatureStore } from 'mailspring-exports';

import { SignaturesSection } from '../lib/tabs/signatures-section';

describe('SignaturesSection', function signaturesSection() {
  let view: RenderResult;

  beforeEach(() => {
    spyOn(SignatureStore, 'getSignatures').andReturn({
      work: { id: 'work', title: 'Work', body: '', data: null },
      home: { id: 'home', title: 'Home', body: '', data: null },
    });
    spyOn(SignatureStore, 'getDefaults').andReturn({ 'ada@example.com': 'work' });
    spyOn(Actions, 'setDefaultSignature');
    spyOn(AccountStore, 'aliasesFor').andReturn([
      { email: 'ada@example.com' },
      { email: 'hello@example.com' },
    ]);

    const account = new Account({
      id: 'a',
      name: 'Ada',
      emailAddress: 'ada@example.com',
      aliases: ['Ada <hello@example.com>'],
    } as any);
    view = render(<SignaturesSection account={account} />);
  });

  afterEach(cleanup);

  it("sets the signature for the alias's own address", () => {
    fireEvent.change(view.getByLabelText('hello@example.com'), { target: { value: 'home' } });
    expect(Actions.setDefaultSignature).toHaveBeenCalledWith('hello@example.com', 'home');
  });

  it('clears the signature when None is chosen', () => {
    fireEvent.change(view.getByLabelText('ada@example.com'), { target: { value: '' } });
    expect(Actions.setDefaultSignature).toHaveBeenCalledWith('ada@example.com', null);
  });
});
