import { Editor } from 'slate';
import {
  convertFromHTML,
  convertToHTML,
  plugins,
} from '../../../src/components/composer-editor/conversion';
import {
  EMAIL_BEFORE_CURSOR_REGEX,
  URL_BEFORE_CURSOR_REGEX,
  splitEmailPunctuation,
  splitTrailingPunctuation,
} from '../../../src/components/composer-editor/link-plugins';

// slate-auto-replace runs String.match(before) on the text before the cursor.
const matchBeforeCursor = (text: string, regex = URL_BEFORE_CURSOR_REGEX) => {
  const match = text.match(regex);
  return match ? match[0].replace(/^\s+/, '') : null;
};
const matchEmail = (text: string) => matchBeforeCursor(text, EMAIL_BEFORE_CURSOR_REGEX);

describe('composer URL autolinking', () => {
  it('links a URL followed by a closing parenthesis and keeps the parenthesis as text', () => {
    const matched = matchBeforeCursor('(see https://example.com/page)');
    expect(splitTrailingPunctuation(matched)).toEqual({
      leading: '',
      link: 'https://example.com/page',
      trailing: ')',
    });
  });

  it('links a URL followed by sentence punctuation', () => {
    expect(splitTrailingPunctuation(matchBeforeCursor('go to https://example.com.'))).toEqual({
      leading: '',
      link: 'https://example.com',
      trailing: '.',
    });
    expect(splitTrailingPunctuation(matchBeforeCursor('https://example.com/a?b=c),'))).toEqual({
      leading: '',
      link: 'https://example.com/a?b=c',
      trailing: '),',
    });
  });

  it('keeps a closing parenthesis that belongs to the URL', () => {
    const link = 'https://en.wikipedia.org/wiki/Mercury_(planet)';
    expect(splitTrailingPunctuation(matchBeforeCursor(link))).toEqual({
      leading: '',
      link,
      trailing: '',
    });
    expect(splitTrailingPunctuation(matchBeforeCursor(`(see ${link}).`))).toEqual({
      leading: '',
      link,
      trailing: ').',
    });
  });

  it('still links a URL with nothing after it', () => {
    expect(splitTrailingPunctuation(matchBeforeCursor('plain https://example.com'))).toEqual({
      leading: '',
      link: 'https://example.com',
      trailing: '',
    });
  });

  it('does not match text without a URL', () => {
    expect(matchBeforeCursor('no url here)')).toBe(null);
  });
});

describe('composer email autolinking', () => {
  it('links an email followed by sentence punctuation', () => {
    expect(splitEmailPunctuation(matchEmail('Email me at bob@example.com.'))).toEqual({
      leading: '',
      link: 'bob@example.com',
      trailing: '.',
    });
    expect(splitEmailPunctuation(matchEmail('bob@example.com,'))).toEqual({
      leading: '',
      link: 'bob@example.com',
      trailing: ',',
    });
  });

  it('links an email wrapped in parentheses or quotes and keeps them as text', () => {
    expect(splitEmailPunctuation(matchEmail('write to (bob@example.com)'))).toEqual({
      leading: '(',
      link: 'bob@example.com',
      trailing: ')',
    });
    expect(splitEmailPunctuation(matchEmail('"bob@example.com"'))).toEqual({
      leading: '"',
      link: 'bob@example.com',
      trailing: '"',
    });
  });

  it('still links a plain email and ignores emails inside words', () => {
    expect(splitEmailPunctuation(matchEmail('hi bob@example.com'))).toEqual({
      leading: '',
      link: 'bob@example.com',
      trailing: '',
    });
    expect(matchEmail('https://user@example.com/a')).toBe(null);
    expect(matchEmail('no email here.')).toBe(null);
  });
});

describe('Enter after a link in a list', () => {
  function editorWith(html: string) {
    const editor = new Editor({
      plugins: plugins as any,
      value: convertFromHTML(html),
    });
    editor.moveToEndOfDocument();
    return editor;
  }

  function pressEnter(editor: Editor, modifiers: { shiftKey?: boolean; ctrlKey?: boolean } = {}) {
    editor.run('onKeyDown', { key: 'Enter', preventDefault: () => {}, ...modifiers });
  }

  function draftItems(editor: Editor, selector = 'ul:first-of-type > li') {
    const draft = new DOMParser().parseFromString(convertToHTML(editor.value), 'text/html');
    return Array.from(draft.querySelectorAll(selector), (item) => ({
      text: item.textContent,
      hrefs: Array.from(item.querySelectorAll('a'), (link) => link.getAttribute('href')),
      breaks: item.querySelectorAll('br').length,
    }));
  }

  it('starts a new bullet and leaves its text unlinked when the caret returns to it', () => {
    const editor = editorWith('<ul><li>See https://example.com</li></ul>');
    pressEnter(editor);
    editor.moveToStartOfDocument().moveToEndOfDocument().insertText('Next point');

    expect(draftItems(editor)).toEqual([
      { text: 'See https://example.com', hrefs: ['https://example.com'], breaks: 0 },
      { text: 'Next point', hrefs: [], breaks: 0 },
    ]);
  });

  it('keeps the destination of a link followed by punctuation', () => {
    const editor = editorWith(
      '<ul><li><a href="https://example.org/actual">https://example.com</a>.</li></ul>'
    );
    pressEnter(editor);
    editor.insertText('Next point');

    expect(draftItems(editor)).toEqual([
      { text: 'https://example.com.', hrefs: ['https://example.org/actual'], breaks: 0 },
      { text: 'Next point', hrefs: [], breaks: 0 },
    ]);
  });

  ['Shift', 'Ctrl'].forEach((modifier) => {
    it(`keeps ${modifier}+Enter after a link in the same bullet`, () => {
      const editor = editorWith('<ul><li>See https://example.com</li></ul>');
      pressEnter(editor, modifier === 'Shift' ? { shiftKey: true } : { ctrlKey: true });
      editor.insertText('Next point');

      expect(draftItems(editor)).toEqual([
        { text: 'See https://example.comNext point', hrefs: ['https://example.com'], breaks: 1 },
      ]);
    });
  });

  it('keeps the line break after a link in a quoted list', () => {
    const editor = editorWith('<blockquote><ul><li>See https://example.com</li></ul></blockquote>');
    pressEnter(editor);
    editor.insertText('Next point');

    expect(draftItems(editor, 'blockquote ul > li')).toEqual([
      { text: 'See https://example.comNext point', hrefs: ['https://example.com'], breaks: 1 },
    ]);
  });
});
