import React from 'react';
import { localized } from 'mailspring-exports';
import { SettingsGroup, SettingsRow, Switch, TextField } from 'mailspring-component-kit';
import {
  onCacheStatus,
  requestCacheCancel,
  requestCacheRun,
  requestCacheStatus,
} from '../../../../src/flux/attachment-cache/cache-requests';
import type {
  ActiveCacheRun,
  CacheRunReport,
  CacheRunStatus,
  CacheRunSummary,
} from '../../../../src/flux/attachment-cache/cache-manager';
import { protectionLabel } from '../../../../src/flux/attachment-cache/cache-protection';
import { confirm } from './confirm';
import { ConfigLike } from '../types';

const GIGABYTE = 1000 * 1000 * 1000;
const RETENTION_ENABLED = 'core.attachments.retentionEnabled';

export function formatBytes(bytes: number) {
  if (bytes >= GIGABYTE) return `${(bytes / GIGABYTE).toFixed(2)} GB`;
  if (bytes >= 1000 * 1000) return `${(bytes / (1000 * 1000)).toFixed(1)} MB`;
  if (bytes >= 1000) return `${Math.round(bytes / 1000)} KB`;
  return `${bytes} B`;
}

export interface CacheSectionView {
  canClear: boolean;
  canCancel: boolean;
  progress: string | null;
  summary: string | null;
}

// Pure: what the section shows for one status snapshot. Clear is live only once the numbers are
// known and nothing is running, so a second clear cannot be started from this window.
export function cacheSectionView(status: CacheRunStatus | null): CacheSectionView {
  const report = status?.report ?? null;
  const run = status?.run ?? null;
  return {
    canClear: !!report && !run && !status?.measuring && report.eligibleBytes > 0,
    canCancel: !!run && run.phase !== 'cancelling',
    progress: run ? progressFor(run) : null,
    summary: status?.lastRun ? summaryFor(status.lastRun) : null,
  };
}

function progressFor(run: ActiveCacheRun): string {
  const counts = [String(run.processedCount), String(run.candidateCount)];
  if (run.phase === 'cancelling') {
    return localized('Stopping…');
  }
  if (run.phase === 'planning') {
    return localized('Checking which downloaded copies can be removed…');
  }
  if (run.phase === 'waiting') {
    return localized(
      'Waiting for sync to finish. %@ of %@ copies checked, %@ removed.',
      ...counts,
      formatBytes(run.reclaimedBytes)
    );
  }
  return localized(
    'Removing… %@ of %@ copies checked, %@ removed.',
    ...counts,
    formatBytes(run.reclaimedBytes)
  );
}

function summaryFor(report: CacheRunSummary): string {
  const removed = formatBytes(report.reclaimedBytes);
  if (report.stopped === 'cancelled') {
    return localized('Stopped. Removed %@. Copies not yet checked were left in place.', removed);
  }
  if (report.stopped === 'error') {
    return localized('Cleanup stopped after removing %@: %@', removed, report.error || '');
  }
  if (report.mode === 'retention' && report.candidateCount === 0) {
    return localized('Automatic cleanup checked the cache. No copies needed removal.');
  }
  if (report.mode === 'retention') {
    return localized(
      'Automatic cleanup removed %@. %@ copies were skipped.',
      removed,
      String(report.skippedCount)
    );
  }
  return localized('Removed %@. %@ copies were skipped.', removed, String(report.skippedCount));
}

interface Props {
  config: ConfigLike;
}

interface State {
  status: CacheRunStatus | null;
  error: string | null;
  clearRequested: boolean;
}

// Shows what Clear would remove, and why the rest stays, before anything is deleted. All state comes
// from the cache authority, so a reopened window shows a pass that is still running.
export default class AttachmentCacheSection extends React.Component<Props, State> {
  static displayName = 'AttachmentCacheSection';

  state: State = { status: null, error: null, clearRequested: false };
  _mounted = false;
  _unlistenStatus: (() => void) | null = null;

  componentDidMount() {
    this._mounted = true;
    this._unlistenStatus = onCacheStatus(this._onStatus);
    requestCacheStatus();
    this._measure();
  }

  componentWillUnmount() {
    this._mounted = false;
    this._unlistenStatus?.();
    this._unlistenStatus = null;
  }

  _onStatus = (status: CacheRunStatus) => {
    if (!this._mounted) return;
    const previous = this.state.status;
    this.setState({ status, error: null });
    // A finished pass changes the numbers, so measure again.
    if (previous?.run && !status.run) this._measure();
  };

  _measure = () => {
    requestCacheRun('preview').catch(
      (err: Error) => this._mounted && this.setState({ error: err.message })
    );
  };

  _onClear = () => {
    const report = this.state.status?.report;
    if (!report) return;
    const detail = localized(
      'Copies that are open, queued to send or attached to a draft are kept. Messages and attachments stay on the server and download again when you need them. If sync is busy, clearing waits and resumes by itself. Cancel stops it.'
    );
    const confirmed = confirm({
      type: 'warning',
      message: localized('Clear %@ of downloaded attachments?', formatBytes(report.eligibleBytes)),
      detail,
      action: localized('Clear'),
    });
    if (!confirmed) return;

    this.setState({ error: null, clearRequested: true });
    requestCacheRun('clear')
      .catch((err: Error) => this._mounted && this.setState({ error: err.message }))
      .finally(() => this._mounted && this.setState({ clearRequested: false }));
  };

  _onToggleRetention = () => {
    this.props.config.toggle(RETENTION_ENABLED);
  };

  _renderLimit({
    keyPath,
    label,
    editLabel,
    display,
  }: {
    keyPath: string;
    label: string;
    editLabel: string;
    display: string;
  }) {
    const { config } = this.props;
    if (!config.get(RETENTION_ENABLED)) {
      return (
        <SettingsRow label={label}>
          <span className="settings-row-value">{display}</span>
        </SettingsRow>
      );
    }

    const value = String(config.get(keyPath));
    return (
      <SettingsRow label={editLabel}>
        <TextField
          aria-label={editLabel}
          placeholder={value}
          value={value}
          onSave={(input) => {
            const limit = Number(input);
            if (!Number.isFinite(limit) || limit <= 0) return value;
            config.set(keyPath, limit);
            return String(limit);
          }}
        />
      </SettingsRow>
    );
  }

  _renderStorageDetails(report: CacheRunReport) {
    const entries = Object.entries(report.protectedByReason).filter(([, bytes]) => bytes > 0);
    const summary = localized(
      '%@ can be cleared · %@ protected',
      formatBytes(report.eligibleBytes),
      formatBytes(report.protectedBytes)
    );
    if (entries.length === 0) return summary;

    return (
      <details>
        <summary>{summary}</summary>
        <ul>
          {entries.slice(0, 5).map(([reason, bytes]) => (
            <li key={reason}>
              {formatBytes(bytes)}{' '}
              {protectionLabel(reason as keyof CacheRunReport['protectedByReason'])}
            </li>
          ))}
        </ul>
      </details>
    );
  }

  render() {
    const { status, error, clearRequested } = this.state;
    const { config } = this.props;
    const report = status?.report ?? null;
    const maxGigabytes = String(config.get('core.attachments.retentionMaxGigabytes'));
    const maxDays = String(config.get('core.attachments.retentionMaxDays'));
    const view = cacheSectionView(status);
    const retentionLabel = localized('Automatically remove downloaded copies');
    const retentionEnabled = !!config.get(RETENTION_ENABLED);
    const nextCheck = status?.nextRetentionCheckAt;

    return (
      <SettingsGroup heading={localized('Downloaded Attachments')}>
        <SettingsRow
          label={
            report
              ? localized('%@ stored locally', formatBytes(report.totalBytes))
              : localized('Attachment storage')
          }
          hint={
            <>
              {report && this._renderStorageDetails(report)}
              <div role="status">
                {error ||
                  view.progress ||
                  view.summary ||
                  (!report && localized('Checking downloaded attachments…'))}
              </div>
            </>
          }
        >
          {view.canCancel ? (
            <button type="button" className="btn" onClick={requestCacheCancel}>
              {localized('Cancel')}
            </button>
          ) : (
            <button
              type="button"
              className="btn"
              disabled={!view.canClear || clearRequested}
              onClick={this._onClear}
            >
              {localized('Clear…')}
            </button>
          )}
        </SettingsRow>
        <SettingsRow
          label={retentionLabel}
          hint={
            <>
              {localized('Copies download again when opened. Draft attachments are kept.')}
              <div role="status">
                {retentionEnabled &&
                  !status?.run &&
                  (nextCheck
                    ? localized(
                        'Next automatic cleanup check: %@',
                        new Date(nextCheck).toLocaleString(undefined, {
                          weekday: 'short',
                          hour: 'numeric',
                          minute: '2-digit',
                        })
                      )
                    : localized('Waiting for Mailspring to schedule the first cleanup check…'))}
              </div>
            </>
          }
        >
          <Switch
            checked={retentionEnabled}
            onChange={this._onToggleRetention}
            label={retentionLabel}
          />
        </SettingsRow>
        {this._renderLimit({
          keyPath: 'core.attachments.retentionMaxGigabytes',
          label: localized('Size limit'),
          editLabel: localized('Size limit (GB)'),
          display: localized('%@ GB', maxGigabytes),
        })}
        {this._renderLimit({
          keyPath: 'core.attachments.retentionMaxDays',
          label: localized('Remove after last use'),
          editLabel: localized('Remove after last use (days)'),
          display: maxDays === '1' ? localized('1 day') : localized('%@ days', maxDays),
        })}
      </SettingsGroup>
    );
  }
}
