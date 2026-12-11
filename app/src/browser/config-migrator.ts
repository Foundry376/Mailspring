import Config from '../config';

export default class ConfigMigrator {
  config: Config;

  constructor(config: Config) {
    this.config = config;
  }

  migrate() {
    // `emailRenderMode: 'dark'` darkened emails before `adaptEmailsInDarkThemes` did.
    const legacyRenderMode = this.config.get('core.reading.emailRenderMode');
    if (legacyRenderMode !== undefined) {
      if (legacyRenderMode === 'dark') {
        this.config.set('core.appearance.adaptEmailsInDarkThemes', true);
      }
      this.config.unset('core.reading.emailRenderMode');
    }
  }
}
