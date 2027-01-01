import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { ContactStore, Contact, ContactGroup } from 'mailspring-exports';

import { ParticipantsTextField } from 'mailspring-component-kit';

const participant1 = new Contact({
  id: 'local-1',
  email: 'ben@mailspring.com',
});
const participant2 = new Contact({
  id: 'local-2',
  email: 'ben@example.com',
  name: 'Ben Gotow',
});
const participant3 = new Contact({
  id: 'local-3',
  email: 'evan@mailspring.com',
  name: 'Evan Morikawa',
});

describe('ParticipantsTextField recipients', function () {
  afterEach(cleanup);

  const chipText = (name: string, email: string) => {
    const { container } = render(
      <ParticipantsTextField
        field="to"
        label="to"
        participants={{ to: [new Contact({ name, email })], cc: [], bcc: [], replyTo: [] }}
        change={jasmine.createSpy('change')}
      />
    );
    return container.querySelector('.token .participant-primary').textContent;
  };

  it('shows the name alone, or the address when there is no name', function () {
    expect(chipText('Ben Gotow', 'ben@example.com')).toBe('Ben Gotow');
    cleanup();
    expect(chipText('', 'ben@example.com')).toBe('ben@example.com');
  });

  it('also shows the address when the name holds a different one', function () {
    for (const name of ['ceo@example.com', "'ceo@example.com'", 'The CEO (ceo@example.com)']) {
      expect(chipText(name, 'ben@mailspring.com')).toBe(`${name} <ben@mailspring.com>`);
      cleanup();
    }
  });

  it('shows the name alone when it holds the same address', function () {
    expect(chipText('Ben@Example.com', 'ben@example.com')).toBe('Ben@Example.com');
    cleanup();
    expect(chipText("'ben@example.com'", 'ben@example.com')).toBe('ben@example.com');
  });
});

describe('ParticipantsTextField suggestions', function () {
  const group = new ContactGroup({ id: 'g1', name: 'Bens' });
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  afterEach(cleanup);

  beforeEach(async function () {
    this.suggestions = [participant2, participant3];
    spyOn(ContactStore, 'searchContacts').andCallFake(async () => this.suggestions);
    spyOn(ContactStore, 'searchContactGroups').andCallFake(async (input) => (input ? [group] : []));
    spyOn(ContactStore, 'removeSuggestions');
    spyOn(ContactStore, 'restoreSuggestions');

    const { container } = render(
      <ParticipantsTextField
        field="to"
        label="to"
        participants={{ to: [], cc: [], bcc: [], replyTo: [] }}
        change={jasmine.createSpy('change')}
      />
    );
    this.container = container;
    this.input = container.querySelector('input');
    this.rows = () =>
      Array.from(container.querySelectorAll('.item')).map((i: Element) => i.textContent);
    this.notice = () => container.querySelector('.completions-notice');
    this.removeButton = (index) =>
      container.querySelectorAll('.item')[index].querySelector('.remove-suggestion');

    fireEvent.change(this.input, { target: { value: 'be' } });
    await flush();
  });

  it('offers to remove a suggested address, and not a suggested group', function () {
    expect(this.rows()).toEqual([
      'Bens',
      'Ben Gotow(ben@example.com)',
      'Evan Morikawa(evan@mailspring.com)',
    ]);
    expect(this.removeButton(0)).toBe(null);
    expect(this.removeButton(1)).not.toBe(null);
  });

  describe('when the button on a suggestion is clicked', function () {
    beforeEach(async function () {
      this.suggestions = [participant3];
      this.picked = !fireEvent.mouseDown(this.removeButton(1));
      fireEvent.click(this.removeButton(1));
      await flush();
    });

    it('removes that address from suggestions without adding it as a recipient', function () {
      expect(ContactStore.removeSuggestions).toHaveBeenCalledWith(['ben@example.com']);
      expect(this.rows()).toEqual(['Bens', 'Evan Morikawa(evan@mailspring.com)']);
      expect(this.container.querySelectorAll('.token').length).toBe(0);
      expect(this.picked).toBe(true);
    });

    it('says so, and puts the address back on Undo', async function () {
      expect(this.notice().textContent).toContain('Removed ben@example.com from suggestions');
      this.suggestions = [participant2, participant3];
      expect(fireEvent.mouseDown(this.notice().querySelector('button'))).toBe(false);
      fireEvent.click(this.notice().querySelector('button'));
      await flush();
      expect(ContactStore.restoreSuggestions).toHaveBeenCalledWith(['ben@example.com']);
      expect(this.notice()).toBe(null);
      expect(this.rows().length).toBe(3);
    });

    it('stops saying so once the suggestions are dismissed', async function () {
      fireEvent.keyDown(this.input, { key: 'Escape' });
      await flush();
      expect(this.notice()).toBe(null);
    });

    it('keeps saying so while the user types on', async function () {
      fireEvent.change(this.input, { target: { value: 'ben' } });
      await flush();
      expect(this.notice()).not.toBe(null);
    });
  });

  it('refuses to remove a group on Shift+Delete', async function () {
    fireEvent.keyDown(this.input, { key: 'Delete', shiftKey: true });
    await flush();
    expect(ContactStore.removeSuggestions).not.toHaveBeenCalled();
    expect(this.rows().length).toBe(3);
    expect(this.notice()).toBe(null);
  });

  describe('when a suggestion is right-clicked', function () {
    beforeEach(function () {
      this.items = [];
      this.popup = jasmine.createSpy('popup');
      spyOn(require('@electron/remote').Menu, 'buildFromTemplate').andCallFake((template) => {
        this.items = template;
        return { popup: this.popup };
      });
    });

    it('offers to remove an address from suggestions', async function () {
      fireEvent.contextMenu(this.container.querySelectorAll('.item')[2]);
      expect(this.items.map((i) => i.label)).toEqual([
        'Remove from Suggestions',
        'Manage Suggestions...',
      ]);
      expect(this.popup).toHaveBeenCalled();
      this.items[0].click();
      await flush();
      expect(ContactStore.removeSuggestions).toHaveBeenCalledWith(['evan@mailspring.com']);
    });

    it('opens Contacts at the suggestions found in mail, with no draft to name an account', function () {
      spyOn(require('electron').ipcRenderer, 'send');
      fireEvent.contextMenu(this.container.querySelectorAll('.item')[2]);
      this.items[1].click();
      expect(require('electron').ipcRenderer.send).toHaveBeenCalledWith(
        'command',
        'application:show-contacts',
        { foundInMailAccountId: undefined }
      );
    });

    it("names the draft's account when there is one", async function () {
      cleanup();
      const { container } = render(
        <ParticipantsTextField
          field="to"
          label="to"
          participants={{ to: [], cc: [], bcc: [], replyTo: [] }}
          change={jasmine.createSpy('change')}
          draft={{ accountId: 'work' } as any}
        />
      );
      fireEvent.change(container.querySelector('input'), { target: { value: 'be' } });
      await flush();
      spyOn(require('electron').ipcRenderer, 'send');
      fireEvent.contextMenu(container.querySelectorAll('.item')[2]);
      this.items[1].click();
      expect(require('electron').ipcRenderer.send.mostRecentCall.args[2]).toEqual({
        foundInMailAccountId: 'work',
      });
    });

    it('offers nothing for a group', function () {
      fireEvent.contextMenu(this.container.querySelectorAll('.item')[0]);
      expect(this.items).toEqual([]);
    });
  });
});

xdescribe('ParticipantsTextField', function ParticipantsTextFieldSpecs() {
  afterEach(cleanup);

  beforeEach(function () {
    spyOn(AppEnv, 'isMainWindow').andReturn(true);
    this.propChange = jasmine.createSpy('change');

    this.fieldName = 'to';
    this.participants = {
      to: [participant1, participant2],
      cc: [participant3],
      bcc: [],
    };

    const { container } = render(
      <ParticipantsTextField
        field={this.fieldName}
        label={this.fieldName}
        visible
        participants={this.participants}
        draft={{ id: 'draft-1' } as any}
        session={{} as any}
        change={this.propChange}
      />
    );
    this.container = container;

    this.expectInputToYield = (input, expected) => {
      const reviver = function reviver(k, v) {
        if (k === 'id' || k === 'client_id' || k === 'server_id' || k === 'object') {
          return undefined;
        }
        return v;
      };
      runs(() => {
        const inputEl = this.container.querySelector('input');
        fireEvent.change(inputEl, { target: { value: input } });
        advanceClock(100);
        return fireEvent.keyDown(inputEl, { key: 'Enter', keyCode: 9 });
      });
      waitsFor(() => {
        return this.propChange.calls.length > 0;
      });
      runs(() => {
        let found = this.propChange.mostRecentCall.args[0];
        found = JSON.parse(JSON.stringify(found), reviver);
        expect(found).toEqual(JSON.parse(JSON.stringify(expected), reviver));

        // This advance clock needs to be here because our waitsFor latch
        // catches the first time that propChange gets called. More stuff
        // may happen after this and we need to advance the clock to
        // "clear" all of that. If we don't do this it throws errors about
        // `setState` being called on unmounted components :(
        return advanceClock(100);
      });
    };
  });

  it('renders into the document', function () {
    expect(this.container.querySelector('input') !== null).toBe(true);
  });

  describe('inserting participant text', () => {
    it('should fire onChange with an updated participants hash', function () {
      this.expectInputToYield('abc@abc.com', {
        to: [
          participant1,
          participant2,
          new Contact({ name: 'abc@abc.com', email: 'abc@abc.com' }),
        ],
        cc: [participant3],
        bcc: [],
      });
    });

    it('should remove added participants from other fields', function () {
      this.expectInputToYield(participant3.email, {
        to: [
          participant1,
          participant2,
          new Contact({ name: participant3.email, email: participant3.email }),
        ],
        cc: [],
        bcc: [],
      });
    });

    it('should use the name of an existing contact in the ContactStore if possible', function () {
      spyOn(ContactStore, 'searchContacts').andCallFake((val) => {
        if (val === participant3.name) {
          return Promise.resolve([participant3]);
        }
        return Promise.resolve([]);
      });

      this.expectInputToYield(participant3.name, {
        to: [participant1, participant2, participant3],
        cc: [],
        bcc: [],
      });
    });

    it("should use the plain email if that's what's entered", function () {
      spyOn(ContactStore, 'searchContacts').andCallFake((val) => {
        if (val === participant3.name) {
          return Promise.resolve([participant3]);
        }
        return Promise.resolve([]);
      });

      this.expectInputToYield(participant3.email, {
        to: [participant1, participant2, new Contact({ email: 'evan@mailspring.com' })],
        cc: [],
        bcc: [],
      });
    });

    it('should not have the same contact auto-picked multiple times', function () {
      spyOn(ContactStore, 'searchContacts').andCallFake((val) => {
        if (val === participant2.name) {
          return Promise.resolve([participant2]);
        }
        return Promise.resolve([]);
      });

      this.expectInputToYield(participant2.name, {
        to: [
          participant1,
          participant2,
          new Contact({ email: participant2.name, name: participant2.name }),
        ],
        cc: [participant3],
        bcc: [],
      });
    });

    describe('when text contains Name (Email) formatted data', () => {
      it('should correctly parse it into named Contact objects', function () {
        const newContact1 = new Contact({
          id: 'b1',
          name: 'Ben Imposter',
          email: 'imposter@mailspring.com',
        });
        const newContact2 = new Contact({
          name: 'Mailspring Team',
          email: 'feedback@mailspring.com',
        });

        const inputs = [
          'Ben Imposter <imposter@mailspring.com>, Mailspring Team <feedback@mailspring.com>',
          '\n\nbla\nBen Imposter (imposter@mailspring.com), Mailspring Team (feedback@mailspring.com)',
          'Hello world! I like cheese. \rBen Imposter (imposter@mailspring.com)\nMailspring Team (feedback@mailspring.com)',
          'Ben Imposter<imposter@mailspring.com>Mailspring Team (feedback@mailspring.com)',
        ];

        for (const input of inputs) {
          this.expectInputToYield(input, {
            to: [participant1, participant2, newContact1, newContact2],
            cc: [participant3],
            bcc: [],
          });
        }
      });
    });

    describe('when text contains emails mixed with garbage text', () => {
      it('should still parse out emails into Contact objects', function () {
        const newContact1 = new Contact({
          id: 'gm',
          name: 'garbage-man@mailspring.com',
          email: 'garbage-man@mailspring.com',
        });
        const newContact2 = new Contact({
          id: 'rm',
          name: 'recycling-guy@mailspring.com',
          email: 'recycling-guy@mailspring.com',
        });

        const inputs = [
          "Hello world I real. \n asd. garbage-man@mailspring.com—he's cool Also 'recycling-guy@mailspring.com'!",
          'garbage-man@mailspring.com1WHOA I REALLY HATE DATA,recycling-guy@mailspring.com',
          'nils.com garbage-man@mailspring.com @mailspring.com nope@.com nope! recycling-guy@mailspring.com HOLLA AT recycling-guy@mailspring.',
        ];

        for (const input of inputs) {
          this.expectInputToYield(input, {
            to: [participant1, participant2, newContact1, newContact2],
            cc: [participant3],
            bcc: [],
          });
        }
      });
    });
  });
});
