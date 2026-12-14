import React from 'react';
import { localized } from 'mailspring-exports';
import { RovingTabIndexToolbar, SVGIcons } from 'mailspring-component-kit';

interface SidebarPanelSwitcherProps {
  choices: { id: string; title: string; isNew: boolean }[];
  activeId: string;
  onSelect: (id: string) => void;
}

export const SidebarPanelSwitcher = ({
  choices,
  activeId,
  onSelect,
}: SidebarPanelSwitcherProps) => {
  const [open, setOpen] = React.useState(false);
  const activeChoice = React.useRef<HTMLButtonElement>(null);

  // Not `autoFocus`, which runs before RovingTabIndexToolbar can see which button has focus.
  React.useEffect(() => {
    if (open) activeChoice.current.focus();
  }, [open]);

  // Keeps Esc and the arrow keys from also leaving the email or moving to another one.
  const onMenuKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === 'Escape') setOpen(false);
  };

  const onBlur = (event: React.FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
  };

  return (
    <div className="sidebar-panel-switcher" onBlur={onBlur}>
      <button className="active-panel" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="panel-title">{choices.find((c) => c.id === activeId).title}</span>
        <SVGIcons.ChevronDown />
        {choices.some((c) => c.isNew) && (
          <span className="new-dot" role="img" aria-label={localized('New')} />
        )}
      </button>
      {open && (
        <div className="panel-menu" onKeyDown={onMenuKeyDown}>
          <RovingTabIndexToolbar label={localized('Sidebar')} orientation="vertical">
            {choices.map(({ id, title, isNew }) => (
              <button
                key={id}
                ref={id === activeId ? activeChoice : undefined}
                aria-pressed={id === activeId}
                onClick={() => {
                  setOpen(false);
                  onSelect(id);
                }}
              >
                <span className="panel-check">{id === activeId && <SVGIcons.Check />}</span>
                <span className="panel-title">{title}</span>
                {isNew && <span className="new-badge">{localized('New')}</span>}
              </button>
            ))}
          </RovingTabIndexToolbar>
        </div>
      )}
    </div>
  );
};
