import React from 'react';
import { RetinaImg } from 'mailspring-component-kit';

export const AccountIcon = ({ provider, size }: { provider: string; size: number }) => (
  <RetinaImg
    name={`ic-settings-account-${provider}.png`}
    fallback="ic-settings-account-imap.png"
    mode={RetinaImg.Mode.ContentPreserve}
    style={{ width: size, height: size }}
  />
);
