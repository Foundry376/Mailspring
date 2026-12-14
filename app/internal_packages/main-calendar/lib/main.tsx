import React from 'react';
import { ipcRenderer } from 'electron';
import { Actions, WorkspaceStore, ComponentRegistry, localized } from 'mailspring-exports';
import { HasTutorialTip, NavRailItem } from 'mailspring-component-kit';
import {
  QuickEventButton,
  openQuickEventWhenShown,
  cancelQuickEventWhenShown,
} from './quick-event-button';
import { MailspringCalendar } from './core/mailspring-calendar';
import { CalendarSidebar } from './core/calendar-sidebar';
import { CalendarHeader } from './core/calendar-header';
import {
  EventRef,
  focusedOccurrenceForIcsuid,
  occurrenceStartUnix,
} from './core/calendar-data-source';
import { SidebarCalendarPanel } from './sidebar-calendar-panel';
import { CalendarAlerts } from './calendar-alerts';

type MenuItem = (typeof AppEnv.menu.template)[0];

const calendarMenu: MenuItem = {
  id: 'Calendar',
  label: localized('Calendar'),
  submenu: [
    {
      label: localized('New Event'),
      command: 'core:add-item',
    },
    { type: 'separator' },
    {
      label: localized('Delete Event'),
      command: 'core:delete-item',
    },
    { type: 'separator' },
    {
      label: localized('By Day'),
      command: 'calendar:view-day',
    },
    {
      label: localized('By Week'),
      command: 'calendar:view-week',
    },
    {
      label: localized('By Month'),
      command: 'calendar:view-month',
    },
    { type: 'separator' },
    {
      label: localized('Go to Today'),
      command: 'calendar:go-to-today',
    },
    {
      label: localized('Next'),
      command: 'calendar:navigate-next',
    },
    {
      label: localized('Previous'),
      command: 'calendar:navigate-previous',
    },
    { type: 'separator' },
    {
      label: localized('Find Events') + '...',
      command: 'core:focus-search',
    },
    { type: 'separator' },
    {
      label: localized('Refresh Calendars'),
      command: 'calendar:refresh-calendars',
    },
  ],
};

// Sent by the main process for application:show-calendar, from the Window menu or from an
// invitation's "View in Calendar" link in any window.
async function onShowCalendar(_event: Electron.IpcRendererEvent, focus?: EventRef) {
  if (WorkspaceStore.rootSheet() !== WorkspaceStore.Sheet.Calendar) {
    Actions.selectRootSheet(WorkspaceStore.Sheet.Calendar);
  }
  if (!focus) return;
  const occurrence = await focusedOccurrenceForIcsuid(focus, []);
  if (occurrence) {
    Actions.focusCalendarEvent({ id: occurrence.id, start: occurrenceStartUnix(occurrence) });
  }
}

// Sent by the main process for application:new-event, from the Dock or tray menu.
function onNewEvent() {
  // Requested first: the calendar's toolbar mounts while the sheet switches.
  openQuickEventWhenShown();
  if (WorkspaceStore.rootSheet() !== WorkspaceStore.Sheet.Calendar) {
    Actions.selectRootSheet(WorkspaceStore.Sheet.Calendar);
  }
  // The section being left can refuse, e.g. a contact with unsaved changes the user keeps editing.
  if (WorkspaceStore.rootSheet() !== WorkspaceStore.Sheet.Calendar) {
    cancelQuickEventWhenShown();
  }
}

const alerts = new CalendarAlerts((focus) => onShowCalendar(null, focus));

const CalendarNavRailItem = () => (
  <NavRailItem
    label={localized('Calendar')}
    iconName="ic-calendar-month.png"
    order={2}
    command="application:show-calendar"
    isActive={() => WorkspaceStore.rootSheet() === WorkspaceStore.Sheet.Calendar}
  />
);
CalendarNavRailItem.displayName = 'CalendarNavRailItem';

const CalendarNavRailItemWithTip = HasTutorialTip(CalendarNavRailItem, {
  title: localized('View calendars & contacts'),
  instructions: localized(
    'Switch between mail, calendars, and contacts in this left rail. Create events, reschedule and answer invitations without leaving Mailspring.'
  ),
});

export function activate() {
  WorkspaceStore.defineSheet(
    'Calendar',
    { root: true, menu: calendarMenu },
    { list: ['CalendarSidebar', 'CalendarContent'] }
  );

  ComponentRegistry.register(CalendarSidebar, {
    location: WorkspaceStore.Location.CalendarSidebar,
  });
  ComponentRegistry.register(MailspringCalendar, {
    location: WorkspaceStore.Location.CalendarContent,
  });
  ComponentRegistry.register(QuickEventButton, {
    location: WorkspaceStore.Location.CalendarSidebar.Toolbar,
  });
  ComponentRegistry.register(CalendarHeader, {
    location: WorkspaceStore.Location.CalendarContent.Toolbar,
  });
  ComponentRegistry.register(CalendarNavRailItemWithTip, { role: 'NavRail:Item' });
  ComponentRegistry.register(SidebarCalendarPanel, { role: 'MessageListSidebar:Panel' });

  ipcRenderer.on('show-calendar', onShowCalendar);
  ipcRenderer.on('new-event', onNewEvent);
  alerts.start();
}

export function deactivate() {
  ComponentRegistry.unregister(CalendarSidebar);
  ComponentRegistry.unregister(MailspringCalendar);
  ComponentRegistry.unregister(QuickEventButton);
  ComponentRegistry.unregister(CalendarHeader);
  ComponentRegistry.unregister(CalendarNavRailItemWithTip);
  ComponentRegistry.unregister(SidebarCalendarPanel);

  ipcRenderer.removeListener('show-calendar', onShowCalendar);
  ipcRenderer.removeListener('new-event', onNewEvent);
  alerts.dispose();
}
