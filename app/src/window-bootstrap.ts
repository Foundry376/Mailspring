/* eslint import/first: 0 */
/* eslint prefer-spread: 0 */

// Extend the standard promise class a bit
import './promise-extensions';
import './safe-shell';

import AppEnvClass from './app-env';
window.AppEnv = new AppEnvClass();
AppEnv.startRootWindow();

// Workaround for focus getting cleared upon window creation. A modal opened during startup
// already has focus and keeps it.
const windowFocused = () => {
  window.removeEventListener('focus', windowFocused);
  return setTimeout(() => {
    const elt = document.getElementById('sheet-container');
    if (elt && document.activeElement === document.body) elt.focus();
  }, 0);
};
window.addEventListener('focus', windowFocused);
