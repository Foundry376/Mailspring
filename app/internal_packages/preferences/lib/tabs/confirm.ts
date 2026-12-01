import { localized } from 'mailspring-exports';

/** Asks a question attached to the window, and returns whether `action` was chosen. */
export function confirm({
  message,
  detail = '',
  action,
}: {
  message: string;
  detail?: string;
  action: string;
}) {
  const chosen = require('@electron/remote').dialog.showMessageBoxSync(AppEnv.getCurrentWindow(), {
    type: 'info',
    message,
    detail,
    buttons: [localized('Cancel'), action],
  });
  return chosen === 1;
}
