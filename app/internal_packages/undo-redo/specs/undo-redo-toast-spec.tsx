import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';

import {
  Actions,
  DatabaseStore,
  Message,
  SyncbackMetadataTask,
  UndoRedoStore,
} from 'mailspring-exports';
import UndoRedoToast from '../lib/undo-redo-toast';
import { PLUGIN_ID } from '../../send-later/lib/send-later-constants';

describe('UndoRedoToast', function undoRedoToast() {
  let node: HTMLElement;

  beforeEach(() => {
    node = document.createElement('div');
    ReactDOM.render(<UndoRedoToast />, node);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(node);
  });

  describe('Send now instead', () => {
    it('brings the expiration forward and keeps the send action the draft was sent with', async () => {
      const undoSendMetadata = {
        expiration: new Date(Date.now() + 5000),
        isUndoSend: true,
        actionKey: 'send-and-archive',
      };
      const draft = new Message({ id: 'draft-1', accountId: 'a1', headerMessageId: 'h1' });
      draft.directlyAttachMetadata(PLUGIN_ID, undoSendMetadata);
      const undoSendTask = SyncbackMetadataTask.forSaving({
        model: draft,
        pluginId: PLUGIN_ID,
        value: undoSendMetadata,
        undoValue: { expiration: null, isUndoSend: true },
      });
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(draft));
      spyOn(UndoRedoStore, 'getMostRecent').andReturn({ id: 'block-1', tasks: [undoSendTask] });
      spyOn(Actions, 'queueTask');
      UndoRedoStore.trigger();

      const before = Math.floor(Date.now() / 1000);
      Simulate.click(node.querySelector('.send-action-text').parentElement);
      await new Promise((resolve) => setImmediate(resolve));

      expect((Actions.queueTask as any).callCount).toBe(1);
      const task = (Actions.queueTask as any).mostRecentCall.args[0];
      expect(task.modelId).toBe('draft-1');
      expect(task.pluginId).toBe(PLUGIN_ID);
      expect(task.value.actionKey).toBe('send-and-archive');
      expect(task.value.isUndoSend).toBe(true);
      expect(task.value.expiration >= before).toBe(true);
      expect(task.value.expiration <= Math.floor(Date.now() / 1000)).toBe(true);
    });
  });
});
