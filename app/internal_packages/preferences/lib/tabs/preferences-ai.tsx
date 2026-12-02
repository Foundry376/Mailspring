import React from 'react';
import { shell } from 'electron';
import classnames from 'classnames';
import { AIStore, LocalModelStore, localized } from 'mailspring-exports';
import type { AIBackendId } from 'mailspring-exports';
import {
  AIEnabledSwitch,
  LocalModelSettings,
  SettingsGroup,
  SettingsRow,
  Switch,
  TextField,
  TextSelect,
} from 'mailspring-component-kit';

function useStoreVersion(...stores: { listen: (cb: () => void) => () => void }[]) {
  const [, setVersion] = React.useState(0);
  React.useEffect(() => {
    const unlisteners = stores.map((s) => s.listen(() => setVersion((v) => v + 1)));
    return () => unlisteners.forEach((u) => u());
  }, []);
}

function LocalModelSection() {
  const status = LocalModelStore.status();
  return (
    <SettingsGroup>
      {status ? (
        <SettingsRow>
          <div className="ai-local-model">
            <div className="ai-model-name">{status.state.label}</div>
            <LocalModelSettings
              status={status}
              showModelChoice
              intro={
                <p className="local-model-intro">
                  {localized(
                    "Mailspring runs AI on this computer: Apple Intelligence on Macs that have it, or a small model it downloads. Your mail isn't sent anywhere."
                  )}
                </p>
              }
            />
          </div>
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

/**
 * Where AI runs. Choosable while AI is off, so turning it on uses this choice: picking only
 * saves it, and nothing downloads until AI is on with this computer chosen.
 */
function BackendChoice() {
  const selected = AIStore.backend().id;
  const option = (id: AIBackendId, title: string, detail: string, remote: boolean) => (
    <button
      className={classnames('ai-backend', { selected: selected === id })}
      role="radio"
      aria-checked={selected === id}
      onClick={() => AIStore.setBackend(id)}
    >
      <div className="ai-backend-title">
        <span className="ai-backend-radio" />
        {title}
        {remote && <span className="ai-backend-remote">{localized('Remote')}</span>}
      </div>
      <div className="ai-backend-detail">{detail}</div>
    </button>
  );
  return (
    <div className="ai-backends" role="radiogroup">
      {option(
        'local',
        localized('On this computer'),
        localized(
          'Private: your mail never leaves this computer. Summarizes mail and pulls out details.'
        ),
        false
      )}
      {option(
        'openrouter',
        'OpenRouter',
        localized(
          'Sends the text of your mail to OpenRouter, using your own key. Larger models can also write and rewrite.'
        ),
        true
      )}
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
        <button className="btn" disabled={!draft.trim() || checking} onClick={onSave}>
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
    e.target.blur();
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
      footnote={remoteError && localized('The last request to OpenRouter failed: %@', remoteError)}
    >
      <SettingsRow>
        <div className="ai-remote-warning">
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
        </div>
      </SettingsRow>
      <OpenRouterKey />
      <OpenRouterModel />
    </SettingsGroup>
  );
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
 * Preferences > AI: the one switch for AI in Mailspring and in Views, where it runs (this
 * computer or OpenRouter), and, once it's on, the mailbox features. OpenRouter's key and model
 * show while AI is off, so the key can be saved before turning it on; this computer's model
 * shows once AI is on. Opening this tab checks which model is available but never starts a
 * download; turning AI on does.
 */
export default function PreferencesAI() {
  useStoreVersion(AIStore, LocalModelStore);
  const enabled = AIStore.isEnabled();
  const remote = AIStore.backend().remote;

  return (
    <div className="container-ai">
      <SettingsGroup>
        <SettingsRow
          label={localized('Use AI features')}
          hint={localized(
            'Mailspring can use AI to summarize mail and pull out details, in your mailbox and in Views.'
          )}
        >
          <AIEnabledSwitch />
        </SettingsRow>
        <SettingsRow>
          <BackendChoice />
        </SettingsRow>
      </SettingsGroup>
      {remote ? <OpenRouterSection /> : enabled && <LocalModelSection />}
      {enabled && <FeatureList />}
    </div>
  );
}
