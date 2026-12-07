import { inlineStyles } from '../src/browser/inline-styles';

describe('inlineStyles', () => {
  it('moves <style> rules onto the elements they match', () => {
    const out = inlineStyles(
      '<style>p { color: blue; } td.price { font-weight: bold; }</style>' +
        '<p>Hi</p><table><tr><td class="price">$5</td></tr></table>'
    );
    expect(out).toContain('<p style="color: blue;">Hi</p>');
    expect(out).toContain('<td class="price" style="font-weight: bold;">$5</td>');
  });

  // CKEditor 5 mail puts selector lists inside :is(). juice 11 split them at the
  // comma and its selector regex backtracked for ~40s, freezing the app on Reply.
  // https://community.getmailspring.com/t/14725, juice issue #587
  it('inlines selector lists inside :is() quickly', () => {
    const start = Date.now();
    const out = inlineStyles(
      '<style>:is(.ck-content-xyz table.table, i) { color: red; }</style><p>x</p><i>y</i>'
    );
    expect(Date.now() - start).toBeLessThan(1000);
    expect(out).toContain('<i style="color: red;">y</i>');
  });
});
