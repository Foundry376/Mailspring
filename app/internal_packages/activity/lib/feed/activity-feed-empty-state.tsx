import React from 'react';
import { localized, localizedReactFragment, Actions } from 'mailspring-exports';
import { RetinaImg } from 'mailspring-component-kit';

const OPEN_ICON = 'mailspring://open-tracking/assets/icon-composer-eye@2x.png';

export function ActivityFeedEmptyState({ hasTrackedMessages }: { hasTrackedMessages: boolean }) {
  return (
    <div className="activity-feed-empty-state">
      <RetinaImg
        className="logo"
        name="activity-list-empty.png"
        mode={RetinaImg.Mode.ContentIsMask}
      />
      <h3>
        {hasTrackedMessages
          ? localized('No opens or clicks yet')
          : localized('See who opens your email and clicks your links')}
      </h3>
      <p className="lead">
        {hasTrackedMessages
          ? localized('Tracked messages will appear when a recipient interacts.')
          : localized(
              'Read receipts and link tracking are on by default for the messages you compose. Every open, click, and reply on a tracked message shows up here.'
            )}
      </p>
      <ol className="steps">
        <li>{localized('Compose a new message or reply.')}</li>
        <li>
          {localizedReactFragment(
            'Enable read receipts %@ and link tracking %@ in the composer.',
            <span className="step-icon">
              <RetinaImg url={OPEN_ICON} mode={RetinaImg.Mode.ContentIsMask} />
            </span>,
            <span className="step-icon">
              <RetinaImg
                name="icon-composer-linktracking.png"
                mode={RetinaImg.Mode.ContentIsMask}
              />
            </span>
          )}
        </li>
        <li>
          {localized(
            "Send! Opens and clicks will appear here and you'll receive notifications as they happen."
          )}
        </li>
      </ol>
      <div className="btn btn-emphasis" onClick={() => Actions.composeNewBlankDraft()}>
        {localized('Compose a message')}
      </div>
    </div>
  );
}
ActivityFeedEmptyState.displayName = 'ActivityFeedEmptyState';
