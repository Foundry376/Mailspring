import React from 'react';
import { localized } from 'mailspring-exports';
import { Editor } from 'slate';
import {
  IEditorToolbarConfigItem,
  BuildToggleButton,
  BuildColorPicker,
  BuildFontPicker,
  safeActiveMarks,
} from './toolbar-component-factories';

import BaseBlockPlugins from './base-block-plugins';
import { LINK_TYPE } from './link-plugins';
import { ComposerEditorPlugin, Rule } from './types';

export const DEFAULT_FONT_SIZE = 2;
export const DEFAULT_FONT_OPTIONS = [
  { name: localized('Small'), value: 1 },
  { name: localized('Normal'), value: 2 },
  { name: localized('Large'), value: 4 },
  { name: localized('Huge'), value: 6 },
];

export const DEFAULT_FONT_FACE = 'sans-serif';
export const DEFAULT_FONT_FACE_OPTIONS = [
  { name: 'Sans Serif', value: 'sans-serif' },
  { name: 'Serif', value: 'serif' },
  { name: 'Fixed Width', value: 'monospace' },
  { name: 'Comic Sans MS', value: 'comic sans ms' },
  { name: 'Garamond', value: 'garamond' },
  { name: 'Georgia', value: 'georgia' },
  { name: 'Tahoma', value: 'tahoma' },
  { name: 'Trebuchet MS', value: 'trebuchet ms' },
  { name: 'Verdana', value: 'verdana' },
];

const PT_TO_SIZE = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 3, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 7];

let plugins = null;

function isNeutralDefaultColor(color: string) {
  const normalized = color.toLowerCase().replace(/\s/g, '');

  if (['black', 'white', 'transparent'].includes(normalized)) return true;

  const shortHex = normalized.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  const longHex = normalized.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  const rgb = normalized.match(
    /^rgba?\((\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(?:,[^)]+)?\)$/i
  );

  let channels: number[] = null;
  if (shortHex) {
    channels = shortHex.slice(1).map((channel) => parseInt(channel + channel, 16));
  } else if (longHex) {
    channels = longHex.slice(1).map((channel) => parseInt(channel, 16));
  } else if (rgb) {
    channels = rgb.slice(1, 4).map(Number);
  }

  if (!channels) return false;

  const darkest = Math.min(...channels);
  const lightest = Math.max(...channels);
  const isNeutral = lightest - darkest <= 12;

  // Near-black and near-white colors are commonly the source page's default text
  // color. Preserving them when pasting from a page using the opposite color scheme
  // can make the sent email unreadable (for example near-white text copied from a
  // dark-themed web app, landing on a light message background). Mailspring does not
  // preserve source backgrounds, so these colors cannot be safely treated as
  // intentional formatting.
  return isNeutral && (lightest <= 32 || darkest >= 223);
}

function isMeaningfulColor(color: string, el: HTMLElement) {
  if (!color) return false;

  if (isNeutralDefaultColor(color)) return false;

  const isOwnHTML = (el.style.fontFamily || '').includes('Nylas-Pro');
  if (isOwnHTML && color === AppEnv.themes.getEmailTextColor()) return false;

  return true;
}

function isMeaningfulFontSize(size: number) {
  return size && size / 1 !== DEFAULT_FONT_SIZE;
}

function isMeaningfulFontStyle(style: string) {
  return style && style !== '14px';
}

export const MARK_CONFIG: {
  [key: string]: IEditorToolbarConfigItem;
} = {
  bold: {
    type: 'bold',
    tagNames: ['b', 'strong'],
    render: (props) => <strong>{props.children}</strong>,
    button: {
      isActive: (value) => safeActiveMarks(value).some((m) => m.type === MARK_CONFIG.bold.type),
      onToggle: (editor) => editor.toggleMark(MARK_CONFIG.bold.type),
      iconClass: 'fa fa-bold',
    },
  },
  italic: {
    type: 'italic',
    tagNames: ['em', 'i'],
    render: (props) => <em>{props.children}</em>,
    button: {
      isActive: (value) => safeActiveMarks(value).some((m) => m.type === MARK_CONFIG.italic.type),
      onToggle: (editor) => editor.toggleMark(MARK_CONFIG.italic.type),
      iconClass: 'fa fa-italic',
    },
  },
  underline: {
    type: 'underline',
    tagNames: ['u'],
    render: (props) => <u>{props.children}</u>,
    button: {
      isActive: (value) =>
        safeActiveMarks(value).some((m) => m.type === MARK_CONFIG.underline.type),
      onToggle: (editor) => editor.toggleMark(MARK_CONFIG.underline.type),
      iconClass: 'fa fa-underline',
    },
  },

  strike: {
    type: 'strike',
    tagNames: ['strike', 's', 'del'],
    render: (props) => <strike>{props.children}</strike>,
    button: {
      isActive: (value) => safeActiveMarks(value).some((m) => m.type === MARK_CONFIG.strike.type),
      onToggle: (editor) => editor.toggleMark(MARK_CONFIG.strike.type),
      iconClass: 'fa fa-strikethrough',
    },
  },

  codeInline: {
    type: 'codeInline',
    tagNames: ['code'],
    render: (props) => <code spellCheck={false}>{props.children}</code>,
  },

  color: {
    type: 'color',
    tagNames: [],
    render: ({ children, mark }) => (
      <span style={{ color: mark.data.value || mark.data.get('value') }}>{children}</span>
    ),
  },
  size: {
    type: 'size',
    tagNames: [],
    render: ({ children, mark, targetIsHTML }) => {
      let v = mark.data.value || mark.data.get('value');

      // we don't apply any font size if the font size is the default value,
      // so other clients also show it in their default size of choice.
      if (v === DEFAULT_FONT_SIZE) {
        v = undefined;
      }
      return typeof v === 'string' ? (
        <font style={{ fontSize: v }}>{children}</font>
      ) : (
        <font size={v}>{children}</font>
      );
    },
  },
  face: {
    type: 'face',
    tagNames: [],
    render: ({ children, mark }) => (
      <font style={{ fontFamily: mark.data.value || mark.data.get('value') }}>{children}</font>
    ),
  },
};

function renderMark(props, editor: Editor = null, next = () => {}) {
  const config = MARK_CONFIG[props.mark.type];
  return config && config.render ? config.render(props) : next();
}

const rules: Rule[] = [
  {
    deserialize(el, next) {
      const marks = [];
      const tagName = el.tagName.toLowerCase();
      const config = Object.values(MARK_CONFIG).find((m) => m.tagNames.includes(tagName));

      if (config) {
        return {
          object: 'mark',
          type: config.type,
          nodes: next(el.childNodes),
        };
      }
      if (el instanceof HTMLElement && el.style && isMeaningfulColor(el.style.color, el)) {
        marks.push({
          object: 'mark',
          type: 'color',
          data: { value: el.style.color },
        });
      }
      if (el instanceof HTMLElement && el.style && isMeaningfulFontStyle(el.style.fontSize)) {
        marks.push({
          object: 'mark',
          type: 'size',
          data: { value: el.style.fontSize },
        });
      }
      if (el instanceof HTMLElement && el.style && el.style.fontFamily) {
        marks.push({
          object: 'mark',
          type: 'face',
          data: { value: el.style.fontFamily },
        });
      }
      if (
        ['font', 'p', 'div', 'span'].includes(tagName) &&
        isMeaningfulColor(el.getAttribute('color'), el as HTMLElement)
      ) {
        marks.push({
          object: 'mark',
          type: 'color',
          data: { value: el.getAttribute('color') },
        });
      }
      if (tagName === 'font' && el.getAttribute('size')) {
        const size = Math.max(1, Math.min(6, Number(el.getAttribute('size'))));
        if (isMeaningfulFontSize(size)) {
          marks.push({
            object: 'mark',
            type: 'size',
            data: { value: size },
          });
        }
      }
      if (tagName === 'font' && el.getAttribute('face')) {
        marks.push({
          object: 'mark',
          type: 'face',
          data: { value: el.getAttribute('face') },
        });
      }

      if (marks.length) {
        // we are going to return a value! This means other plugins won't
        // have a chance to execute on this node in the DOM. But we may want
        // plugins (eg link-plugin), to add more marks. Manually run them
        // and collect any additional marks:
        plugins = plugins || require('./conversion').plugins;
        const subsequentPlugins = plugins.slice(plugins.findIndex((p) => p.rules === rules) + 1);
        for (const p of subsequentPlugins) {
          for (const { deserialize } of p.rules || []) {
            const result = deserialize && deserialize(el, () => []);
            if (result && result.object === 'mark') {
              if (result.object.nodes && result.object.nodes.length) {
                console.warn(
                  'base-mark-plugin does not look at nested marks from subsequent plugins'
                );
              }
              marks.push(result);
            }
          }
        }

        // convert array of marks into a tree. If the marks are on a BLOCK
        // tagname, also nest the marks within the block node that would
        // have been created, since the block will not be created if we return
        // a value.
        let block = null;
        for (const plugin of BaseBlockPlugins) {
          if (block) break;
          if (!plugin.rules) continue;
          for (const { deserialize } of plugin.rules) {
            block = deserialize(el, next);
            if (block) {
              break;
            }
          }
        }
        const root = marks[0];
        let tail = root;
        for (let x = 1; x < marks.length; x++) {
          tail.nodes = [marks[x]];
          tail = tail.nodes[0];
        }
        tail.nodes = block ? [block] : next(el.childNodes);
        return root;
      }
    },
    serialize(obj: any, children: any) {
      if (obj.object !== 'mark') return;
      return renderMark({ mark: obj, children, targetIsHTML: true });
    },
  },
];

/**
 * Clears the formatting of the selected text but keeps its links, which have their own toolbar
 * button. At a caret it clears every pending mark, link included, so text typed right after a
 * link comes out plain (#603); the link's own text is unchanged.
 */
export function clearTextFormatting(editor: Editor) {
  const { marks, selection } = editor.value;
  marks
    .filter((mark) => selection.isCollapsed || mark.type !== LINK_TYPE)
    .forEach((mark) => editor.removeMark(mark));
  editor.focus();
}

const ClearFormattingButton = ({ editor, className }: any) => {
  const clearFormatting = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    clearTextFormatting(editor);
  };

  return (
    <button
      className={className}
      onMouseDown={clearFormatting}
      title={localized('Clear Formatting')}
    >
      <i className="fa fa-eraser" />
    </button>
  );
};

const BaseMarkPlugin: ComposerEditorPlugin = {
  onKeyDown: (event, editor, next) => {
    // Slate's Windows keymap only handles Ctrl+Y. Consume the shifted shortcut
    // before Chromium redoes an edit in another field in the same frame.
    if (
      event.ctrlKey &&
      event.shiftKey &&
      !event.altKey &&
      !event.metaKey &&
      event.key.toLowerCase() === 'z'
    ) {
      event.preventDefault();
      return editor.redo();
    }
    return next();
  },
  toolbarComponents: []
    .concat(
      Object.values(MARK_CONFIG)
        .filter((m) => m.button)
        .map(BuildToggleButton)
    )
    .concat([
      ClearFormattingButton,
      BuildColorPicker({ type: 'color', default: '#000000' }),
      BuildFontPicker({
        type: 'face',
        default: DEFAULT_FONT_FACE,
        options: DEFAULT_FONT_FACE_OPTIONS,
        convert: (provided) => {
          let opt = null;
          let score = 10000;
          for (const aopt of DEFAULT_FONT_FACE_OPTIONS) {
            const i = provided.toLowerCase().indexOf(aopt.value);
            if (i >= 0 && i < score) {
              score = i;
              opt = aopt;
            }
          }
          return opt ? opt.value : 'sans-serif';
        },
      }),
      BuildFontPicker({
        type: 'size',
        iconClass: 'fa fa-text-height',
        default: DEFAULT_FONT_SIZE,
        options: DEFAULT_FONT_OPTIONS,
        convert: (provided) => {
          if (typeof provided === 'string') {
            let size = 2;
            if (provided.endsWith('px')) {
              // 16px = 12pt
              size = PT_TO_SIZE[Math.round((Number(provided.replace('px', '')) / 1) * 0.75)];
            }
            if (provided.endsWith('em')) {
              // 1em = 12pt
              size = PT_TO_SIZE[Math.round(Number(provided.replace('em', '')) * 12)];
            }
            if (provided.endsWith('pt')) {
              size = PT_TO_SIZE[Math.round(Number(provided.replace('pt', '')) * 1)];
            }
            const opt = DEFAULT_FONT_OPTIONS.find(({ value }) => value >= size);
            return opt ? opt.value : 2;
          }
          return provided;
        },
      }),
    ]),
  renderMark,
  appCommands: {
    'contenteditable:bold': (event, editor) => editor.toggleMark(MARK_CONFIG.bold.type),
    'contenteditable:underline': (event, editor) => editor.toggleMark(MARK_CONFIG.underline.type),
    'contenteditable:italic': (event, editor) => editor.toggleMark(MARK_CONFIG.italic.type),
  },
  rules,
};

const exportedPlugins: ComposerEditorPlugin[] = [BaseMarkPlugin];

export default exportedPlugins;
