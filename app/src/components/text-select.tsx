import React from 'react';
import { RetinaImg } from './retina-img';
import { leaveField } from './text-field';

/** A select that reads as text, as the calendar toolbar's view picker does. */
export const TextSelect = ({
  onChange,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <span className="text-select">
    <select
      {...props}
      // Left after a choice, so typing can't choose another.
      onChange={(e) => {
        onChange?.(e);
        leaveField(e.currentTarget);
      }}
    />
    <RetinaImg
      name="ic-calendar-down-arrow.png"
      mode={RetinaImg.Mode.ContentIsMask}
      style={{ width: 8, height: 5, WebkitMaskSize: 'contain' }}
      aria-hidden="true"
    />
  </span>
);
