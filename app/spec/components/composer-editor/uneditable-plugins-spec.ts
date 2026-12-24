import { Editor } from 'slate';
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

const UNEDITABLE_HTML: { [tag: string]: string } = {
  table: '<table><tbody><tr><td>cell</td></tr></tbody></table>',
  img: '<img src="https://example.com/a.png">',
  center: '<center>centered</center>',
  signature: '<signature>Sent from Mailspring</signature>',
};

function pressEnterAtEnd(html: string) {
  const editor = new Editor({ plugins: [{ schema }, ...(plugins as any)] });
  editor.setValue(convertFromHTML(html));
  editor.moveToEndOfDocument();
  editor.run('onKeyDown', { key: 'Enter', preventDefault: () => {} });
  return editor;
}

describe('Composer: an uneditable block at the end of a message', () => {
  it('has an example for every uneditable tag', () => {
    expect(Object.keys(UNEDITABLE_HTML).sort()).toEqual([...UNEDITABLE_TAGS].sort());
  });

  /** @see onKeyDown in uneditable-plugins.tsx for why Enter needs special handling */
  for (const [tag, html] of Object.entries(UNEDITABLE_HTML)) {
    it(`starts a new line below <${tag}> on Enter`, () => {
      const editor = pressEnterAtEnd(`<div>Hello</div>${html}`);
      editor.insertText('after');

      const blocks = editor.value.document.getBlocks();
      expect(blocks.map((b) => b.type).toArray()).toEqual(['div', UNEDITABLE_TYPE, 'div']);
      expect(blocks.last().text).toEqual('after');
      expect(convertToHTML(editor.value)).toMatch(new RegExp(`<${tag}\\b.*after`));
    });
  }
});
