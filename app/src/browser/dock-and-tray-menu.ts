import { MenuItemConstructorOptions } from 'electron';
import { localized } from '../intl';
import Application from './application';

/**
 * The shortcuts the macOS Dock menu and the system tray menu share: the main window's sections
 * in nav rail order, then the things you can create. Sections are added to the rail rarely
 * enough that this list is kept by hand rather than built from the rail's items.
 */
export function dockAndTrayMenuItems(application: Application): MenuItemConstructorOptions[] {
  const item = (label: string, command: string): MenuItemConstructorOptions => ({
    label,
    click: () => application.emit(command),
  });

  return [
    item(localized('Open %@', localized('Inbox')), 'application:show-inbox'),
    item(localized('Open %@', localized('Calendar')), 'application:show-calendar'),
    item(localized('Open %@', localized('Contacts')), 'application:show-contacts'),
    item(localized('Open %@', localized('Activity')), 'application:show-activity'),
    { type: 'separator' },
    item(localized('New Message'), 'application:new-message'),
    item(localized('New Event'), 'application:new-event'),
  ];
}
