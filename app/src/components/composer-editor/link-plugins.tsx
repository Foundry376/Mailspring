import React from 'react';

import { Mark, Editor, Value } from 'slate';
import AutoReplace from 'slate-auto-replace';
import { RegExpUtils } from 'mailspring-exports';

import { BLOCKQUOTE_TYPE, EditListPlugin } from './base-block-plugins';
import { BuildMarkButtonWithValuePicker, safeActiveMarks } from './toolbar-component-factories';
import { ComposerEditorPlugin } from './types';

export const LINK_TYPE = 'link';

const isLinkMark = (mark: Mark) => mark.type === LINK_TYPE;

function onPaste(event: React.ClipboardEvent, editor: Editor, next: () => void) {
  const html = event.clipboardData.getData('text/html');
  const plain = event.clipboardData.getData('text/plain');
  const regex = RegExpUtils.urlRegex({ matchStartOfString: true, matchTailOfString: true });
  if (!html && plain && plain.match(regex)) {
    const mark = Mark.create({ type: LINK_TYPE, data: { href: plain } });
    editor.addMark(mark).insertText(plain).removeMark(mark);
  } else {
    return next();
  }
}

// Punctuation that commonly follows a URL in prose, e.g. "(see https://example.com)".
// `;` is left out because it can end a query string.
const TRAILING_PUNCTUATION = `[)\\]}>.,!?:'"]*`;

// Matches a URL right before the cursor, optionally followed by trailing punctuation.
// It keeps the `g` flag: slate-auto-replace uses String.match and deletes every
// captured group it gets back, so the match must come back without groups.
export const URL_BEFORE_CURSOR_REGEX = new RegExp(
  `${RegExpUtils.urlRegex().source}${TRAILING_PUNCTUATION}$`,
  'gi'
);

// Same idea for email addresses, e.g. "(bob@example.com)" or "mail bob@example.com.".
// The address still has to start a word, but may be preceded by an opening bracket
// or quote. None of those characters are valid in the local part.
export const EMAIL_BEFORE_CURSOR_REGEX = new RegExp(
  `(?:^|\\s)[(\\[<"]*${RegExpUtils.emailRegex().source}${TRAILING_PUNCTUATION}$`,
  'g'
);

export function splitTrailingPunctuation(text: string) {
  const match = RegExpUtils.urlRegex({ matchStartOfString: true }).exec(text);
  const link = match ? match[0] : text;
  return { leading: '', link, trailing: text.slice(link.length) };
}

export function splitEmailPunctuation(text: string) {
  const match = RegExpUtils.emailRegex().exec(text);
  if (!match) return { leading: '', link: text, trailing: '' };
  const link = match[0];
  return {
    leading: text.slice(0, match.index),
    link,
    trailing: text.slice(match.index + link.length),
  };
}

const BARE_EMAIL_REGEX = new RegExp(`^${RegExpUtils.emailRegex().source}$`);

type LinkSplitter = (text: string) => { leading: string; link: string; trailing: string };

function isListEnter(event: React.KeyboardEvent, value: Value) {
  return (
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !!value.startBlock &&
    !!EditListPlugin.utils.getCurrentList(value) &&
    // The quote handler takes precedence over the list handler.
    !value.document.getClosest(
      value.selection.focus.key,
      (node) => node.object === 'block' && node.type === BLOCKQUOTE_TYPE
    )
  );
}

function buildAutoReplaceHandler(hrefPrefix: string, split: LinkSplitter) {
  return function (editor: Editor, event: React.KeyboardEvent, matches) {
    const { value } = editor;
    const matched = matches.before[0];
    const listEnter = isListEnter(event, value);
    const separator = listEnter ? '' : TriggerKeyValues[event.key];
    if (listEnter) {
      const end = value.selection.start.offset;
      if (value.startText.getMarksBetweenOffsets(end - matched.length, end).some(isLinkMark)) {
        return;
      }
    }
    if (safeActiveMarks(value).some(isLinkMark)) {
      if (separator) editor.insertText(separator);
      return;
    }

    const { leading, link, trailing } = split(matched);
    // urlRegex also accepts a scheme-less user@host, which needs mailto: to work.
    const href = BARE_EMAIL_REGEX.test(link) ? `mailto:${link}` : hrefPrefix + link;
    const mark = Mark.create({ type: LINK_TYPE, data: { href } });
    editor
      .deleteBackward(matched.length)
      .insertText(leading)
      .addMark(mark)
      .insertText(link)
      .removeMark(mark);
    if (trailing || separator) editor.insertText(trailing + separator);
  };
}

function renderMark({ mark, children, targetIsHTML }, editor: Editor = null, next = () => {}) {
  if (mark.type !== LINK_TYPE) {
    return next();
  }
  const href = mark.data.href || mark.data.get('href');
  if (targetIsHTML) {
    return (
      <a href={href} title={href}>
        {children}
      </a>
    );
  } else {
    return (
      <span
        className="link"
        title={href}
        spellCheck={false}
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.altKey) {
            AppEnv.windowEventHandler.openLink({ href, metaKey: e.metaKey });
          }
        }}
      >
        {children}
      </span>
    );
  }
}

const rules = [
  {
    deserialize(el: HTMLElement, next: (elements: NodeList) => any) {
      if (el.tagName.toLowerCase() === 'a') {
        return {
          object: 'mark',
          type: LINK_TYPE,
          nodes: next(el.childNodes),
          data: {
            href: el.getAttribute('href'),
          },
        };
      }
    },
    serialize(obj: any, children: any) {
      if (obj.object !== 'mark') return;
      return renderMark({ mark: obj, children, targetIsHTML: true });
    },
  },
];

const TriggerKeyValues = {
  ' ': ' ',
  Enter: '\n',
  Return: '\n',
};

const autoReplaceEmail = AutoReplace({
  trigger: (e) => !!TriggerKeyValues[e.key],
  before: EMAIL_BEFORE_CURSOR_REGEX,
  change: buildAutoReplaceHandler('mailto:', splitEmailPunctuation),
});

const autoReplaceURL = AutoReplace({
  trigger: (e) => !!TriggerKeyValues[e.key],
  before: URL_BEFORE_CURSOR_REGEX,
  change: buildAutoReplaceHandler('', splitTrailingPunctuation),
});

const BaseLinkPlugin: ComposerEditorPlugin = {
  toolbarComponents: [
    BuildMarkButtonWithValuePicker({
      type: LINK_TYPE,
      field: 'href',
      iconClassOn: 'fa fa-link',
      iconClassOff: 'fa fa-link',
      placeholder: 'http://',
    }),
  ],
  onPaste: onPaste as any,
  onKeyDown: function onKeyDown(event: React.KeyboardEvent, editor: Editor, next: () => void) {
    // ensure space and enter always terminate links
    if (!['Space', 'Enter', ' ', 'Return'].includes(event.key)) {
      return next();
    }
    const listEnter = isListEnter(event, editor.value);
    const mark = safeActiveMarks(editor.value).find(isLinkMark);
    if (mark) {
      editor.removeMark(mark);
    }

    // AutoReplace stops after a match; list Enter still needs to reach the list handler.
    const afterAutoReplace = listEnter ? () => {} : next;
    const result = autoReplaceEmail.onKeyDown(event, editor, () =>
      autoReplaceURL.onKeyDown(event, editor, afterAutoReplace)
    );
    if (!listEnter) return result;

    const previousTextKey = editor.value.selection.start.key;
    const listResult = next();
    const { startText } = editor.value;
    // Slate copies the link mark onto the empty leaf when splitting at the end of a link.
    if (startText && startText.key !== previousTextKey && startText.text === '') {
      for (const mark of startText.getMarksAsArray().filter(isLinkMark)) {
        editor.removeMarkByKey(startText.key, 0, 0, mark);
      }
    }
    return listResult;
  },
  renderMark: ({ mark, children, targetIsHTML }, editor, next) => {
    return renderMark({ mark, children, targetIsHTML }, editor, next);
  },
  rules,
  appCommands: {
    'contenteditable:insert-link': (event, editor) => {
      // want to see a hack? here you go!
      // 1: find our container and then find the link toolbar icon - this approach
      // ensures we get the link button in the /current/ composer.
      const linkButton = (event.target as HTMLElement)
        .closest('.RichEditor-root')
        .querySelector('.fa.fa-link')
        .closest('button');

      // 2: click it.
      if (linkButton) {
        linkButton.dispatchEvent(
          new MouseEvent('mousedown', {
            view: window,
            bubbles: true,
            cancelable: true,
          })
        );
      }
      return editor;
    },
  },
};

export default [BaseLinkPlugin];
