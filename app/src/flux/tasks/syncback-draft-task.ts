import { Task } from './task';
import * as Attributes from '../attributes';
import { Message } from '../models/message';
import { localized } from '../../intl';
import { AttributeValues } from '../models/model';

export class SyncbackDraftTask extends Task {
  static attributes = {
    ...Task.attributes,

    headerMessageId: Attributes.String({
      modelKey: 'headerMessageId',
    }),
    draft: Attributes.Obj({
      modelKey: 'draft',
      itemClass: Message,
    }),
  };

  draft: Message;
  headerMessageId: string;

  constructor({ draft, ...rest }: AttributeValues<typeof SyncbackDraftTask.attributes> = {}) {
    super(rest);
    this.draft = draft;
    this.accountId = draft ? draft.accountId : undefined;
    this.headerMessageId = draft ? draft.headerMessageId : undefined;
  }

  onError({ key, debuginfo }: { key: string; debuginfo: string }) {
    if (key === 'no-drafts-folder') {
      AppEnv.showErrorDialog({
        title: localized('Drafts folder not found'),
        message: localized(
          "Mailspring can't find your Drafts folder. To create and send mail, visit Preferences > Accounts and choose a Drafts folder."
        ),
      });
    }
  }
}
