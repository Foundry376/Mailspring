import { AttachmentStore, File, Message, MessageBodyProcessor } from 'mailspring-exports';
import MessageItemBody from '../internal_packages/message-list/lib/message-item-body';

describe('message inline recovery', () => {
  it('shows text after the lease grant without downloading unrelated Content-ID attachments', async () => {
    const image = new File({ id: 'inline-image', contentId: 'logo', filename: 'logo.png' });
    const pdf = new File({ id: 'ordinary-pdf', contentId: 'report', filename: 'report.pdf' });
    const message = new Message({
      id: 'inline-message',
      body: '<p>Readable offline</p><img src="cid:logo">',
      files: [image, pdf],
    });
    spyOn(MessageBodyProcessor, 'retrieveCached').andReturn(null);
    const view = new MessageItemBody({ message, downloads: {} }, {});
    view._mounted = true;
    spyOn(view, 'setState').andCallFake((patch) => Object.assign(view.state, patch));
    let grant: (value: boolean) => void;
    let finishDownload: () => void;
    spyOn(view._inlineLeases, 'hold').andCallFake(
      () => new Promise<boolean>((resolve) => (grant = resolve))
    );
    spyOn(AttachmentStore, 'withFile').andCallFake(
      () => new Promise<void>((resolve) => (finishDownload = resolve))
    );
    const recovery = view._holdInlineFiles();
    expect(view.state.inlineReady).toBe(false);
    expect(AttachmentStore.withFile).not.toHaveBeenCalled();
    grant(true);
    await Promise.resolve();
    expect(view.state.inlineReady).toBe(true);
    expect((AttachmentStore.withFile as jasmine.Spy).calls.length).toBe(1);
    expect((AttachmentStore.withFile as jasmine.Spy).calls[0].args[0]).toBe(image);
    finishDownload();
    await recovery;
  });
});
