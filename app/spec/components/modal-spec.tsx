import React from 'react';
import ReactDOM from 'react-dom';
import { Modal } from 'mailspring-component-kit';

describe('Modal', function () {
  let opener: HTMLButtonElement;
  let container: HTMLDivElement;

  const modalEl = () => container.querySelector<HTMLElement>('.modal');

  beforeEach(function () {
    opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(container);
    container.remove();
    opener.remove();
  });

  it('focuses its first input', function () {
    ReactDOM.render(
      <Modal>
        <button>Cancel</button>
        <input />
      </Modal>,
      container
    );
    expect(document.activeElement).toBe(container.querySelector('input'));
  });

  it('focuses the dialog itself when it holds no input or tabIndex element', function () {
    ReactDOM.render(
      <Modal>
        <button>Done</button>
      </Modal>,
      container
    );
    expect(document.activeElement).toBe(modalEl());
  });

  it('gives focus back to what had it when it closes', function () {
    ReactDOM.render(<Modal>Loading…</Modal>, container);
    expect(document.activeElement).toBe(modalEl());
    ReactDOM.unmountComponentAtNode(container);
    expect(document.activeElement).toBe(opener);
  });

  it('gives focus back on close when a child took it with autoFocus', function () {
    ReactDOM.render(
      <Modal>
        <input autoFocus />
      </Modal>,
      container
    );
    expect(document.activeElement).toBe(container.querySelector('input'));
    ReactDOM.unmountComponentAtNode(container);
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus alone on close if something outside took it', function () {
    const other = document.createElement('input');
    document.body.appendChild(other);
    ReactDOM.render(<Modal>Loading…</Modal>, container);
    other.focus();
    ReactDOM.unmountComponentAtNode(container);
    expect(document.activeElement).toBe(other);
    other.remove();
  });
});
