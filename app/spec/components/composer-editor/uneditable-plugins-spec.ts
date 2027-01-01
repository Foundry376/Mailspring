import { Block, Editor } from 'slate';
import {
  schema,
  plugins,
  convertFromHTML,
  convertToHTML,
} from '../../../src/components/composer-editor/conversion';
import {
  UNEDITABLE_TAGS,
  UNEDITABLE_TYPE,
} from '../../../src/components/composer-editor/uneditable-plugins';
import { BLOCKQUOTE_TYPE } from '../../../src/components/composer-editor/base-block-plugins';

const UNEDITABLE_HTML: { [tag: string]: string } = {
  table: '<table><tbody><tr><td>cell</td></tr></tbody></table>',
  img: '<img src="https://example.com/a.png">',
  center: '<center>centered</center>',
  signature: '<signature>Sent from Mailspring</signature>',
};

function editorWithHTML(html: string) {
  const editor = new Editor({ plugins: [{ schema }, ...(plugins as any)] });
  editor.setValue(convertFromHTML(html));
  return editor;
}

function uneditableBlocks(editor: Editor) {
  return editor.value.document.getBlocksByType(UNEDITABLE_TYPE).toArray();
}

function pressEnter(editor: Editor) {
  editor.run('onKeyDown', {
    key: 'Enter',
    which: 13,
    nativeEvent: {},
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    preventDefault: () => {},
  });
}

/** @see onKeyDown in uneditable-plugins.tsx for why Enter needs special handling */
describe('Composer: pressing Enter on an uneditable block', () => {
  it('has an example for every uneditable tag', () => {
    expect(Object.keys(UNEDITABLE_HTML).sort()).toEqual([...UNEDITABLE_TAGS].sort());
  });

  for (const [tag, html] of Object.entries(UNEDITABLE_HTML)) {
    it(`starts a new line below <${tag}> at the end of a message`, () => {
      const editor = editorWithHTML(`<div>Hello</div>${html}`);
      editor.moveToEndOfDocument();
      pressEnter(editor);
      editor.insertText('after');

      const blocks = editor.value.document.getBlocks();
      expect(blocks.map((b) => b.type).toArray()).toEqual(['div', UNEDITABLE_TYPE, 'div']);
      expect(blocks.last().text).toEqual('after');
      expect(convertToHTML(editor.value)).toMatch(new RegExp(`<${tag}\\b.*after`));
    });
  }

  it('starts a new line between a signature and the quoted text of a reply', () => {
    const editor = editorWithHTML(
      `<div>Hello</div>${UNEDITABLE_HTML.signature}` +
        `<div class="gmail_quote_attribution">On Monday, Ann wrote:</div>` +
        `<blockquote class="gmail_quote">quoted</blockquote>`
    );
    editor.moveToStartOfNode(uneditableBlocks(editor)[0]);
    pressEnter(editor);
    editor.insertText('after');

    const blocks = editor.value.document.nodes.toArray() as Block[];
    expect(blocks.map((b) => b.text)).toEqual([
      'Hello',
      '',
      'after',
      'On Monday, Ann wrote:',
      'quoted',
    ]);
    expect(blocks[2].data.get('className')).toBeUndefined();
  });

  it('starts a new line between two uneditable blocks', () => {
    const editor = editorWithHTML(`${UNEDITABLE_HTML.table}${UNEDITABLE_HTML.signature}`);
    editor.moveToStartOfNode(uneditableBlocks(editor)[0]);
    pressEnter(editor);

    const types = editor.value.document.getBlocks().map((b) => b.type);
    expect(types.toArray()).toEqual([UNEDITABLE_TYPE, 'div', UNEDITABLE_TYPE]);
  });

  it('breaks out of a blockquote that ends with an uneditable block', () => {
    const editor = editorWithHTML(`<blockquote>quoted${UNEDITABLE_HTML.table}</blockquote>`);
    editor.moveToEndOfDocument();
    pressEnter(editor);
    editor.insertText('after');

    const { document, startBlock } = editor.value;
    expect(startBlock.text).toEqual('after');
    expect(
      document.getClosest(startBlock.key, (n) => (n as Block).type === BLOCKQUOTE_TYPE)
    ).toBeNull();
  });

  it('leaves an expanded selection alone', () => {
    const editor = editorWithHTML(`${UNEDITABLE_HTML.table}<div>Hello</div>`);
    const before = convertToHTML(editor.value);
    editor.moveToRangeOfDocument();
    pressEnter(editor);

    expect(convertToHTML(editor.value)).toEqual(before);
  });
});
