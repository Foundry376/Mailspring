import React from 'react';
import {
  Thread,
  Message,
  localized,
  Utils,
  Actions,
  AttachmentStore,
  MessageStore,
} from 'mailspring-exports';
import {
  RetinaImg,
  LoadingSpinner,
  InjectedComponentSet,
  InjectedComponent,
} from 'mailspring-component-kit';

import MessageParticipants from './message-participants';
import MessageItemBody from './message-item-body';
import MessageTimestamp from './message-timestamp';
import MessageControls from './message-controls';
import { messageRenderPropsEqual } from './message-render-props-equal';

import { HeldFileLeases } from '../../../src/flux/attachment-cache/lease-client';

interface MessageItemProps {
  thread: Thread;
  message: Message;
  messages: Message[];
  collapsed: boolean;
  pending: boolean;
  isMostRecent: boolean;
  className: string;
}

interface MessageItemState {
  filePreviewPaths: { [fileId: string]: string };
  // Preview paths are drawn only after this row's lease on them is granted.
  thumbnailsReady: boolean;
  downloads: {
    [fileId: string]: { state: 'downloading'; percent: number } | null;
  };
  detailedHeaders: boolean;
}

export default class MessageItem extends React.Component<MessageItemProps, MessageItemState> {
  static displayName = 'MessageItem';

  _headerEl: HTMLElement;
  _pressBeganOnSelectableText = false;

  constructor(props: MessageItemProps, context: object) {
    super(props, context);

    const fileIds = this.props.message.fileIds();
    this.state = {
      // Holds the downloadData (if any) for all of our files. It's a hash
      // keyed by a fileId. The value is the downloadData.
      downloads: AttachmentStore.getDownloadDataForFiles(fileIds),
      filePreviewPaths: AttachmentStore.previewPathsForFiles(fileIds),
      thumbnailsReady: false,
      detailedHeaders: AppEnv.config.get('core.reading.detailedHeaders'),
    };
  }

  private _storeUnlisten?: () => void;
  private _mounted = false;
  // Thumbnails are drawn from disk while the row is shown; their copies are not evicted meanwhile.
  private _thumbnailLeases = new HeldFileLeases();

  componentDidMount() {
    this._mounted = true;
    this._storeUnlisten = AttachmentStore.listen(this._onDownloadStoreChange);
    this._holdThumbnails();
  }

  componentDidUpdate(prevProps: MessageItemProps) {
    if (
      prevProps.message.id !== this.props.message.id ||
      !Utils.isEqual(prevProps.message.fileIds(), this.props.message.fileIds())
    ) {
      this._holdThumbnails();
    }
  }

  async _holdThumbnails() {
    this.setState({ thumbnailsReady: false });
    const granted = await this._thumbnailLeases.hold(this.props.message.fileIds());
    if (granted && this._mounted) {
      this.setState({
        thumbnailsReady: true,
        filePreviewPaths: AttachmentStore.previewPathsForFiles(this.props.message.fileIds()),
      });
    }
  }

  shouldComponentUpdate(nextProps: MessageItemProps, nextState: MessageItemState) {
    return (
      !messageRenderPropsEqual(nextProps, this.props) || !Utils.isEqualReact(nextState, this.state)
    );
  }

  componentWillUnmount() {
    this._mounted = false;
    if (this._storeUnlisten) {
      this._storeUnlisten();
    }
    this._thumbnailLeases.release();
  }

  _onClickParticipants = (e: React.MouseEvent<any>) => {
    let el = e.target as HTMLElement;
    while (el !== e.currentTarget) {
      if (el.classList.contains('collapsed-participants')) {
        this.setState({ detailedHeaders: true });
        e.stopPropagation();
        return;
      }
      el = el.parentElement;
    }
    return;
  };

  _onMouseDownHeader = (e: React.MouseEvent<HTMLElement>) => {
    this._pressBeganOnSelectableText = !!(e.target as HTMLElement).closest('.selectable');
  };

  // A drag that selects header text and is released outside it still ends in a click on the header.
  _onClickHeader = () => {
    if (this._pressBeganOnSelectableText) {
      return;
    }
    this._onToggleCollapsed();
  };

  _onSubjectContextMenu = () => {
    if (window.getSelection()?.type !== 'Range') {
      return;
    }
    const { Menu, MenuItem } = require('@electron/remote');
    const menu = new Menu();
    menu.append(new MenuItem({ role: 'copy' }));
    menu.popup({});
  };

  _onDownloadAll = () => {
    Actions.fetchAndSaveAllFiles(this.props.message.files);
  };

  _onToggleCollapsed = () => {
    if (this.props.isMostRecent) {
      return;
    }
    Actions.toggleMessageIdExpanded(this.props.message.id);
  };

  _onDownloadStoreChange = () => {
    const fileIds = this.props.message.fileIds();
    this.setState({
      downloads: AttachmentStore.getDownloadDataForFiles(fileIds),
      filePreviewPaths: AttachmentStore.previewPathsForFiles(fileIds),
    });
  };

  _renderDownloadAllButton() {
    return (
      <div className="download-all">
        <div className="attachment-number">
          <RetinaImg name="ic-attachments-all-clippy.png" mode={RetinaImg.Mode.ContentIsMask} />
          <span>{`${this.props.message.files.length} ${localized('attachments')}`}</span>
        </div>
        <div className="separator">-</div>
        <div className="download-all-action" onClick={this._onDownloadAll}>
          <RetinaImg name="ic-attachments-download-all.png" mode={RetinaImg.Mode.ContentIsMask} />
          <span>{localized('Download All')}</span>
        </div>
      </div>
    );
  }

  _renderAttachments() {
    const { files = [], body, id } = this.props.message;
    const { downloads, thumbnailsReady } = this.state;
    const filePreviewPaths = thumbnailsReady ? this.state.filePreviewPaths : {};
    let attachedFiles = files.filter(
      (f) => !f.contentId || !(body || '').includes(`cid:${f.contentId}`)
    );

    for (const extension of MessageStore.extensions()) {
      if (!extension.filterMessageFiles) continue;
      attachedFiles = extension.filterMessageFiles({
        message: this.props.message,
        files: attachedFiles,
      });
    }

    return (
      <div>
        {files.length > 1 ? this._renderDownloadAllButton() : null}
        {attachedFiles.length > 0 && (
          <div className="attachments-area">
            <InjectedComponent
              matching={{ role: 'MessageAttachments' }}
              exposedProps={{
                files: attachedFiles,
                messageId: id,
                downloads,
                filePreviewPaths,
                canRemoveAttachments: false,
              }}
            />
          </div>
        )}
      </div>
    );
  }

  _renderFooterStatus() {
    return (
      <InjectedComponentSet
        className="message-footer-status"
        matching={{ role: 'MessageFooterStatus' }}
        exposedProps={{
          message: this.props.message,
          thread: this.props.thread,
          detailedHeaders: this.state.detailedHeaders,
        }}
      />
    );
  }

  _renderHeader() {
    const { message, thread, messages, pending } = this.props;

    return (
      <header
        ref={(el) => (this._headerEl = el)}
        className={`message-header ${pending && 'pending'}`}
        onMouseDown={this._onMouseDownHeader}
        onClick={this._onClickHeader}
      >
        <InjectedComponent
          matching={{ role: 'MessageHeader' }}
          exposedProps={{ message: message, thread: thread, messages: messages }}
        />
        <div className="pending-spinner" style={{ position: 'absolute', marginTop: -2 }}>
          <LoadingSpinner size={18} />
        </div>
        <div className="message-header-right">
          <MessageTimestamp
            className="message-time"
            isDetailed={this.state.detailedHeaders}
            date={message.date}
          />
          <InjectedComponentSet
            className="message-header-status"
            matching={{ role: 'MessageHeaderStatus' }}
            exposedProps={{
              message: message,
              thread: thread,
              detailedHeaders: this.state.detailedHeaders,
            }}
          />
          <MessageControls thread={thread} message={message} />
        </div>
        <MessageParticipants
          from={message.from}
          onClick={this._onClickParticipants}
          isDetailed={this.state.detailedHeaders}
        />
        <MessageParticipants
          to={message.to}
          cc={message.cc}
          bcc={message.bcc}
          replyTo={message.replyTo.filter((c) => !message.from.find((fc) => fc.email === c.email))}
          onClick={this._onClickParticipants}
          isDetailed={this.state.detailedHeaders}
        />
        {this._renderSubject()}
        {this._renderFolder()}
        {this._renderHeaderDetailToggle()}
      </header>
    );
  }

  _renderHeaderDetailToggle() {
    if (this.props.pending) {
      return null;
    }
    if (this.state.detailedHeaders) {
      return (
        <div
          className="header-toggle-control"
          style={{ top: 18, left: -14 }}
          onClick={(e) => {
            this.setState({ detailedHeaders: false });
            e.stopPropagation();
          }}
        >
          <RetinaImg
            name={'message-disclosure-triangle-active.png'}
            mode={RetinaImg.Mode.ContentIsMask}
          />
        </div>
      );
    }

    return (
      <div
        className="header-toggle-control inactive"
        style={{ top: 18 }}
        onClick={(e) => {
          this.setState({ detailedHeaders: true });
          e.stopPropagation();
        }}
      >
        <RetinaImg name={'message-disclosure-triangle.png'} mode={RetinaImg.Mode.ContentIsMask} />
      </div>
    );
  }

  _renderSubject() {
    if (!this.state.detailedHeaders) {
      return false;
    }

    const subject = this.props.message.subject;

    return (
      <div className="header-row">
        <div className="header-label">{localized('Subject')}:&nbsp;</div>
        <div className="header-name">
          <span className="selectable" onContextMenu={this._onSubjectContextMenu}>
            {subject}
          </span>
        </div>
      </div>
    );
  }

  _renderFolder() {
    if (!this.state.detailedHeaders) {
      return false;
    }

    const folders = this.props.message.categories().filter((f) => f.role !== 'all');
    if (folders.length === 0) {
      return false;
    }

    return (
      <div className="header-row">
        <div className="header-label">{localized('Folder')}:&nbsp;</div>
        <div className="header-name">
          {folders.map((f) => (
            <span key={f.id} className="message-folder-chip">
              {f.displayName}
            </span>
          ))}
        </div>
      </div>
    );
  }

  _renderCollapsed() {
    const {
      message: { snippet, from, files, date, draft },
      className,
    } = this.props;

    const attachmentIcon = Utils.showIconForAttachments(files) ? (
      <div className="collapsed-attachment" />
    ) : null;

    return (
      <div className={className} onClick={this._onToggleCollapsed}>
        <div className="message-item-white-wrap">
          <div className="message-item-area">
            <div className="collapsed-from">
              {from &&
                from[0] &&
                from[0].displayName({ compact: !AppEnv.config.get('core.reading.detailedNames') })}
            </div>
            <div className="collapsed-snippet">{snippet}</div>
            {draft && (
              <div className="Collapsed-draft">
                <RetinaImg
                  name="icon-draft-pencil.png"
                  className="draft-icon"
                  mode={RetinaImg.Mode.ContentPreserve}
                />
              </div>
            )}
            <div className="collapsed-timestamp">
              <MessageTimestamp date={date} />
            </div>
            {attachmentIcon}
          </div>
        </div>
      </div>
    );
  }

  _renderFull() {
    const senderName =
      this.props.message.from && this.props.message.from[0]
        ? this.props.message.from[0].displayName()
        : localized('Unknown');
    return (
      <article
        className={this.props.className}
        aria-label={localized('Message from %@', senderName)}
      >
        <div className="message-item-white-wrap">
          <div className="message-item-area">
            {this._renderHeader()}
            <MessageItemBody message={this.props.message} downloads={this.state.downloads} />
            {this._renderAttachments()}
            {this._renderFooterStatus()}
          </div>
        </div>
      </article>
    );
  }

  render() {
    return this.props.collapsed ? this._renderCollapsed() : this._renderFull();
  }
}
