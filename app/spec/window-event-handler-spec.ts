import proxyquire from 'proxyquire';
import { Thread } from 'mailspring-exports';
import DraftFactory from '../src/flux/stores/draft-factory';
import { escapeURIOnce } from '../src/uri-utils';

describe('WindowEventHandler', function () {
  describe('openLink', () => {
    let openUrl: jasmine.Spy;
    let openExternal: jasmine.Spy;
    let openLink: (args: { href: string }) => void;

    beforeEach(() => {
      openUrl = jasmine.createSpy('openUrl');
      openExternal = jasmine.createSpy('openExternal').andReturn(Promise.resolve());
      const { default: WindowEventHandler } = proxyquire('../src/window-event-handler', {
        electron: { shell: { openExternal } },
        '@electron/remote': { getGlobal: () => ({ openUrl }) },
      });
      // The constructor adds listeners to the document, so call the method without an instance.
      openLink = (args) => WindowEventHandler.prototype.openLink.call({}, args);
    });

    const openedUrl = () => openUrl.calls[0].args[0];

    const drafts = [
      { href: 'mailto:bob%40example.com', to: ['bob@example.com'] },
      { href: 'mailto:first%2Blast@example.com', to: ['first+last@example.com'] },
      { href: 'mailto:a@example.com%2Cb@example.com', to: ['a@example.com', 'b@example.com'] },
      { href: 'mailto:Bob Ray <bob@example.com>?subject=Hi%20Bob', subject: 'Hi Bob' },
      { href: 'mailto:?subject=Re%3A%20Q%26A', subject: 'Re: Q&A' },
      { href: 'mailto:?subject=Sale%3A%2050%25%20off', subject: 'Sale: 50% off' },
      { href: 'mailto:?subject=50% off', subject: '50% off' },
      { href: 'mailto:?subject=caf%E9', subject: 'caf%E9' },
      {
        href: 'mailto:?body=https%3A%2F%2Fexample.com%2Fmy%2520file.pdf%3Fa%3D1',
        body: 'https://example.com/my%20file.pdf?a=1',
      },
    ];
    drafts.forEach(({ href, to, subject, body }) => {
      it(`opens a draft with the decoded parts of ${href}`, () => {
        openLink({ href });
        expect(openExternal).not.toHaveBeenCalled();
        waitsForPromise(async () => {
          const draft = await DraftFactory.createDraftForMailto(openedUrl());
          if (to) expect(draft.to.map((c) => c.email)).toEqual(to);
          if (subject) expect(draft.subject).toEqual(subject);
          if (body) expect(draft.body).toEqual(body);
        });
      });
    });

    it('keeps the subject of a thread permalink', () => {
      const subject = 'Re: 50% off, Q&A';
      const thread = new Thread({ subject, firstMessageTimestamp: new Date(1e12) } as any);
      openLink({ href: thread.getMailboxPermalink() });
      expect(new URL(openedUrl()).searchParams.get('subject')).toEqual(subject);
    });

    it('opens web links exactly as written', () => {
      const href = 'https://example.com/a%2Fb%2520c?q=50% off&next=https%3A%2F%2Fexample.com';
      openLink({ href });
      expect(openExternal.calls[0].args[0]).toEqual(href);
      expect(openUrl).not.toHaveBeenCalled();
    });
  });
});

describe('escapeURIOnce', function () {
  it('keeps existing escapes, including double-encoded ones', () => {
    const uri = 'mailto:a%40b.com?subject=Re%3A%2050%25%20%C3%A9&body=my%2520file';
    expect(escapeURIOnce(uri)).toEqual(uri);
  });

  it('escapes what is not escaped yet, including a stray %', () => {
    expect(escapeURIOnce('mailto:?subject=50% off é%20now')).toEqual(
      'mailto:?subject=50%25%20off%20%C3%A9%20now'
    );
  });
});
