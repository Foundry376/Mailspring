import { findBodyUnsubscribeLink } from '../lib/main';

let nextId = 0;
function findLink(html: string): string | null {
  const id = `body-links-spec-${nextId++}`;
  return findBodyUnsubscribeLink({ id, body: html } as any);
}

describe('findBodyUnsubscribeLink', () => {
  it('matches a link whose surrounding text mentions unsubscribing', () => {
    const href = findLink(
      '<div>To unsubscribe from these emails, <a href="https://example.com/preferences">click here</a>.</div>'
    );

    expect(href).toBe('https://example.com/preferences');
  });

  it('matches a link from its href', () => {
    const href = findLink(
      '<div>See <a href="https://a.example/one">first</a>. Then <a href="https://b.example/unsubscribe">second</a>.</div>'
    );

    expect(href).toBe('https://b.example/unsubscribe');
  });

  it('ignores links inside blockquotes', () => {
    const href = findLink(
      '<blockquote><p><a href="https://quoted.example/unsubscribe">unsub</a></p></blockquote>'
    );

    expect(href).toBeNull();
  });

  it('prefers an href match over an earlier text match', () => {
    // Regression test: regexps are global, and a successful .test() used to
    // leave lastIndex set, causing the next link's href to be skipped.
    const href = findLink(
      '<div><a href="https://a.example/preferences">unsubscribe</a> ' +
        '<a href="https://unsubscribe.example/confirm">confirm</a></div>'
    );

    expect(href).toBe('https://unsubscribe.example/confirm');
  });

  it('handles long text full of dots that are not sentence boundaries', () => {
    // Regression test: the previous split regex /(.*[.!?](?:\s|$))/g backtracked
    // quadratically on text like this (URLs, hostnames, IP addresses in HTML
    // email tables) and froze the renderer for minutes.
    const dotHeavy = 'www.example.com/a.b/c'.repeat(6000);
    const href = findLink(
      `<div>${dotHeavy}<a href="https://example.com/unsubscribe">unsubscribe</a></div>`
    );

    expect(href).toBe('https://example.com/unsubscribe');
  });
});
