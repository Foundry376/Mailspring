import React from 'react';
import ReactDOM from 'react-dom';
import { Tag } from '../../src/components/tag';

describe('Tag', function () {
  it("passes a caller's attributes through, such as aria-hidden on the signature preview", function () {
    const host = document.createElement('div');
    ReactDOM.render(
      <Tag type="warning" aria-hidden="true">
        Preview
      </Tag>,
      host
    );
    expect(host.firstElementChild.getAttribute('aria-hidden')).toBe('true');
    ReactDOM.unmountComponentAtNode(host);
  });
});
