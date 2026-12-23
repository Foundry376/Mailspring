import React from 'react';
import ReactDOM from 'react-dom';
import { AttachmentItem } from '../../src/components/attachment-items';

describe('AttachmentItem', function () {
  it('draws the thumbnail of a file whose name has an apostrophe', function () {
    const host = document.createElement('div');
    ReactDOM.render(
      <AttachmentItem
        className="file-wrap"
        displayName="Sam's invoice.pdf"
        filePath="/files/Sam's invoice.pdf"
        filePreviewPath="/files/Sam's invoice.pdf.png"
        onRemoveAttachment={() => {}}
      />,
      host
    );
    const thumbnail = host.querySelector('.file-thumbnail-preview') as HTMLElement;
    expect(thumbnail.style.backgroundImage).toContain("Sam's%20invoice.pdf.png");
    ReactDOM.unmountComponentAtNode(host);
  });
});
