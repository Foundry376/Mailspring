import React from 'react';
import ReactDOM from 'react-dom';
import { Tag } from '../../src/components/tag';

describe('Tag', function () {
  let host: HTMLDivElement;
  const render = (element: React.ReactElement) => {
    ReactDOM.render(element, host);
    return host.firstElementChild as HTMLElement;
  };

  beforeEach(function () {
    host = document.createElement('div');
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  it('is neutral without a type', function () {
    expect(render(<Tag>Off</Tag>).className).toBe('tag');
  });

  it("keeps its type's color with the class and attributes a caller adds", function () {
    const tag = render(
      <Tag type="warning" className="signature-preview-tag" aria-hidden="true">
        Preview
      </Tag>
    );
    expect(tag.className).toBe('tag tag-warning signature-preview-tag');
    expect(tag.getAttribute('aria-hidden')).toBe('true');
    expect(tag.textContent).toBe('Preview');
  });
});
