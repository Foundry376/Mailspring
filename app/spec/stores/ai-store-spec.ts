import AIStore, {
  LiteLLMBackend,
  LocalBackend,
  OpenRouterBackend,
} from '../../src/flux/stores/ai-store';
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

    it("is off when the selected backend can't do what the feature needs", function () {
      AIStore.setEnabled(true);
      expect(AIStore.isFeatureOn(DRAFTING.id)).toBe(false);
      expect(AIStore.features().map((f) => f.id)).not.toContain(DRAFTING.id);

      AIStore.setBackend('openrouter');
      expect(AIStore.isFeatureOn(DRAFTING.id)).toBe(true);
      expect(AIStore.features().map((f) => f.id)).toContain(DRAFTING.id);
    });

    it('is off for features nobody registered', function () {
      AIStore.setEnabled(true);
      expect(AIStore.isFeatureOn('not-registered')).toBe(false);
    });
  });

  describe('backend', function () {
    it('is the on-device backend unless OpenRouter is selected', function () {
      expect(AIStore.backend()).toBe(LocalBackend);
      config['core.ai.backend'] = 'openrouter';
      expect(AIStore.backend()).toBe(OpenRouterBackend);
      config['core.ai.backend'] = 'litellm';
      expect(AIStore.backend()).toBe(LiteLLMBackend);
      expect(LiteLLMBackend.remote).toBe(true);
    });

    it('lets a LiteLLM proxy do everything OpenRouter can', function () {
      config['core.ai.backend'] = 'litellm';
      expect(AIStore.can('draft', 'multi-message')).toBe(true);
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
      AIStore.setBackend('openrouter');
      expect(AIStore.readiness()).toBe('no-key');
      config['core.ai.openrouter.hasKey'] = true;
      expect(AIStore.readiness()).toBe('ready');
    });
  });

  describe('LiteLLM settings', function () {
    it('is ready once a model is picked; the key is optional', function () {
      AIStore.setEnabled(true);
      AIStore.setBackend('litellm');
      expect(AIStore.readiness()).toBe('no-key');
      expect(AIStore.liteLLMUrl()).toBe('http://localhost:4000');
      AIStore.setLiteLLMModel('  gpt-4.1-mini ');
      expect(AIStore.liteLLMModel()).toBe('gpt-4.1-mini');
      expect(AIStore.hasLiteLLMKey()).toBe(false);
      expect(AIStore.readiness()).toBe('ready');
    });

    it('keeps the proxy address the user typed, trimmed, and forgets an empty one', function () {
      AIStore.setLiteLLMUrl(' https://gw.example.com/litellm ');
      expect(AIStore.liteLLMUrl()).toBe('https://gw.example.com/litellm');
      AIStore.setLiteLLMUrl('   ');
      expect(AIStore.liteLLMUrl()).toBe('http://localhost:4000');
    });

    it('keeps LiteLLM when turning AI on only if a model is picked', function () {
      AIStore.setBackend('litellm');
      AIStore.turnOn();
      expect(AIStore.backend()).toBe(LocalBackend);

      AIStore.setEnabled(false);
      AIStore.setBackend('litellm');
      AIStore.setLiteLLMModel('gemini-2.5-flash');
      expect(AIStore.willRunRemotely()).toBe(true);
      AIStore.turnOn();
      expect(AIStore.backend()).toBe(LiteLLMBackend);
    });
  });

  describe('turnOn', function () {
    it('keeps OpenRouter only when it has a key, else runs on this computer', function () {
      AIStore.setBackend('openrouter');
      AIStore.turnOn();
      expect(AIStore.backend()).toBe(LocalBackend);
      expect(AIStore.isEnabled()).toBe(true);

      AIStore.setEnabled(false);
      AIStore.setBackend('openrouter');
      config['core.ai.openrouter.hasKey'] = true;
      expect(AIStore.willRunRemotely()).toBe(true);
      AIStore.turnOn();
      expect(AIStore.backend()).toBe(OpenRouterBackend);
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
