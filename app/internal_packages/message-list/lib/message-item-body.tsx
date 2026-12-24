import fs from 'fs';
import { pathToFileURL } from 'url';
import { escapeHTML } from 'underscore.string';

import React from 'react';
import ReactDOMServer from 'react-dom/server';
import {
  Utils,
  MessageUtils,
  MessageBodyProcessor,
  QuotedHTMLTransformer,
  AttachmentStore,
  Message,
} from 'mailspring-exports';
import { InjectedComponentSet, LoadingSpinner } from 'mailspring-component-kit';

import EmailFrame from './email-frame';
import { HeldFileLeases } from '../../../src/flux/attachment-cache/lease-client';
import { BrowserWindow } from '@electron/remote';
import { developerToolsAvailable } from '../../../src/developer-tools';

const TransparentPixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNikAQAACIAHF/uBd8AAAAASUVORK5CYII=';

class ConditionalQuotedTextControl extends React.Component<{ body: string; onClick?: () => void }> {
  static displayName = 'ConditionalQuotedTextControl';

  shouldComponentUpdate(nextProps: { body: string; onClick?: () => void }) {
    return this.props.body !== nextProps.body;
  }

  render() {
    if (!QuotedHTMLTransformer.hasQuotedHTML(this.props.body)) {
      return null;
    }
    return (
      <a className="quoted-text-control" onClick={this.props.onClick}>
        <span className="dots">&bull;&bull;&bull;</span>
      </a>
    );
  }
}

interface MessageItemBodyProps {
  message: Message;
  downloads: any;
}

interface MessageItemBodyState {
  processedBody: string;
  clipped: boolean;
  showQuotedText: boolean;
  // False until inline copies are pinned. Missing images must not delay the message text.
  inlineReady: boolean;
}

function inlineFilesOf(message: Message) {
  return (message.files || []).filter(
    (file) => file.contentId && (message.body || '').includes(`cid:${file.contentId}`)
  );
}

export default class MessageItemBody extends React.Component<
  MessageItemBodyProps,
  MessageItemBodyState
> {
  static displayName = 'MessageItemBody';

  _mounted = false;
  _unsub: () => void;
  // Inline images are displayed from disk, so their copies stay put while this body is shown.
  _inlineLeases = new HeldFileLeases();
  _inlineGeneration = 0;

  constructor(props: MessageItemBodyProps, context: object) {
    super(props, context);

    const cached = MessageBodyProcessor.retrieveCached(props.message);

    this.state = {
      showQuotedText: props.message.isForwarded(),
      processedBody: cached ? cached.body : null,
      clipped: cached ? cached.clipped : false,
      inlineReady: inlineFilesOf(props.message).length === 0,
    };
  }

  componentDidMount() {
    this._mounted = true;
    this._holdInlineFiles();
    const needInitialCallback = this.state.processedBody === null;
    this._unsub = MessageBodyProcessor.subscribe(
      this.props.message,
      needInitialCallback,
      this._onBodyProcessed
    );
  }

  componentDidUpdate(prevProps: MessageItemBodyProps) {
    if (this.props.message.id !== prevProps.message.id) {
      if (this._unsub) {
        this._unsub();
      }
      this._unsub = MessageBodyProcessor.subscribe(this.props.message, true, this._onBodyProcessed);
      this._holdInlineFiles();
    } else if (
      this.props.message.body !== prevProps.message.body ||
      this.props.message.files !== prevProps.message.files
    ) {
      this._holdInlineFiles();
    }
  }

  componentWillUnmount() {
    this._mounted = false;
    this._inlineGeneration++;
    this._inlineLeases.release();
    if (this._unsub) {
      this._unsub();
    }
  }

  // Inline images download with their message even when automatic downloads are off, so a copy
  // evicted since the last view is fetched again here, once per view. Passive list previews never do this.
  // Renders the body once its lease is granted, while missing images recover in the background. A newer
  // call (another message, or unmount) makes this one's results stale, so they are dropped.
  async _holdInlineFiles() {
    const inlineFiles = inlineFilesOf(this.props.message);
    const generation = ++this._inlineGeneration;
    if (inlineFiles.length === 0) {
      this._inlineLeases.release();
      this.setState({ inlineReady: true });
      return;
    }
    this.setState({ inlineReady: false });
    const granted = await this._inlineLeases.hold(inlineFiles.map((file) => file.id));
    if (!granted || !this._mounted || generation !== this._inlineGeneration) {
      return;
    }
    this.setState({ inlineReady: true });
    await Promise.all(
      inlineFiles.map((file) => AttachmentStore.withFile(file, () => {}).catch(() => {}))
    );
  }

  _onBodyProcessed = ({ body, clipped }) => this.setState({ processedBody: body, clipped });

  _onToggleQuotedText = () => {
    this.setState({
      showQuotedText: !this.state.showQuotedText,
    });
  };

  _onShowClipped = async () => {
    const { message } = this.props;
    const filepath = require('path').join(
      require('@electron/remote').app.getPath('temp'),
      `${message.id}.html`
    );
    // The full body gets the same sanitizing and formatting as the reading pane; only the
    // length clip is skipped.
    const { body } = await MessageBodyProcessor.processUnclipped(message);
    const html = message.plaintext
      ? `<div style="white-space: pre-wrap">${escapeHTML(body)}</div>`
      : this._mergeBodyWithFiles(body);
    // The charset tag keeps non-ASCII text from rendering garbled
    fs.writeFileSync(filepath, `<meta charset="UTF-8">\n${html}`);
    const win = new BrowserWindow({
      title: `${message.subject}`,
      width: 800,
      height: 600,
      webPreferences: {
        javascript: false,
        nodeIntegration: false,
        devTools: developerToolsAvailable(),
      },
    });
    win.loadURL(`file://${filepath}`);
  };

  _mergeBodyWithFiles(body: string) {
    let merged = body;

    // Replace cid: references with the paths to downloaded files
    this.props.message.files
      .filter((f) => f.contentId)
      .forEach((file) => {
        const download = this.props.downloads[file.id];
        const safeContentId = Utils.escapeRegExp(file.contentId);

        // Note: I don't like doing this with RegExp before the body is inserted into
        // the DOM, but we want to avoid "could not load cid://" in the console.
        const inlineImgRegexp = new RegExp(
          `<\\s*img[^>/]*src=['"]cid:${safeContentId}['"][^>]*>`,
          'gi'
        );

        if (download && download.state !== 'finished') {
          const spinner = ReactDOMServer.renderToStaticMarkup(<LoadingSpinner size={24} />);
          merged = merged.replace(inlineImgRegexp, () => spinner);
        } else {
          merged = merged.replace(inlineImgRegexp, (match) => {
            const filePath = AttachmentStore.pathForFile(file);
            if (!filePath) return match;
            // The sender chooses the file name and the body is already sanitized, so the name must
            // not add markup, via HTML entities or replacement patterns like $`.
            const src = escapeHTML(pathToFileURL(filePath).href);
            return match.replace(`cid:${file.contentId}`, () => src);
          });
        }
      });

    // Replace remaining cid: references - we will not display them since they'll
    // throw "unknown ERR_UNKNOWN_URL_SCHEME". Show a transparent pixel so that there's
    // no "missing image" region shown, just a space.
    merged = merged.replace(MessageUtils.cidRegex, `src="${TransparentPixel}"`);

    return merged;
  }

  _renderBody() {
    const { message } = this.props;
    const { showQuotedText, processedBody } = this.state;

    if (
      typeof message.body === 'string' &&
      typeof processedBody === 'string' &&
      this.state.inlineReady
    ) {
      return (
        <EmailFrame
          showQuotedText={showQuotedText}
          content={this._mergeBodyWithFiles(processedBody)}
          message={message}
        />
      );
    }

    return (
      <div className="message-body-loading">
        <LoadingSpinner />
      </div>
    );
  }

  render() {
    return (
      <span>
        <InjectedComponentSet
          matching={{ role: 'message:BodyHeader' }}
          exposedProps={{ message: this.props.message }}
          direction="column"
          style={{ width: '100%' }}
        />
        {this._renderBody()}
        <ConditionalQuotedTextControl
          body={this.props.message.body || ''}
          onClick={this._onToggleQuotedText}
        />
        {this.state.clipped && <a onClick={this._onShowClipped}>[Message Clipped - Show All]</a>}
      </span>
    );
  }
}
