import { AgentTransport } from '../lib/agent/client';
import { AgentSessionStore } from '../lib/agent/store';
import { AgentAPIError } from '../lib/agent/types';
import * as launch from '../lib/authoring-panel/launch';
import { openPanelForNewView, openPanelForView } from '../lib/authoring-panel';
import { ViewManifest } from '../lib/view-registry';

const VIEW = 'daily-briefing-abc123';
const CURRENT = {
  manifest: { name: 'Daily Briefing', permissions: [] },
  files: { 'View.jsx': 'export default () => null;\n' },
};

// The spec runner fakes setTimeout, so drain the microtask queue instead.
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const manifest = (): ViewManifest =>
  ({
    id: VIEW,
    name: 'Daily Briefing',
    placement: 'page',
    permissions: [],
    source: 'user',
    dir: '/tmp/none',
    json: { name: 'Daily Briefing', starter: { id: 'daily-briefing', version: null } },
  }) as any;

describe('Opening the authoring panel for a View', function () {
  let transport: { [K in keyof AgentTransport]: jasmine.Spy };
  let createView: jasmine.Spy;
  let showUpgrade: jasmine.Spy;

  const noSession = () =>
    Promise.reject(new AgentAPIError('No session', { statusCode: 404, code: 'no_session' }));
  const openStream = (viewId, onEvent, signal, onOpen) => {
    if (onOpen) onOpen();
    return new Promise(() => {});
  };

  beforeEach(() => {
    transport = {
      createSession: jasmine
        .createSpy('createSession')
        .andReturn(Promise.resolve({ viewId: VIEW, sessionId: 's', resumed: false })),
      sendMessage: jasmine.createSpy('sendMessage').andReturn(Promise.resolve()),
      sendToolResult: jasmine.createSpy('sendToolResult').andReturn(Promise.resolve()),
      interrupt: jasmine.createSpy('interrupt').andReturn(Promise.resolve()),
      budget: jasmine.createSpy('budget').andReturn(Promise.resolve({ maxListCostCents: 400 })),
      usage: jasmine.createSpy('usage').andCallFake(() => Promise.reject(new Error('offline'))),
      streamEvents: jasmine.createSpy('streamEvents').andCallFake(noSession),
    };
    createView = jasmine.createSpy('createView');
    showUpgrade = jasmine.createSpy('showUpgrade');
    AgentSessionStore.configure({
      createView,
      transport: transport as any,
      publicKey: () => '',
      lastAcceptedRevision: () => 0,
      setAcceptedRevision: () => {},
      buildExamples: async (threadIds) =>
        threadIds.map((threadId) => ({
          messageId: `m-${threadId}`,
          threadId,
          from: [],
          text: '',
        })) as any,
      currentBundle: () => CURRENT as any,
      currentRevision: () => 'abc',
      agentCode: () => null,
      setAgentCode: () => {},
      saveCheckpoint: () => false,
      hasCheckpoint: () => false,
      showView: () => {},
      onScreen: () => false,
      listenToScreen: () => () => {},
      revertView: () => {},
      showUpgrade,
    });
    spyOn(launch, 'viewById').andReturn(manifest());
  });

  afterEach(() => {
    AgentSessionStore.setActive(null);
  });

  it('shows the composer without creating a session, and attaches to its history', async () => {
    await openPanelForView(VIEW);
    const s = AgentSessionStore.session(VIEW);
    expect(AgentSessionStore.activeViewId()).toBe(VIEW);
    expect(s.intro).toBe(true);
    expect(s.error).toBe(null);
    expect(transport.streamEvents).toHaveBeenCalled();
    expect(transport.createSession).not.toHaveBeenCalled();
  });

  it('starts a session seeded with the current code on the first message', async () => {
    await openPanelForView(VIEW);
    transport.streamEvents.andCallFake(openStream);
    await AgentSessionStore.sendMessage(VIEW, 'Add a weather section');
    await flush();
    const args = transport.createSession.mostRecentCall.args[0];
    expect(args.request).toBe('Add a weather section');
    expect(args.current).toEqual(CURRENT);
    expect(transport.sendMessage).not.toHaveBeenCalled();
    expect(AgentSessionStore.session(VIEW).intro).toBe(false);
  });

  it('sends to the existing session when the stream opens for a View that has one', async () => {
    transport.streamEvents.andCallFake(openStream);
    await openPanelForView(VIEW);
    await AgentSessionStore.sendMessage(VIEW, 'Make it blue');
    expect(transport.sendMessage).toHaveBeenCalled();
    expect(transport.createSession).not.toHaveBeenCalled();
  });

  it('reopens a conversation this window already has', async () => {
    transport.streamEvents.andCallFake(openStream);
    await AgentSessionStore.start({ viewId: VIEW, name: 'Daily Briefing', request: 'Hi' });
    AgentSessionStore.setActive(null);
    transport.streamEvents.reset();
    await openPanelForView(VIEW);
    expect(AgentSessionStore.activeViewId()).toBe(VIEW);
    expect(AgentSessionStore.session(VIEW).transcript.length).toBe(1);
    expect(transport.streamEvents).not.toHaveBeenCalled();
  });

  describe('for a new View', () => {
    it('creates nothing until the form is submitted, then starts its session in place', async () => {
      await openPanelForNewView();
      const form = AgentSessionStore.activeSession();
      expect(form.newView).toBeTruthy();
      await AgentSessionStore.attachThreads(form.viewId, ['t1']);
      expect(createView).not.toHaveBeenCalled();
      expect(transport.streamEvents).not.toHaveBeenCalled();
      expect(transport.createSession).not.toHaveBeenCalled();

      transport.streamEvents.andCallFake(openStream);
      await AgentSessionStore.startNew(form.viewId, 'Receipts', 'Total my receipts');
      expect(createView).toHaveBeenCalledWith(form.viewId, 'Receipts');
      const args = transport.createSession.mostRecentCall.args[0];
      expect(args.name).toBe('Receipts');
      expect(args.request).toBe('Total my receipts');
      expect(args.examples.map((e) => e.threadId)).toEqual(['t1']);
      expect(AgentSessionStore.activeViewId()).toBe(form.viewId);
      expect(AgentSessionStore.activeSession().newView).toBe(null);
    });

    it('returns to the unsubmitted form, but starts another once it was submitted', async () => {
      await openPanelForNewView();
      const { viewId, newView } = AgentSessionStore.activeSession();
      await AgentSessionStore.attachThreads(viewId, ['t1']);
      AgentSessionStore.setActive(null);
      await openPanelForNewView();
      expect(AgentSessionStore.activeViewId()).toBe(viewId);
      expect(AgentSessionStore.activeSession().attachedExamples.length).toBe(1);
      expect(AgentSessionStore.activeSession().newView).not.toBe(newView);

      transport.streamEvents.andCallFake(openStream);
      await AgentSessionStore.startNew(viewId, 'Receipts', 'Total my receipts');
      await openPanelForNewView();
      expect(AgentSessionStore.activeViewId()).not.toBe(viewId);
    });

    it('tells the agent where a View was started, only when that was beside an email', async () => {
      transport.streamEvents.andCallFake(openStream);
      await openPanelForNewView('thread-sidebar');
      const sidebar = AgentSessionStore.activeViewId();
      await AgentSessionStore.startNew(sidebar, 'Notes', 'Show notes');
      expect(transport.createSession.mostRecentCall.args[0].origin).toBe('thread-sidebar');

      await openPanelForNewView();
      await AgentSessionStore.startNew(AgentSessionStore.activeViewId(), 'Trips', 'Show trips');
      expect('origin' in transport.createSession.mostRecentCall.args[0]).toBe(false);

      await AgentSessionStore.sendMessage(sidebar, 'Make it blue');
      expect(transport.createSession.callCount).toBe(2);
    });

    it('offers Pro and keeps the form when the free build is used up', async () => {
      transport.usage.andReturn(
        Promise.resolve({
          plan: 'free',
          builds: { used: 1, limit: 1 },
          spend: { usedCents: 0, limitCents: 250 },
          resetsAt: null,
        })
      );
      await openPanelForNewView();
      await flush();
      const { viewId } = AgentSessionStore.activeSession();
      await AgentSessionStore.startNew(viewId, 'Receipts', 'Total my receipts');
      expect(showUpgrade).toHaveBeenCalled();
      expect(createView).not.toHaveBeenCalled();
      expect(AgentSessionStore.activeSession().newView).toBeTruthy();
    });

    it('keeps the form and says why when the View can’t be created', async () => {
      createView.andCallFake(() => {
        throw new Error('disk full');
      });
      await openPanelForNewView();
      const { viewId } = AgentSessionStore.activeSession();
      await AgentSessionStore.startNew(viewId, 'Receipts', 'Total my receipts');
      const s = AgentSessionStore.activeSession();
      expect(s.error.message).toBe('disk full');
      expect(s.newView).toBeTruthy();
      expect(transport.createSession).not.toHaveBeenCalled();
    });
  });
});
