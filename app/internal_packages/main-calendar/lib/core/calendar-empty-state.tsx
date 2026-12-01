import React from 'react';
import { ipcRenderer } from 'electron';
import { localized } from 'mailspring-exports';

export function CalendarEmptyState() {
  const onAddAccount = () => {
    ipcRenderer.send('command', 'application:add-account');
  };

  return (
    <div className="calendar-empty-state">
      <div className="calendar-empty-state-content">
        <h2 className="calendar-empty-state-title">{localized('No Calendars')}</h2>
        <p className="calendar-empty-state-message">
          {localized(
            'None of your connected accounts provide calendars. Mailspring supports calendars from Gmail and other providers with CalDAV support.'
          )}
        </p>
        <button className="btn btn-large btn-emphasis" onClick={onAddAccount}>
          {localized('Add a Calendar Account')}
        </button>
      </div>
    </div>
  );
}
