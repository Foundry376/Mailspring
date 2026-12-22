import React from 'react';
import {
  localized,
  Actions,
  DateUtils,
  Contact,
  Thread,
  DatabaseStore,
  SearchQueryParser,
} from 'mailspring-exports';
import { SVGIcons } from 'mailspring-component-kit';

function emailFor(contact: Contact | undefined) {
  return (contact || { email: '' }).email;
}

export default class RelatedThreads extends React.Component<
  { contact: Contact },
  { threads: Thread[] }
> {
  static displayName = 'RelatedThreads';

  static containerStyles = {
    order: 99,
  };

  state = {
    threads: [],
  };

  _mounted = false;

  componentDidMount() {
    this._mounted = true;
    this.fetchThreads();
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  componentDidUpdate(prevProps: { contact: Contact }) {
    if (emailFor(prevProps.contact) !== emailFor(this.props.contact)) {
      this.setState({ threads: [] });
      this.fetchThreads();
    }
  }

  async fetchThreads() {
    const email = emailFor(this.props.contact);
    if (!email) return;

    // Wait to load the related threads to make sure the user settles on this
    // contact and isn't flying through their email. This query is expensive.
    await Promise.delay(1000);

    if (!this._mounted) return;
    if (email !== emailFor(this.props.contact)) return;

    const threads = await DatabaseStore.findAll<Thread>(Thread)
      .structuredSearch(SearchQueryParser.parse(`from:${email}`))
      .limit(25)
      .background();

    if (!this._mounted) return;
    if (email !== emailFor(this.props.contact)) return;

    this.setState({ threads });
  }

  render() {
    return <RelatedThreadsWithData threads={this.state.threads} />;
  }
}

const DEFAULT_NUM = 3;

class RelatedThreadsWithData extends React.Component<{
  threads: Thread[];
}> {
  static displayName = 'RelatedThreadsWithData';

  state = { expanded: false };

  render() {
    const { threads } = this.props;
    if (threads.length === 0) return null;

    const showToggle = threads.length > DEFAULT_NUM;
    const shownThreads = this.state.expanded ? threads : threads.slice(0, DEFAULT_NUM);

    return (
      <div className="related-threads">
        {shownThreads.map((thread, i) => (
          <div
            key={thread.id}
            className="related-thread"
            onClick={() => Actions.setFocus({ collection: 'thread', item: thread })}
          >
            <span className="related-thread-icon">{i === 0 && <SVGIcons.EnvelopeOutline />}</span>
            <span className="subject" dir="auto" title={thread.subject}>
              {thread.subject || localized('(No Subject)')}
            </span>
            <span
              className="timestamp"
              title={DateUtils.fullTimeString(thread.lastMessageReceivedTimestamp)}
            >
              {DateUtils.shortTimeString(thread.lastMessageReceivedTimestamp)}
            </span>
          </div>
        ))}
        {showToggle && (
          <div className="toggle" onClick={() => this.setState({ expanded: !this.state.expanded })}>
            {this.state.expanded ? localized('Collapse') : localized('Show more')}
          </div>
        )}
      </div>
    );
  }
}
