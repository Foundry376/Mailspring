import React from 'react';
import { render } from '@testing-library/react';
import { Message, MailspringAPIRequest, IdentityStore } from 'mailspring-exports';
import { TranslateMessageHeader } from '../lib/message-header';
import {
  isSameLanguage,
  includesLanguage,
  withoutLanguage,
  nameForDetectedLanguage,
} from '../lib/service';

describe('translation language matching', function () {
  it('treats Croatian and Bosnian as the same language', () => {
    expect(isSameLanguage('hr', 'bs')).toBe(true);
    expect(isSameLanguage('bs', 'hr')).toBe(true);
  });

  it('keeps Serbian and unrelated languages distinct', () => {
    expect(isSameLanguage('hr', 'sr')).toBe(false);
    expect(isSameLanguage('sr', 'bs')).toBe(false);
    expect(isSameLanguage('en', 'bs')).toBe(false);
    expect(isSameLanguage('en', 'en')).toBe(true);
  });

  it('finds and removes a saved preference made under either language', () => {
    expect(includesLanguage(['fr', 'hr'], 'bs')).toBe(true);
    expect(includesLanguage(['fr', 'sr'], 'bs')).toBe(false);
    expect(withoutLanguage(['fr', 'hr', 'bs', 'sr'], 'bs')).toEqual(['fr', 'sr']);
  });

  it('names the language using the system language, or names both', () => {
    expect(nameForDetectedLanguage('bs', 'hr-HR')).toBe('Croatian');
    expect(nameForDetectedLanguage('hr', 'bs')).toBe('Bosnian');
    expect(nameForDetectedLanguage('bs', 'en-US')).toBe('Croatian/Bosnian');
    expect(nameForDetectedLanguage('fr', 'hr-HR')).toBe('French');
  });
});

describe('TranslateMessageHeader', function () {
  let locale = 'en-US';
  let prefs: { [key: string]: string[] } = {};
  let realGetCurrentLocale: () => string;

  const setGetCurrentLocale = (value: () => string) =>
    Object.defineProperty(require('mailspring-exports'), 'getCurrentLocale', { value });

  afterEach(() => setGetCurrentLocale(realGetCurrentLocale));

  beforeEach(() => {
    locale = 'en-US';
    prefs = {};
    // mailspring-exports are read-only once loaded, so spyOn can't replace this
    realGetCurrentLocale = require('mailspring-exports').getCurrentLocale;
    setGetCurrentLocale(() => locale);
    const realGet = AppEnv.config.get.bind(AppEnv.config);
    spyOn(AppEnv.config, 'get').andCallFake((key) =>
      key.startsWith('core.translation.') ? prefs[key] : realGet(key)
    );
    spyOn(AppEnv.config, 'set').andCallFake((key, value) => {
      prefs[key] = value;
    });

    // Stand in for the chrome-i18n extension, which is what answers this message.
    spyOn(window, 'postMessage').andCallFake((data) => {
      const { text } = JSON.parse(data);
      const result = { isReliable: true, languages: [{ language: 'bs', percentage: 100 }] };
      window.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({ response: 'detectLanguage', text, result, error: null }),
        })
      );
    });
    spyOn(Promise as any, 'delay').andCallFake(() => Promise.resolve());
  });

  // Renders the header above a message whose text is detected as Bosnian
  async function renderDetected() {
    const message = new Message({ id: 'translate-spec', body: 'text' } as any);
    spyOn(message, 'isFromMe').andReturn(false);
    const ref = React.createRef<TranslateMessageHeader>();
    const tree = (show: boolean) => (
      <div className="message-item-area">
        <iframe title="body" />
        {show && <TranslateMessageHeader ref={ref} message={message} />}
      </div>
    );
    const { container, rerender } = render(tree(false));
    const body = container.querySelector('iframe').contentDocument.body;
    body.innerText = 'Jučer sam bio kod mame i rekla mi je da dolaziš u Zagreb sljedeći tjedan.';
    rerender(tree(true));
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(window.postMessage).toHaveBeenCalled();
    return { container, header: ref.current };
  }

  const bannerText = (container: Element) => container.querySelector('.message')?.textContent;

  it('offers a translation when the user reads neither language', async () => {
    const { container } = await renderDetected();
    expect(bannerText(container)).toContain('Translate from Croatian/Bosnian to English?');
  });

  it('offers nothing when the user reads Croatian and the mail looks Bosnian', async () => {
    locale = 'hr-HR';
    const { container } = await renderDetected();
    expect(bannerText(container)).toBe(undefined);
  });

  it('offers nothing when the user chose to never translate Croatian', async () => {
    prefs['core.translation.disabled'] = ['hr'];
    const { container } = await renderDetected();
    expect(bannerText(container)).toBe(undefined);
  });

  it('never translating one language ends automatic translation of the other', async () => {
    prefs['core.translation.automatic'] = ['fr', 'hr'];
    spyOn(IdentityStore, 'hasProFeatures').andReturn(false);
    spyOn(require('@electron/remote').dialog, 'showMessageBoxSync').andReturn(0);
    const { container, header } = await renderDetected();
    header._onNeverForLanguage();
    expect(prefs['core.translation.disabled']).toEqual(['bs']);
    expect(prefs['core.translation.automatic']).toEqual(['fr']);
    expect(bannerText(container)).toBe(undefined);
  });

  it('automatically translates mail detected as either language', async () => {
    prefs['core.translation.automatic'] = ['hr'];
    spyOn(IdentityStore, 'hasProFeatures').andReturn(true);
    const request = spyOn(MailspringAPIRequest, 'makeRequest').andReturn(new Promise(() => {}));
    const { container } = await renderDetected();
    expect(request.callCount).toBe(1);
    expect(request.mostRecentCall.args[0].body.lang).toBe('en');
    expect(bannerText(container)).toContain('Translating from Croatian/Bosnian to English.');
  });
});
