import { Message } from 'mailspring-exports';
import { findGitHubLink } from '../lib/github-store';

const notification = (url: string) =>
  new Message({
    body: `<p>Comment text</p><p>&mdash;<br>Reply to this email directly, <a href="${url}">view it on GitHub</a>, or <a href="https://github.com/notifications/unsubscribe">unsubscribe</a>.</p>`,
  });

describe('findGitHubLink', function () {
  const opened = 'https://github.com/owner/repo/pull/12';
  const comment = 'https://github.com/owner/repo/pull/12#issuecomment-1001';
  const latest = 'https://github.com/owner/repo/pull/12#issuecomment-1002';

  it("returns the newest message's link", function () {
    const messages = [notification(opened), notification(comment), notification(latest)];
    expect(findGitHubLink(messages)).toEqual(latest);
  });

  it('skips newer messages without a link or with no body loaded yet', function () {
    const messages = [
      notification(opened),
      notification(comment),
      new Message({ body: null }),
      new Message({ body: '<p>Thanks, merging!</p>' }),
    ];
    expect(findGitHubLink(messages)).toEqual(comment);
  });

  it('returns the same link on repeated calls', function () {
    const messages = [notification(opened)];
    expect(findGitHubLink(messages)).toEqual(opened);
    expect(findGitHubLink(messages)).toEqual(opened);
  });

  it('unescapes &amp; in the link', function () {
    const messages = [
      notification(
        'https://github.com/owner/repo/pull/12?email_source=notifications&amp;email_token=abc#event-7'
      ),
    ];
    expect(findGitHubLink(messages)).toEqual(
      'https://github.com/owner/repo/pull/12?email_source=notifications&email_token=abc#event-7'
    );
  });

  it('returns null when no message has a link', function () {
    expect(findGitHubLink([new Message({ body: '<p>Hello</p>' })])).toBe(null);
    expect(findGitHubLink([])).toBe(null);
  });
});
