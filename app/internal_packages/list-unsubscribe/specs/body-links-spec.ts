import * as cheerio from 'cheerio';
import { extractBodyLinks } from '../lib/main';

function linksFromHtml(html: string) {
  return extractBodyLinks(cheerio.load(html));
}

describe('extractBodyLinks', () => {
  it('pairs each link with the surrounding text', () => {
    const links = linksFromHtml(
      '<div>To stop receiving these emails, <a href="https://example.com/optout">click here</a>. Thanks!</div>'
    );

    expect(links.length).toBe(1);
    expect(links[0].href).toBe('https://example.com/optout');
    expect(links[0].innerText).toContain('To stop receiving these emails');
    expect(links[0].innerText).toContain('click here');
  });

  it('collects multiple links across sentences', () => {
    const links = linksFromHtml(
      '<div>See <a href="https://a.example/one">first</a>. Then <a href="https://b.example/two">second</a>.</div>'
    );

    expect(links.map((l) => l.href)).toEqual(['https://a.example/one', 'https://b.example/two']);
    expect(links[1].innerText).toContain('Then');
  });

  it('ignores links inside blockquotes', () => {
    const links = linksFromHtml(
      '<blockquote><p><a href="https://quoted.example/unsub">unsub</a></p></blockquote>' +
        '<p><a href="https://top.example/unsub">unsub</a></p>'
    );

    expect(links.map((l) => l.href)).toEqual(['https://top.example/unsub']);
  });

  it('handles long text full of dots that are not sentence boundaries', () => {
    // Regression test: the previous split regex /(.*[.!?](?:\s|$))/g backtracked
    // quadratically on text like this (URLs, hostnames, IP addresses in HTML
    // email tables) and froze the renderer for minutes.
    const dotHeavy = 'www.example.com/a.b/c'.repeat(6000);
    const links = linksFromHtml(
      `<div>${dotHeavy}<a href="https://example.com/unsubscribe">unsubscribe</a></div>`
    );

    expect(links.length).toBe(1);
    expect(links[0].href).toBe('https://example.com/unsubscribe');
  });
});
