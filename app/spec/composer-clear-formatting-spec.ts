import { Editor } from 'slate';
import { clearTextFormatting } from '../src/components/composer-editor/base-mark-plugins';
import { convertFromHTML } from '../src/components/composer-editor/conversion';

function editorWithFormatting() {
  return new Editor({
    value: convertFromHTML(
      '<div><b><font color="#ff0000" size="5"><a href="https://example.com/">red link</a></font></b>' +
        '<i><font color="#0000ff"> blue</font></i></div>'
    ),
    plugins: [],
    onChange: () => {},
  });
}

describe('clearTextFormatting', () => {
  it('clears mixed formatting across a real Slate selection', () => {
    const editor = editorWithFormatting();
    editor.moveToRangeOfDocument();
    clearTextFormatting(editor);

    const marks = editor.value.document.getMarks();
    expect(marks.size).toBe(1);
    expect(marks.first().type).toBe('link');
    expect(marks.first().data.get('href')).toBe('https://example.com/');
    expect(editor.value.document.text).toBe('red link blue');
  });

  it('makes text typed right after a link plain, and leaves the link as it was', () => {
    const editor = editorWithFormatting();
    editor.moveTo(editor.value.document.getFirstText().key as any, 'red link'.length);
    clearTextFormatting(editor);
    editor.insertText('X');
    editor.moveAnchorBackward(1);

    expect(editor.value.document.text).toBe('red linkX blue');
    expect(editor.value.marks.size).toBe(0);
    const linked = editor.value.document
      .getTexts()
      .flatMap((t) => t.getLeaves())
      .filter((leaf) => leaf.marks.some((m) => m.type === 'link'))
      .map((leaf) => leaf.text);
    expect(linked.toArray()).toEqual(['red link']);
  });
});
