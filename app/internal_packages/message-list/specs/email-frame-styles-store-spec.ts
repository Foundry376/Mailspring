import { EmailFrameStylesStore } from '../lib/email-frame-styles-store';

describe('EmailFrameStylesStore', () => {
  let store: EmailFrameStylesStore;
  let coreSheet: HTMLStyleElement;
  let themeSheet: HTMLStyleElement;

  beforeEach(() => {
    coreSheet = document.createElement('style');
    coreSheet.setAttribute('source-path', '/static/style/email-frame.less');
    coreSheet.innerText = '.ignore-in-parent-frame body { font-family: test; }';
    document.head.appendChild(coreSheet);

    themeSheet = document.createElement('style');
    themeSheet.setAttribute('source-path', '/themes/example/email-frame.less');
    themeSheet.innerText = '.ignore-in-parent-frame body { font-size: 18px; color: pink; }';
    document.head.appendChild(themeSheet);

    store = new EmailFrameStylesStore();
  });

  afterEach(() => {
    store._unlistenToStyles();
    coreSheet.remove();
    themeSheet.remove();
  });

  const stylesFor = ({ adapt, themeIsDark }: { adapt: boolean; themeIsDark: boolean }) => {
    spyOn(AppEnv.config, 'get').andReturn(adapt);
    spyOn(AppEnv.themes, 'isActiveThemeDark').andReturn(themeIsDark);
    store._findStyles();
    return store.styles();
  };

  const PAGE = '#inbox-html-wrapper.has-background:not(.has-light-text)';

  it('keeps theme styles and resets legacy theme filters', () => {
    const { themeStyles, renderModeStyles } = stylesFor({ adapt: false, themeIsDark: true });

    expect(themeStyles).toContain('font-family: test');
    expect(themeStyles).toContain('font-size: 18px; color: pink;');
    expect(renderModeStyles).toContain('body { filter: none !important; }');
    expect(renderModeStyles).toContain('img { filter: none !important; }');
    expect(renderModeStyles).not.toContain('invert');
  });

  it('inverts only white-page emails when adapting in a dark theme', () => {
    const { renderModeStyles } = stylesFor({ adapt: true, themeIsDark: true });

    expect(renderModeStyles).toContain(`${PAGE} { filter: invert(100%) hue-rotate(180deg)`);
    expect(renderModeStyles).toContain(`${PAGE} img { filter: invert(100%) hue-rotate(180deg)`);
    expect(renderModeStyles).not.toContain('\nbody { filter: invert');
  });

  it('never inverts emails in a light theme', () => {
    const { renderModeStyles } = stylesFor({ adapt: true, themeIsDark: false });
    expect(renderModeStyles).not.toContain('invert');
  });
});
