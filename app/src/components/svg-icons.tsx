import React from 'react';
import { Utils } from 'mailspring-exports';

interface LineIconProps {
  className?: string;
  size?: number;
  /** In the 24-unit grid the icon is drawn on, so a small icon needs a larger one. */
  strokeWidth?: number;
}

function lineIcon(displayName: string, paths: React.ReactNode) {
  const Icon = ({ className, size = 16, strokeWidth = 1.7 }: LineIconProps) => (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths}
    </svg>
  );
  Icon.displayName = displayName;
  return Icon;
}

export const Clock = lineIcon(
  'Clock',
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </>
);

export const Globe = lineIcon(
  'Globe',
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c2.5 2.3 3.5 5.2 3.5 8.5s-1 6.2-3.5 8.5c-2.5-2.3-3.5-5.2-3.5-8.5s1-6.2 3.5-8.5z" />
  </>
);

export const Repeat = lineIcon(
  'Repeat',
  <>
    <path d="M4 11a7 7 0 0 1 12.5-4.3L19 9M20 13a7 7 0 0 1-12.5 4.3L5 15" />
    <path d="M19 4.5V9h-4.5M5 19.5V15h4.5" />
  </>
);

export const Person = lineIcon(
  'Person',
  <>
    <circle cx="12" cy="8" r="3.5" />
    <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
  </>
);

export const Video = lineIcon(
  'Video',
  <>
    <rect x="3" y="6.5" width="12" height="11" rx="2" />
    <path d="M15 10.5l6-3.5v10l-6-3.5" />
  </>
);

export const Location = lineIcon(
  'Location',
  <>
    <path d="M12 22s-7-8-7-12a7 7 0 1 1 14 0c0 4-7 12-7 12z" />
    <circle cx="12" cy="10" r="2.6" fill="currentColor" stroke="none" />
  </>
);

export const More = lineIcon(
  'More',
  <>
    <circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none" />
  </>
);

export const AlertTriangle = lineIcon(
  'AlertTriangle',
  <>
    <path d="M12 9v4" />
    <path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z" />
    <path d="M12 16h.01" />
  </>
);
export const AlertCircle = lineIcon(
  'AlertCircle',
  <>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0" />
    <path d="M12 8v4" />
    <path d="M12 16h.01" />
  </>
);
export const InfoCircle = lineIcon(
  'InfoCircle',
  <>
    <path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0" />
    <path d="M12 9h.01" />
    <path d="M11 12h1v4h1" />
  </>
);
export const ArrowUp = lineIcon('ArrowUp', <path d="M12 19V5M6 11l6-6 6 6" />);
export const ArrowDown = lineIcon('ArrowDown', <path d="M12 5v14M6 13l6 6 6-6" />);
export const ArrowLeft = lineIcon('ArrowLeft', <path d="M19 12H5M11 6l-6 6 6 6" />);
export const ArrowRight = lineIcon('ArrowRight', <path d="M5 12h14M13 6l6 6-6 6" />);

// Lucide's text-cursor, align-left and briefcase.
export const TextCursor = lineIcon(
  'TextCursor',
  <path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1M7 22h1a4 4 0 0 0 4-4v-1M7 2h1a4 4 0 0 1 4 4v1" />
);

export const AlignLeft = lineIcon('AlignLeft', <path d="M21 6H3M15 12H3M17 18H3" />);

export const Gear = lineIcon(
  'Gear',
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </>
);

export const BriefcaseOutline = lineIcon(
  'BriefcaseOutline',
  <>
    <path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
    <rect width="20" height="14" x="2" y="6" rx="2" />
  </>
);

// Lucide's, for the new-item buttons; PersonPlus is its user-round-plus.
export const SquarePen = lineIcon(
  'SquarePen',
  <>
    <path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.375 2.625a1 1 0 0 1 3 3l-9.013 9.014a2 2 0 0 1-.853.505l-2.873.84a.5.5 0 0 1-.62-.62l.84-2.873a2 2 0 0 1 .506-.852z" />
  </>
);
export const CalendarPlus = lineIcon(
  'CalendarPlus',
  <>
    <path d="M8 2v4" />
    <path d="M16 2v4" />
    <path d="M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8" />
    <path d="M3 10h18" />
    <path d="M16 19h6" />
    <path d="M19 16v6" />
  </>
);
export const PersonPlus = lineIcon(
  'PersonPlus',
  <>
    <path d="M2 21a8 8 0 0 1 13.292-6" />
    <circle cx="10" cy="8" r="5" />
    <path d="M19 16v6" />
    <path d="M22 19h-6" />
  </>
);

// Lucide's, for contact details; PersonRound, People and Note are its user-round, users-round and
// sticky-note.
export const PersonRound = lineIcon(
  'PersonRound',
  <>
    <circle cx="12" cy="8" r="5" />
    <path d="M20 21a8 8 0 0 0-16 0" />
  </>
);

export const People = lineIcon(
  'People',
  <>
    <path d="M18 21a8 8 0 0 0-16 0" />
    <circle cx="10" cy="8" r="5" />
    <path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" />
  </>
);

export const Phone = lineIcon(
  'Phone',
  <path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384" />
);

export const MapPin = lineIcon(
  'MapPin',
  <>
    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
    <circle cx="12" cy="10" r="3" />
  </>
);

export const Cake = lineIcon(
  'Cake',
  <>
    <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
    <path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1" />
    <path d="M2 21h20" />
    <path d="M7 8v3" />
    <path d="M12 8v3" />
    <path d="M17 8v3" />
    <path d="M7 4h.01" />
    <path d="M12 4h.01" />
    <path d="M17 4h.01" />
  </>
);

export const Link = lineIcon(
  'Link',
  <>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </>
);

export const Note = lineIcon(
  'Note',
  <>
    <path d="M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z" />
    <path d="M15 3v5a1 1 0 0 0 1 1h5" />
  </>
);

// Lucide's copy and refresh-cw, for CopyButton and buttons that make something anew.
export const Copy = lineIcon(
  'Copy',
  <>
    <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
    <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
  </>
);

export const Refresh = lineIcon(
  'Refresh',
  <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5" />
);

// Lucide's, for the Preferences sections; PersonCircle is its circle-user and Template its
// notepad-text, named for the feature so nothing else takes it.
export const Settings = lineIcon(
  'Settings',
  <>
    <path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" />
    <circle cx="12" cy="12" r="3" />
  </>
);

export const PersonCircle = lineIcon(
  'PersonCircle',
  <>
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="10" r="3" />
    <path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662" />
  </>
);

export const PlusOutline = lineIcon('PlusOutline', <path d="M5 12h14M12 5v14" />);

export const Sun = lineIcon(
  'Sun',
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </>
);

export const Moon = lineIcon(
  'Moon',
  <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />
);

export const Palette = lineIcon(
  'Palette',
  <>
    <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
    <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
    <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
    <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
    <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
  </>
);

export const Keyboard = lineIcon(
  'Keyboard',
  <>
    <path d="M10 8h.01M12 12h.01M14 8h.01M16 12h.01M18 8h.01M6 8h.01M7 16h10M8 12h.01" />
    <rect width="20" height="16" x="2" y="4" rx="2" />
  </>
);

export const Split = lineIcon(
  'Split',
  <path d="M16 3h5v5M8 3H3v5M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3M15 9l6-6" />
);

export const Plug = lineIcon(
  'Plug',
  <path d="M12 22v-5M15 8V2M17 8a1 1 0 0 1 1 1v4a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1zM9 8V2" />
);

export const Sparkle = lineIcon(
  'Sparkle',
  <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
);

export const Signature = lineIcon(
  'Signature',
  <path d="M21 17l-2.156-1.868A.5.5 0 0 0 18 15.5v.5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1c0-2.545-3.991-3.97-8.5-4a1 1 0 0 0 0 5c4.153 0 4.745-11.295 5.708-13.5a2.5 2.5 0 1 1 3.31 3.284M3 21h18" />
);

export const Template = lineIcon(
  'Template',
  <path d="M8 2v4M12 2v4M16 2v4M6 4h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 10h6M8 14h8M8 18h5" />
);

export const EnvelopeOutline = lineIcon(
  'EnvelopeOutline',
  <path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
);

export const BellOutline = lineIcon(
  'BellOutline',
  <path d="M10.268 21a2 2 0 0 0 3.464 0M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
);

/**
 * The knob is part of the outline, and the rim is notched where the clapper hangs. Its fill is
 * the sidebar icons' faint gradient, so each instance needs its own gradient and mask ids. The
 * 1.5 stroke draws 1px at 16px, like the toolbar's other icons.
 */
export const Bell = ({ className, size = 16, strokeWidth = 1.5 }: LineIconProps) => {
  const [id] = React.useState(() => `bell-${Utils.generateTempId()}`);
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={`${id}-fill`}
          gradientUnits="userSpaceOnUse"
          x1="0"
          y1="1.5"
          x2="0"
          y2="22.5"
        >
          <stop offset="0" stopColor="currentColor" stopOpacity="0.02" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0.14" />
        </linearGradient>
        <mask id={`${id}-notch`}>
          <rect width="24" height="24" fill="#fff" />
          <rect x="10.125" y="18.75" width="3.75" height="0.75" fill="#000" />
        </mask>
      </defs>
      <path d="M9 18.75A3 3.375 0 0 0 15 18.75" />
      <path
        d="M5.625 14.625V9.75A6.375 6.375 0 0 1 10.125 3.66A1.875 1.875 0 0 1 13.875 3.66A6.375 6.375 0 0 1 18.375 9.75V14.625L20.625 16.875V18.75H3.375V16.875Z"
        fill={`url(#${id}-fill)`}
        mask={`url(#${id}-notch)`}
      />
    </svg>
  );
};

export const Check = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path
      d="M1.5 5.5L4 8l4.5-6"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const Cross = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);

export const QuestionMark = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path
      d="M3.1 3.7a1.9 1.9 0 1 1 2.9 1.6c-.6.4-1 .8-1 1.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    <circle cx="5" cy="8.7" r="0.85" fill="currentColor" />
  </svg>
);

export const Tag = () => (
  <svg width="14px" height="14px" viewBox="0 0 16 16" aria-hidden="true">
    <path
      d="M2 2.75C2 2.34 2.34 2 2.75 2h5.07c.2 0 .39.08.53.22l5.5 5.5c.29.29.29.77 0 1.06l-5.07 5.07a.75.75 0 0 1-1.06 0l-5.5-5.5A.75.75 0 0 1 2 7.82V2.75Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <circle cx="5.25" cy="5.25" r="1.1" fill="currentColor" />
  </svg>
);

export const Remove = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M1 1 L9 9 M9 1 L1 9" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

// Drawn in pixels, so the 1px margin and 1.5px stroke stay the same at every size.
export const Plus = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none">
    <path
      d={`M${size / 2} 1v${size - 2}M1 ${size / 2}h${size - 2}`}
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const Minus = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none">
    <path
      d={`M1 ${size / 2}h${size - 2}`}
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

function chevron(displayName: string, width: number, height: number, d: string) {
  const Icon = () => (
    <svg
      aria-hidden="true"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
    >
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
  Icon.displayName = displayName;
  return Icon;
}

export const ChevronLeft = chevron('ChevronLeft', 6, 10, 'M5 1L1 5l4 4');
export const ChevronRight = chevron('ChevronRight', 6, 10, 'M1 1l4 4-4 4');
export const ChevronUp = chevron('ChevronUp', 10, 6, 'M1 5l4-4 4 4');
export const ChevronDown = chevron('ChevronDown', 10, 6, 'M1 1l4 4 4-4');

function panelControl(displayName: string, path: React.ReactNode) {
  const Icon = () => (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      {path}
    </svg>
  );
  Icon.displayName = displayName;
  return Icon;
}

export const Expand = panelControl(
  'Expand',
  <path
    d="M2.5 7.5 6 4l3.5 3.5"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

export const Minimize = panelControl(
  'Minimize',
  <path
    d="M2.5 4.5 6 8l3.5-3.5"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

export const Close = panelControl(
  'Close',
  <path
    d="M3 3l6 6M9 3l-6 6"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
  />
);

export const OpenPage = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path
      d="M11 4h5v5M16 4l-7 7M14 12v3.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 3 15.5v-8A1.5 1.5 0 0 1 4.5 6H8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Lucide's pin, outlined or filled. The viewBox is cropped so at 16px the drawing fills the box
 * like the toolbar's 16px PNG icons (about 11px wide, 15.5px tall), and the 1.6 stroke draws about
 * 1.15px, which matches their 1px lines once the curves are antialiased.
 */
export const Pin = ({ filled }: { filled: boolean }) => (
  <svg
    viewBox="1 1 22 22"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path
      d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
      fill={filled ? 'currentColor' : 'none'}
    />
    <path d="M12 17v5" />
  </svg>
);

export const Pencil = () => (
  <svg viewBox="0 0 20 20" width="100%" height="100%" aria-hidden="true">
    <path
      d="M13.6 3.2a1.8 1.8 0 0 1 2.5 0l.7.7a1.8 1.8 0 0 1 0 2.5L7.6 15.6 3.8 16.6l1-3.8z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
    />
    <path d="M12.2 4.6l3.2 3.2" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);
