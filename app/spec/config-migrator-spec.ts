import ConfigMigrator from '../src/browser/config-migrator';

describe('ConfigMigrator', () => {
  const migrate = (values: Record<string, unknown>) => {
    const config = {
      get: (key: string) => values[key],
      set: (key: string, value: unknown) => (values[key] = value),
      unset: (key: string) => delete values[key],
    };
    new ConfigMigrator(config as any).migrate();
    return values;
  };

  it('turns on dark-theme adaptation for the dark email render mode', () => {
    expect(migrate({ 'core.reading.emailRenderMode': 'dark' })).toEqual({
      'core.appearance.adaptEmailsInDarkThemes': true,
    });
  });

  it('drops the other email render modes without turning adaptation on', () => {
    expect(migrate({ 'core.reading.emailRenderMode': 'light' })).toEqual({});
    expect(migrate({ 'core.reading.emailRenderMode': 'theme' })).toEqual({});
  });

  it('leaves a choice made with the new setting alone', () => {
    expect(migrate({ 'core.appearance.adaptEmailsInDarkThemes': true })).toEqual({
      'core.appearance.adaptEmailsInDarkThemes': true,
    });
  });
});
