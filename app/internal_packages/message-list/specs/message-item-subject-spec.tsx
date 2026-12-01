const proxyquire = require('proxyquire');
import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';

import { Actions, Contact, Message, Thread } from 'mailspring-exports';

class MessageItemBody extends React.Component {
  render() {
    return <div />;
  }
}

const MessageItem = proxyquire('../lib/message-item', {
  './message-item-body': MessageItemBody,
}).default;

describe('MessageItem subject in the detailed header', function () {
  // @electron/remote's exports are read-only getters, so the module is swapped in the require
  // cache for one whose menu can be inspected.
  const remotePath = require.resolve('@electron/remote');
  let realRemote: any;
  let menuItems: any[];
  let popup: jasmine.Spy;
  let container: HTMLDivElement;
  let header: HTMLElement;
  let subject: HTMLElement;

  beforeEach(function () {
    const message = new Message({
      id: '111',
      from: [new Contact({ name: 'User One', email: 'user1@example.com' })],
      to: [new Contact({ name: 'User Two', email: 'user2@example.com' })],
      date: new Date(1415814587),
      subject: 'Order 4821 has shipped',
      threadId: 'thread-111',
      accountId: TEST_ACCOUNT_ID,
    });
    const thread = new Thread({ id: 'thread-111', accountId: TEST_ACCOUNT_ID });

    spyOn(Actions, 'toggleMessageIdExpanded');
    container = document.createElement('div');
    document.body.appendChild(container);
    const item = ReactDOM.render(
      <MessageItem
        message={message}
        thread={thread}
        messages={[message]}
        collapsed={false}
        pending={false}
        isMostRecent={false}
      />,
      container
    ) as any;
    item.setState({ detailedHeaders: true });
    header = container.querySelector('header');
    subject = container.querySelector('.header-row .selectable');

    menuItems = [];
    popup = jasmine.createSpy('popup');
    realRemote = require.cache[remotePath].exports;
    require.cache[remotePath].exports = {
      Menu: class {
        append(item: any) {
          menuItems.push(item);
        }
        popup = popup;
      },
      MenuItem: class {
        constructor(options: any) {
          Object.assign(this, options);
        }
      },
    };
  });

  afterEach(function () {
    window.getSelection().removeAllRanges();
    require.cache[remotePath].exports = realRemote;
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
  });

  const selectText = (node: Node, start: number, end: number) => {
    const range = document.createRange();
    range.setStart(node.firstChild, start);
    range.setEnd(node.firstChild, end);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  };

  it('renders the subject as selectable text', function () {
    expect(subject.textContent).toBe('Order 4821 has shipped');
  });

  it('keeps the message open when a press on the subject ends in a click on the header', function () {
    Simulate.mouseDown(subject);
    Simulate.click(header);
    expect(Actions.toggleMessageIdExpanded).not.toHaveBeenCalled();
  });

  it('collapses the message on a click that began elsewhere in the header', function () {
    Simulate.mouseDown(subject);
    Simulate.click(header);
    Simulate.mouseDown(header);
    Simulate.click(header);
    expect((Actions.toggleMessageIdExpanded as any).argsForCall).toEqual([['111']]);
  });

  describe('right-click', function () {
    it('offers Copy', function () {
      Simulate.contextMenu(subject);
      expect(menuItems.map((item) => item.role)).toEqual(['copy']);
      expect(popup).toHaveBeenCalled();
    });

    it('selects the whole subject when the click only left a caret in it', function () {
      selectText(subject, 3, 3);
      Simulate.contextMenu(subject);
      expect(window.getSelection().toString()).toBe('Order 4821 has shipped');
    });

    it('selects the whole subject when the selection is somewhere else', function () {
      selectText(container.querySelector('.participant-primary'), 0, 4);
      Simulate.contextMenu(subject);
      expect(window.getSelection().toString()).toBe('Order 4821 has shipped');
    });

    it('keeps a part of the subject the user selected', function () {
      selectText(subject, 6, 10);
      Simulate.contextMenu(subject);
      expect(window.getSelection().toString()).toBe('4821');
    });
  });
});
