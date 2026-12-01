import AIStore from '../../src/flux/stores/ai-store';
import LocalModelStore from '../../src/flux/stores/local-model-store';

const SUMMARIES = {
  id: 'spec-summaries',
  displayName: 'Summaries',
  description: 'One line per message',
  requires: ['summarize' as const],
};

const DRAFTING = {
  id: 'spec-drafting',
  displayName: 'Drafting',
  description: 'Write replies',
  requires: ['draft' as const],
};

describe('AIStore', function () {
  let config: { [key: string]: any };
  let modelKind: string | null;

  beforeEach(function () {
    config = {};
    modelKind = 'ready';
    spyOn(LocalModelStore, 'status').andCallFake(() =>
      modelKind ? ({ state: { kind: modelKind } } as any) : null
    );
    spyOn(AppEnv.config, 'get').andCallFake((key: string) => config[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key: string, value: any) => {
      config[key] = value;
    });
    AIStore.registerFeature(SUMMARIES);
    AIStore.registerFeature(DRAFTING);
  });

  afterEach(function () {
    AIStore.unregisterFeature(SUMMARIES.id);
    AIStore.unregisterFeature(DRAFTING.id);
  });

  describe('isFeatureOn', function () {
    it('is off until the user turns AI features on', function () {
      expect(AIStore.isFeatureOn(SUMMARIES.id)).toBe(false);
      AIStore.setEnabled(true);
      expect(AIStore.isFeatureOn(SUMMARIES.id)).toBe(true);
    });

    it('respects the switch for a single feature', function () {
      AIStore.setEnabled(true);
      AIStore.setFeatureEnabled(SUMMARIES.id, false);
      expect(AIStore.isFeatureOn(SUMMARIES.id)).toBe(false);
    });

    it("is off when the backend can't do what the feature needs", function () {
      AIStore.setEnabled(true);
      expect(AIStore.isFeatureOn(DRAFTING.id)).toBe(false);
      expect(AIStore.features().map((f) => f.id)).not.toContain(DRAFTING.id);
    });

    it('is off for features nobody registered', function () {
      AIStore.setEnabled(true);
      expect(AIStore.isFeatureOn('not-registered')).toBe(false);
    });
  });

  describe('readiness', function () {
    it('says why AI can or cannot answer yet', function () {
      expect(AIStore.readiness()).toBe('off');
      AIStore.setEnabled(true);
      expect(AIStore.readiness()).toBe('ready');
      modelKind = 'downloading';
      expect(AIStore.readiness()).toBe('preparing');
      modelKind = null;
      expect(AIStore.readiness()).toBe('checking');
    });
  });

  describe('run on the on-device backend', function () {
    it('renders each item as a chat prompt for the local model', function () {
      spyOn(LocalModelStore, 'run').andReturn(Promise.resolve([]));
      AIStore.run({
        ownerId: 'spec',
        priority: 1,
        promptKey: 'spec-v1',
        system: 'Summarize.',
        jsonSchema: null,
        items: [{ id: 'm1', user: 'Hello' }],
      });
      const req = (LocalModelStore.run as jasmine.Spy).mostRecentCall.args[0];
      expect(req.ownerId).toBe('spec');
      expect(req.promptKey).toBe('spec-v1');
      expect(req.items[0].id).toBe('m1');
      expect(req.items[0].prompt).toContain('<|im_start|>system\nSummarize.<|im_end|>');
      expect(req.items[0].prompt).toContain('<|im_start|>user\nHello<|im_end|>');
    });
  });
});
