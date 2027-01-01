import React from 'react';
import { Block, Editor } from 'slate';
import { RetinaImg } from 'mailspring-component-kit';
import { localized, SanitizeTransformer } from 'mailspring-exports';
import { ComposerEditorPlugin } from './types';
import { BLOCKQUOTE_TYPE } from './base-block-plugins';

export const UNEDITABLE_TYPE = 'uneditable';
export const UNEDITABLE_TAGS = ['table', 'img', 'center', 'signature'];

// UneditableNode re-renders on every composer change, but SanitizeTransformer
// has no internal cache and a block's HTML rarely changes, so sanitizing inline
// would run DOMPurify on every keystroke. Memoize by the exact input string —
// the sanitizer is a pure function of (input, static config) — and bound the
// map so a long editing session with many distinct blocks can't grow it without
// limit.
const sanitizeCache = new Map<string, string>();
const SANITIZE_CACHE_MAX = 100;

function sanitizeUneditableHtml(raw: string): string {
  if (!raw) return '';
  const cached = sanitizeCache.get(raw);
  if (cached !== undefined) return cached;
  const clean = SanitizeTransformer.runSync(raw);
  // Map iterates in insertion order, so deleting the first key is FIFO eviction.
  if (sanitizeCache.size >= SANITIZE_CACHE_MAX) {
    sanitizeCache.delete(sanitizeCache.keys().next().value);
  }
  sanitizeCache.set(raw, clean);
  return clean;
}

function UneditableNode(props) {
  const { attributes, node, editor, targetIsHTML, isFocused, children } = props;
  // Sanitize at the rendering boundary rather than trusting data.html. Not every
  // path that produces an uneditable block runs it through the HTML deserializer
  // that would otherwise clean this value, so sanitize here before it reaches the
  // DOM. The result is memoized, so an already-clean value costs a map lookup
  // rather than a DOMPurify run. See GHSA-2x8h-f5qm-f779.
  const rawHtml = node.data.get ? node.data.get('html') : node.data.html;
  const __html = sanitizeUneditableHtml(rawHtml);

  if (targetIsHTML) {
    return <div dangerouslySetInnerHTML={{ __html }} />;
  }
  return (
    <div {...attributes} className={`uneditable custom-block ${isFocused && 'focused'}`}>
      <a
        className="uneditable-remove"
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          editor.removeNodeByKey(node.key);
        }}
      >
        <RetinaImg
          title={localized('Remove HTML')}
          name="image-cancel-button.png"
          mode={RetinaImg.Mode.ContentPreserve}
        />
      </a>
      <div dangerouslySetInnerHTML={{ __html }} />
      {/* This node below is necessary for selection of the uneditable block, and
      we also put the text content of the HTML in so that copy/paste works nicely. */}
      <div style={{ position: 'absolute', height: 0, overflow: 'hidden' }}>{children}</div>
    </div>
  );
}

function renderNode(props, editor: Editor = null, next = () => {}) {
  if (props.node.type === UNEDITABLE_TYPE) {
    return UneditableNode(props);
  }
  return next();
}

// Slate's default Enter moves from a void block to the next text node, which may not exist or may
// be inside collapsed quoted text, where typing is invisible. Insert a line to type on instead.
// Within a blockquote, the base block plugin handles Enter by breaking out of the quote.
function onKeyDown(event: React.KeyboardEvent, editor: Editor, next: () => void) {
  const { startBlock, selection, document } = editor.value;
  const isPlainEnter = event.key === 'Enter' && !event.metaKey && !event.ctrlKey;

  if (
    isPlainEnter &&
    selection.isCollapsed &&
    startBlock?.type === UNEDITABLE_TYPE &&
    !document.getClosest(startBlock.key, (n) => (n as Block).type === BLOCKQUOTE_TYPE)
  ) {
    event.preventDefault();
    editor.insertBlock('div');
    return;
  }
  return next();
}

const rules = [
  {
    deserialize(el: HTMLElement, next: (elements: NodeList) => any) {
      const tagName = el.tagName.toLowerCase();

      if (UNEDITABLE_TAGS.includes(tagName)) {
        // The captured HTML is later re-injected via dangerouslySetInnerHTML in
        // UneditableNode. Because this composer runs in a renderer with nodeIntegration,
        // any preserved <img onerror=...>, <iframe>, or <script> would execute with Node
        // access. Sanitize here so every input path (mailto, paste, drag-drop, programmatic)
        // is covered at the funnel.
        return {
          object: 'block',
          type: UNEDITABLE_TYPE,
          data: {
            html: SanitizeTransformer.runSync(el.outerHTML),
          },
          nodes: [],
        };
      }
    },
    serialize(obj: any, children: any) {
      if (obj.object !== 'block') return;
      return renderNode({ node: obj, children, targetIsHTML: true });
    },
  },
];

const plugins: ComposerEditorPlugin[] = [
  {
    renderNode,
    onKeyDown,
    rules,
  },
];

export default plugins;
