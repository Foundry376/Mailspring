import React from 'react';
import { isRTL } from 'mailspring-exports';
import { RetinaImg } from './retina-img';

interface PanelBackButtonProps {
  label: string;
  title?: string;
  onClick: () => void;
}

/** The "‹ Agenda" at the top of a side panel, back to the list its content was opened from. */
export const PanelBackButton = ({ label, title, onClick }: PanelBackButtonProps) => (
  <button className="btn-bare panel-back-button" title={title} onClick={onClick}>
    <RetinaImg
      name="sheet-back.png"
      mode={RetinaImg.Mode.ContentIsMask}
      // Drawn for a 32px toolbar button; a panel's header row is 24px.
      style={{
        width: 24,
        height: 24,
        WebkitMaskSize: 'contain',
        ...(isRTL ? { transform: `scaleX(-1)` } : {}),
      }}
    />
    {label}
  </button>
);
