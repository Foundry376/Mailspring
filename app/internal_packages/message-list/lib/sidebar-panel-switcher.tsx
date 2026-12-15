import React from 'react';
import { webFrame } from 'electron';
import { localized } from 'mailspring-exports';
import { SVGIcons } from 'mailspring-component-kit';

interface SidebarPanelSwitcherProps {
  choices: { id: string; title: string }[];
  activeId: string;
  onSelect: (id: string) => void;
}

export const SidebarPanelSwitcher = ({
  choices,
  activeId,
  onSelect,
}: SidebarPanelSwitcherProps) => {
  const onOpenMenu = (event: React.MouseEvent) => {
    const { left, bottom } = event.currentTarget.getBoundingClientRect();
    const zoom = webFrame.getZoomFactor();
    require('@electron/remote')
      .Menu.buildFromTemplate([
        ...choices.map(({ id, title }) => ({
          label: title,
          type: 'radio',
          checked: id === activeId,
          click: () => onSelect(id),
        })),
        { type: 'separator' },
        {
          label: localized('Create a View…'),
          click: () => AppEnv.commands.dispatch('views:create-sidebar-view'),
        },
      ])
      .popup({ x: Math.round(left * zoom), y: Math.round((bottom + 4) * zoom) });
  };

  return (
    <button
      className="sidebar-panel-switcher"
      aria-haspopup="menu"
      // A clicked button that keeps focus gets a focus ring on the next j or k.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onOpenMenu}
    >
      <span className="panel-title">{choices.find((c) => c.id === activeId).title}</span>
      <SVGIcons.ChevronDown />
    </button>
  );
};
