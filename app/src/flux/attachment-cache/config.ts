import { RETENTION_DEFAULTS, RetentionSettings } from './retention-policy';

// Read on every pass, so a preference change applies without a restart.
export function retentionSettingsFromConfig(): RetentionSettings {
  const config = AppEnv.config;
  const read = (key: string, fallback: number) => {
    const value = config.get(`core.attachments.${key}`);
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    enabled: config.get('core.attachments.retentionEnabled') === true,
    maxGigabytes: read('retentionMaxGigabytes', RETENTION_DEFAULTS.maxGigabytes),
    maxAgeDays: read('retentionMaxDays', RETENTION_DEFAULTS.maxAgeDays),
  };
}
