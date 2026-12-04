import { localized } from 'mailspring-exports';

export function confirm({
  message,
  detail,
  action,
  type = 'info',
}: {
  message: string;
  detail?: string;
  action: string;
  /** 'warning' shows the caution icon, for an action that's hard to undo. */
  type?: 'info' | 'warning';
}) {
  const chosen = require('@electron/remote').dialog.showMessageBoxSync(AppEnv.getCurrentWindow(), {
    type,
    message,
    detail,
    buttons: [localized('Cancel'), action],
  });
  return chosen === 1;
}
