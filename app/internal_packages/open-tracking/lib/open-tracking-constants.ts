import plugin from '../package.json';

export const PLUGIN_NAME = plugin.title;
export const PLUGIN_ID = plugin.name;
export const PLUGIN_URL = plugin.serverUrl[AppEnv.config.get('env')];

// The metadata a draft carries while open tracking is on, before sending fills in the rest.
export const ENABLED_METADATA = { open_count: 0, open_data: [] };
