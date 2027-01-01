import React from 'react';
import { shell } from 'electron';
import classnames from 'classnames';
import { AIStore, LocalModelStore, localized } from 'mailspring-exports';
import type { AIBackendId, LocalModelStatus } from 'mailspring-exports';
import {
  LocalModelSettings,
  SettingsGroup,
  SettingsNotice,
  SettingsPageHeading,
  SettingsRow,
  Switch,
  Tag,
  TextField,
  TextSelect,
  onUseSystemModel,
  setAIEnabled,
} from 'mailspring-component-kit';

function useStoreVersion(...stores: { listen: (cb: () => void) => () => void }[]) {
  const [, setVersion] = React.useState(0);
  React.useEffect(() => {
    const unlisteners = stores.map((s) => s.listen(() => setVersion((v) => v + 1)));
    return () => unlisteners.forEach((u) => u());
  }, []);
}

/** Apple Intelligence or the model Mailspring downloads, on Macs that have both. */
function LocalModelChoice({ status }: { status: LocalModelStatus }) {
  if (!status.system.available || status.state.kind === 'disabled') {
    return <span className="settings-row-value">{status.state.label}</span>;
  }
  const onChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (e.target.value === 'qwen') {
      LocalModelStore.setProvider('qwen');
    } else {
      onUseSystemModel(status);
    }
  };
  return (
    <TextSelect aria-label={localized('Model')} value={status.provider} onChange={onChange}>
      <option value="auto">{status.system.name}</option>
      <option value="qwen">{status.downloadable.label}</option>
    </TextSelect>
  );
}

function LocalModelSection() {
  const status = LocalModelStore.status();
  return (
    <SettingsGroup
      heading={localized('On this computer')}
      description={localized(
        'Uses Apple Intelligence if your Mac has it. Otherwise, downloads a small model that runs locally.'
      )}
    >
      {status ? (
        <SettingsRow
          label={localized('Model')}
          hint={<LocalModelSettings status={status} intro={null} />}
        >
          <LocalModelChoice status={status} />
        </SettingsRow>
      ) : (
        <SettingsRow label={localized('Checking…')} />
      )}
    </SettingsGroup>
  );
}

const OPENROUTER_KEYS_URL = 'https://openrouter.ai/settings/keys';
const OPENROUTER_PRIVACY_URL = 'https://openrouter.ai/settings/privacy';

/** Suggestions only; any OpenRouter model that supports structured outputs works. */
const SUGGESTED_MODELS = [
  { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5' },
  { id: 'deepseek/deepseek-v4.1-flash', label: 'DeepSeek V4.1 Flash' },
  { id: 'openai/gpt-5-nano', label: 'GPT-5 nano' },
  { id: 'google/gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' },
];

const OFF = 'off';

/**
 * AI's one choice: off, or on with where it runs. Picking a place turns AI on there, so this
 * computer starts its download; turning it off asks first, since that deletes the model.
 */
function AIChoice() {
  const value = AIStore.isEnabled() ? AIStore.backend().id : OFF;
  const onChange = (choice: AIBackendId | typeof OFF) => {
    if (choice === OFF) {
      setAIEnabled(false);
      return;
    }
    AIStore.setBackend(choice);
    AIStore.setEnabled(true);
  };
  // A radio group picks each choice the arrow keys pass over, and each pick here acts at once
  // (this computer starts its download; Off asks first), so the arrows only move focus and
  // Space or a click picks.
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const radios = Array.from(e.currentTarget.querySelectorAll('input'));
    const from = radios.indexOf(document.activeElement as HTMLInputElement);
    radios[(from + step + radios.length) % radios.length].focus();
  };
  const option = (id: AIBackendId | typeof OFF, title: string, detail?: string, remote = false) => (
    <div>
      <label>
        <input
          type="radio"
          name="aiChoice"
          value={id}
          checked={value === id}
          onChange={() => onChange(id)}
        />
        <span>
          {title}
          {remote && <Tag type="warning">{localized('Remote')}</Tag>}
        </span>
      </label>
      {detail && <div className="settings-row-hint">{detail}</div>}
    </div>
  );
  return (
    <div className="settings-radio-set">
      <div className="settings-row-label" id="ai-choice-label">
        {localized('Use AI features')}
      </div>
      <div className="settings-row-hint">
        {localized('Uses AI to summarize mail and pull out details, in your mailbox and in Views.')}
      </div>
      <div role="radiogroup" aria-labelledby="ai-choice-label" onKeyDown={onKeyDown}>
        {option(OFF, localized('Off'))}
        {option(
          'local',
          localized('On this computer'),
          localized('Private: your mail never leaves this computer.')
        )}
        {option(
          'openrouter',
          'OpenRouter',
          localized(
            'Sends the text of your mail to OpenRouter, using your own key. Larger models can also write and rewrite.'
          ),
          true
        )}
        {option(
          'litellm',
          'LiteLLM',
          localized(
            'Sends the text of your mail to your own LiteLLM proxy, which routes it to the model you pick: a hosted provider or one you run yourself.'
          ),
          true
        )}
      </div>
    </div>
  );
}

function OpenRouterKey() {
  const [draft, setDraft] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const describe = (info: { label?: string; usage?: number; limit?: number | null }) =>
    info.limit != null
      ? localized(
          'Key “%@” works: $%@ of $%@ used.',
          info.label || '',
          (info.usage || 0).toFixed(2),
          info.limit.toFixed(2)
        )
      : localized('Key “%@” works: $%@ used.', info.label || '', (info.usage || 0).toFixed(2));

  const onSave = async () => {
    setChecking(true);
    const result = await LocalModelStore.openRouterKeyInfo(draft.trim());
    setChecking(false);
    if (result.error) {
      setMessage(localized('OpenRouter didn’t accept this key: %@', result.error));
      return;
    }
    await AIStore.setOpenRouterKey(draft.trim());
    setDraft('');
    setMessage(describe(result.info || {}));
  };

  const label = localized('API key');
  if (AIStore.hasOpenRouterKey()) {
    return (
      <SettingsRow
        label={label}
        hint={
          <>
            {localized('API key saved in your system keychain.')}
            {message && <div>{message}</div>}
          </>
        }
      >
        <button
          className="btn"
          onClick={() => {
            setMessage(null);
            AIStore.setOpenRouterKey(null);
          }}
        >
          {localized('Remove Key')}
        </button>
      </SettingsRow>
    );
  }
  return (
    <SettingsRow
      label={label}
      hint={
        <>
          <button
            className="local-model-link"
            onClick={() => shell.openExternal(OPENROUTER_KEYS_URL)}
          >
            {localized('Create a key on openrouter.ai')}
          </button>
          {message && <div>{message}</div>}
        </>
      }
    >
      <span className="settings-row-controls ai-openrouter-key">
        <input
          type="password"
          placeholder="sk-or-…"
          aria-label={label}
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && draft.trim() && onSave()}
        />
        <button
          className={classnames('btn', { 'btn-disabled': !draft.trim() || checking })}
          disabled={!draft.trim() || checking}
          onClick={onSave}
        >
          {checking ? localized('Checking…') : localized('Save Key')}
        </button>
      </span>
    </SettingsRow>
  );
}

const OTHER_MODEL = 'other';

/**
 * A menu of suggested models, like the other choices in Preferences, with "Other model…" for
 * any OpenRouter model id.
 */
function OpenRouterModel() {
  const current = AIStore.openRouterModel();
  const [custom, setCustom] = React.useState(!SUGGESTED_MODELS.some((m) => m.id === current));

  const onSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (value === OTHER_MODEL) {
      setCustom(true);
      return;
    }
    setCustom(false);
    AIStore.setOpenRouterModel(value);
  };

  const label = localized('Model');
  return (
    <SettingsRow
      label={label}
      hint={
        custom
          ? localized(
              'Any OpenRouter model id that supports structured outputs. Answers are saved per model, so after you switch, the new model reads your mail again.'
            )
          : localized(
              'Answers are saved per model, so after you switch, the new model reads your mail again.'
            )
      }
    >
      <span className="settings-row-controls ai-openrouter-model">
        {custom && (
          <TextField
            value={current}
            placeholder="vendor/model"
            aria-label={label}
            onSave={(value) => AIStore.setOpenRouterModel(value)}
          />
        )}
        <TextSelect aria-label={label} value={custom ? OTHER_MODEL : current} onChange={onSelect}>
          {SUGGESTED_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
            </option>
          ))}
          <option value={OTHER_MODEL}>{localized('Other model…')}</option>
        </TextSelect>
      </span>
    </SettingsRow>
  );
}

function OpenRouterSection() {
  const remoteError = LocalModelStore.remoteError();
  return (
    <SettingsGroup
      heading="OpenRouter"
      description={
        <SettingsNotice type="warning">
          <strong>{localized('Your mail leaves this computer.')}</strong>{' '}
          {localized(
            'OpenRouter and the provider serving the model you choose receive the text of every message AI reads, so Mailspring can’t keep it private. Choose a model whose provider you trust, and consider OpenRouter’s privacy settings, which can exclude providers that keep or train on prompts.'
          )}{' '}
          <button
            className="local-model-link"
            onClick={() => shell.openExternal(OPENROUTER_PRIVACY_URL)}
          >
            {localized('OpenRouter privacy settings')}
          </button>
        </SettingsNotice>
      }
      footnote={remoteError && localized('The last request to OpenRouter failed: %@', remoteError)}
    >
      <OpenRouterKey />
      <OpenRouterModel />
    </SettingsGroup>
  );
}

const LITELLM_DOCS_URL = 'https://docs.litellm.ai/docs/simple_proxy';

function describeLiteLLMKey(info: { label?: string; usage?: number; limit?: number | null }) {
  const name = info.label || localized('This key');
  // A proxy's master key has no spending record to show.
  if (info.usage == null) return localized('%@ works.', name);
  return info.limit != null
    ? localized(
        '%@ works: $%@ of $%@ used.',
        name,
        (info.usage || 0).toFixed(2),
        info.limit.toFixed(2)
      )
    : localized('%@ works: $%@ used.', name, (info.usage || 0).toFixed(2));
}

/** The proxy's address. Answers are saved per address and model, like a model switch. */
function LiteLLMAddress() {
  const label = localized('Proxy address');
  return (
    <SettingsRow
      label={label}
      hint={
        <button className="local-model-link" onClick={() => shell.openExternal(LITELLM_DOCS_URL)}>
          {localized('How to run a LiteLLM proxy')}
        </button>
      }
    >
      <span className="settings-row-controls ai-litellm-url">
        <TextField
          value={AIStore.liteLLMUrl()}
          placeholder="http://localhost:4000"
          aria-label={label}
          onSave={(value) => AIStore.setLiteLLMUrl(value)}
        />
      </span>
    </SettingsRow>
  );
}

/** Optional: a proxy started without a master key takes requests without one. */
function LiteLLMKey({ onSaved }: { onSaved: () => void }) {
  const [draft, setDraft] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const onSave = async () => {
    setChecking(true);
    const result = await LocalModelStore.liteLLMKeyInfo(AIStore.liteLLMUrl(), draft.trim());
    setChecking(false);
    if (result.error) {
      setMessage(localized("The LiteLLM proxy didn't accept this key: %@", result.error));
      return;
    }
    await AIStore.setLiteLLMKey(draft.trim());
    setDraft('');
    setMessage(describeLiteLLMKey(result.info || {}));
    onSaved();
  };

  const label = localized('API key');
  if (AIStore.hasLiteLLMKey()) {
    return (
      <SettingsRow
        label={label}
        hint={
          <>
            {localized('API key saved in your system keychain.')}
            {message && <div>{message}</div>}
          </>
        }
      >
        <button
          className="btn"
          onClick={async () => {
            setMessage(null);
            await AIStore.setLiteLLMKey(null);
            onSaved();
          }}
        >
          {localized('Remove Key')}
        </button>
      </SettingsRow>
    );
  }
  return (
    <SettingsRow
      label={label}
      hint={
        <>
          {localized(
            'Optional. Use a virtual key from your proxy, or leave it empty if the proxy has no master key.'
          )}
          {message && <div>{message}</div>}
        </>
      }
    >
      <span className="settings-row-controls ai-litellm-key">
        <input
          type="password"
          placeholder="sk-..."
          aria-label={label}
          value={draft}
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && draft.trim() && onSave()}
        />
        <button
          className={classnames('btn', { 'btn-disabled': !draft.trim() || checking })}
          disabled={!draft.trim() || checking}
          onClick={onSave}
        >
          {localized('Save Key')}
        </button>
      </span>
    </SettingsRow>
  );
}

/**
 * The models the proxy serves for the saved key, read from its `/v1/models`. When the list
 * can't be read the model is a text field, so a proxy that hides the list still works.
 */
function LiteLLMModel({ refresh }: { refresh: number }) {
  const url = AIStore.liteLLMUrl();
  const current = AIStore.liteLLMModel();
  const [models, setModels] = React.useState<string[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loads, setLoads] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    setModels(null);
    setError(null);
    LocalModelStore.liteLLMModels(url, null).then((result) => {
      if (cancelled) return;
      setModels(result.models || []);
      setError(result.error || null);
      // Pick the proxy's first model until the user chooses one, so AI can start.
      if (!current && result.models && result.models.length) {
        AIStore.setLiteLLMModel(result.models[0]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [url, refresh, loads]);

  const label = localized('Model');
  const listed = models && models.length > 0 && !error;
  const options = listed && current && !models.includes(current) ? [current, ...models] : models;
  return (
    <SettingsRow
      label={label}
      hint={
        error
          ? localized("Couldn't list the proxy's models: %@", error)
          : localized(
              'Answers are saved per model, so after you switch, the new model reads your mail again.'
            )
      }
    >
      <span className="settings-row-controls ai-litellm-model">
        {listed ? (
          <TextSelect
            aria-label={label}
            value={current}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              AIStore.setLiteLLMModel(e.target.value)
            }
          >
            {options.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </TextSelect>
        ) : (
          <TextField
            value={current}
            placeholder={models === null ? '' : 'gpt-4.1-mini'}
            aria-label={label}
            onSave={(value) => AIStore.setLiteLLMModel(value)}
          />
        )}
        <button className="btn" onClick={() => setLoads((n) => n + 1)}>
          {localized('Refresh')}
        </button>
      </span>
    </SettingsRow>
  );
}

function LiteLLMSection() {
  const remoteError = LocalModelStore.remoteError();
  const [keyVersion, setKeyVersion] = React.useState(0);
  return (
    <SettingsGroup
      heading="LiteLLM"
      description={
        <SettingsNotice type="warning">
          <strong>{localized('Your mail leaves Mailspring.')}</strong>{' '}
          {localized(
            'Your LiteLLM proxy and the provider it routes the model to receive the text of every message AI reads. It stays private only if the proxy and the model both run on hardware you trust.'
          )}
        </SettingsNotice>
      }
      footnote={
        remoteError && localized('The last request to the LiteLLM proxy failed: %@', remoteError)
      }
    >
      <LiteLLMAddress />
      <LiteLLMKey onSaved={() => setKeyVersion((v) => v + 1)} />
      <LiteLLMModel refresh={keyVersion} />
    </SettingsGroup>
  );
}

function RemoteSection() {
  return AIStore.backend().id === 'litellm' ? <LiteLLMSection /> : <OpenRouterSection />;
}

function FeatureList() {
  const features = AIStore.features();
  if (features.length === 0) return null;
  return (
    <SettingsGroup heading={localized('AI in Mail')}>
      {features.map((f) => (
        <SettingsRow key={f.id} label={f.displayName} hint={f.description}>
          <Switch
            checked={AIStore.isFeatureEnabled(f.id)}
            onChange={() => AIStore.setFeatureEnabled(f.id, !AIStore.isFeatureEnabled(f.id))}
            label={f.displayName}
          />
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}

/**
 * Preferences > AI: the one choice for AI in Mailspring and in Views (off, this computer,
 * OpenRouter or a LiteLLM proxy), then, once it's on, that backend's settings and the mailbox features. Opening
 * this tab checks which model is available but never starts a download; choosing this computer
 * does.
 */
export default function PreferencesAI() {
  useStoreVersion(AIStore, LocalModelStore);
  const enabled = AIStore.isEnabled();
  const remote = AIStore.backend().remote;

  return (
    <div className="container-ai">
      <SettingsPageHeading>{localized('AI')}</SettingsPageHeading>
      <SettingsGroup>
        <SettingsRow>
          <AIChoice />
        </SettingsRow>
      </SettingsGroup>
      {enabled && (remote ? <RemoteSection /> : <LocalModelSection />)}
      {enabled && <FeatureList />}
    </div>
  );
}
