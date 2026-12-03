import React from 'react';
import { cleanup, fireEvent, render, RenderResult } from '@testing-library/react';
import { IdentityStore } from 'mailspring-exports';

import SignaturePhotoPicker from '../lib/signature-photo-picker';

describe('SignaturePhotoPicker', function () {
  let view: RenderResult;
  let onChange: jasmine.Spy;

  const show = (data: Record<string, string>) => {
    const picker = <SignaturePhotoPicker id="s" data={data} resolvedURL="" onChange={onChange} />;
    if (view) view.rerender(picker);
    else view = render(picker);
  };
  const picture = () => view.getByLabelText('Picture') as HTMLSelectElement;
  const choices = () => [...picture().options].map((option) => option.text);
  const saved = () => onChange.calls.map(({ args }) => args[0].target.value);

  beforeEach(() => {
    view = null;
    onChange = jasmine.createSpy('onChange');
    spyOn(IdentityStore, 'identity').andReturn(null);
    // Ada has no Gravatar, so it serves its generic picture unless asked for a 404. example.com
    // has a logo.
    spyOn(window, 'Image').andCallFake(() => {
      const img: any = {};
      Object.defineProperty(img, 'src', {
        set: (url: string) => (url.includes('d=404') ? img.onerror() : img.onload()),
      });
      return img;
    });
  });

  afterEach(cleanup);

  it('offers Gravatar and the company logo only when they exist', async () => {
    show({ email: 'ada@example.com' });
    for (let i = 0; i < 10; i++) await Promise.resolve();

    expect(choices()).not.toContain('Gravatar Profile Photo');
    expect(choices()).toContain('Company / Domain Logo');
  });

  it('keeps Image URL chosen while its field is emptied to retype it', () => {
    show({});
    fireEvent.change(picture(), { target: { value: 'url' } });
    show({ photoURL: 'custom' });
    const field = view.getByLabelText('Image URL') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'https://example.com/me.png' } });
    show({ photoURL: 'https://example.com/me.png' });
    fireEvent.change(field, { target: { value: '' } });

    expect(saved()).toEqual(['custom', 'https://example.com/me.png', 'custom']);
  });

  it('clears the picture with Remove Picture', () => {
    show({ email: 'ada@example.com', photoURL: 'gravatar' });
    fireEvent.change(picture(), { target: { value: 'remove' } });
    expect(saved()).toEqual(['']);
  });
});
