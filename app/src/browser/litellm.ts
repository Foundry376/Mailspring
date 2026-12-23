import { completeAnswer, splitChatPrompt } from './local-model-provider';
import { parseJSONAnswer } from './openrouter';

/**
 * A LiteLLM proxy (https://docs.litellm.ai/docs/simple_proxy), the remote engine behind the AI
 * service (local-ai-service.ts) when the user picks it in Preferences > AI. The proxy speaks
 * OpenAI's Chat Completions API and routes each model name in its config to a provider, which
 * can be a hosted API or a model the user runs themselves.
 *
 * Runs in the main process with Electron's `net.fetch`, which follows the system proxy. The key
 * is read here, never sent from a renderer, and never reaches a View.
 */

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_RETRIES = 2;
// A hung request would hold one of the service's few remote slots, and enough of them stall
// every View's AI; an abort counts as a network error and is retried.
const REQUEST_TIMEOUT_MS = 120 * 1000;
// Reasoning models spend output tokens thinking before they answer, so the small budgets the
// local models need would cut their answers off.
const MIN_REMOTE_OUTPUT_TOKENS = 2048;

export class LiteLLMError extends Error {
  constructor(
    message: string,
    readonly status: number | null
  ) {
    super(message);
  }
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

function defaultFetch(): Fetch {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { net } = require('electron');
  return (url, init) => net.fetch(url, init);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * The proxy's OpenAI-compatible root (`.../v1`) from the address the user typed, which may or may
 * not already end in `/v1`. Null when it isn't an http(s) URL.
 */
export function liteLLMBaseUrl(address: string | null | undefined): string | null {
  const trimmed = (address || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) return null;
  return `${trimmed.replace(/\/v1$/i, '')}/v1`;
}

async function request(
  fetch: Fetch,
  baseUrl: string,
  apiKey: string | null,
  path: string,
  init: RequestInit,
  wait = sleep
): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: {
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          'Content-Type': 'application/json',
        },
      });
    } catch (err) {
      if (attempt >= MAX_RETRIES) {
        throw new LiteLLMError(
          `Mailspring could not reach the LiteLLM proxy at ${baseUrl}. Check the address and that the proxy is running.`,
          null
        );
      }
      await wait(1000 * 2 ** attempt);
      continue;
    }
    if (response.ok) return response.json();
    if (RETRYABLE.has(response.status) && attempt < MAX_RETRIES) {
      const retryAfter = Number(response.headers.get('retry-after'));
      await wait(retryAfter > 0 ? Math.min(retryAfter, 20) * 1000 : 1000 * 2 ** attempt);
      continue;
    }
    let message = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      message = (body && body.error && body.error.message) || message;
    } catch (err) {
      // Not JSON; keep the status line.
    }
    if (response.status === 401 || response.status === 403) {
      message = `The LiteLLM proxy rejected the key: ${message}`;
    }
    throw new LiteLLMError(message, response.status);
  }
}

/**
 * The answer in a completion, or an error when there isn't a usable one, so the service reports
 * it and doesn't cache an empty answer as "no value".
 */
function answerFrom(result: any, jsonSchema: object | null) {
  const choice = result.choices && result.choices[0];
  const content: string = ((choice && choice.message && choice.message.content) || '').trim();
  if (!content && choice && choice.finish_reason === 'length') {
    throw new LiteLLMError('The model used up its output tokens before answering.', null);
  }
  if (!jsonSchema) {
    if (!content) throw new LiteLLMError('The model returned an empty answer.', null);
    return { text: content };
  }
  const value = parseJSONAnswer(content);
  if (!value) throw new LiteLLMError("The model's answer wasn't valid JSON.", null);
  return completeAnswer(value, jsonSchema);
}

export interface LiteLLMKeyInfo {
  /** The key's alias in the proxy, when it has one. */
  label?: string;
  /** Dollars spent with this key, as the proxy counts them. */
  usage?: number;
  /** The key's budget in dollars, or null when it has none. */
  limit?: number | null;
}

export class LiteLLMEngine {
  private fetch: Fetch;
  private wait: (ms: number) => Promise<void>;

  constructor({ fetch, wait }: { fetch?: Fetch; wait?: (ms: number) => Promise<void> } = {}) {
    this.fetch = fetch || defaultFetch();
    this.wait = wait || sleep;
  }

  private base(address: string) {
    const baseUrl = liteLLMBaseUrl(address);
    if (!baseUrl) {
      throw new LiteLLMError(`"${address}" isn't a valid LiteLLM proxy address.`, null);
    }
    return baseUrl;
  }

  async run(req: {
    url: string;
    apiKey: string | null;
    model: string;
    prompt: string;
    jsonSchema: object | null;
    maxTokens: number;
  }): Promise<{ value: any; ms: number }> {
    const started = Date.now();
    const { instructions, prompt } = splitChatPrompt(req.prompt);
    const body: { [key: string]: any } = {
      model: req.model,
      messages: [
        ...(instructions ? [{ role: 'system', content: instructions }] : []),
        { role: 'user', content: prompt },
      ],
      max_tokens: Math.max(req.maxTokens, MIN_REMOTE_OUTPUT_TOKENS),
      stream: false,
      // The proxy routes the model to any provider; it drops what that provider can't take
      // (structured outputs included) instead of failing. The prompts also ask for JSON in words.
      drop_params: true,
      ...(req.jsonSchema
        ? {
            response_format: {
              type: 'json_schema',
              json_schema: { name: 'answer', schema: req.jsonSchema },
            },
          }
        : {}),
    };
    const result = await request(
      this.fetch,
      this.base(req.url),
      req.apiKey,
      '/chat/completions',
      { method: 'POST', body: JSON.stringify(body) },
      this.wait
    );
    if (result.error) throw new LiteLLMError(result.error.message, result.error.code || null);
    return { value: answerFrom(result, req.jsonSchema), ms: Date.now() - started };
  }

  /** The model names the proxy serves for this key, for the model menu in Preferences. */
  async models(url: string, apiKey: string | null): Promise<string[]> {
    const result = await request(
      this.fetch,
      this.base(url),
      apiKey,
      '/models',
      { method: 'GET' },
      this.wait
    );
    const ids: string[] = ((result && result.data) || [])
      .map((m: any) => (m && typeof m.id === 'string' ? m.id.trim() : ''))
      .filter(Boolean);
    return [...new Set(ids)].sort();
  }

  /**
   * The key's alias, spending and budget, to show that the proxy accepts it. The proxy's master
   * key isn't a stored virtual key, so `/key/info` answers 404 for it; the model list, which
   * needs a valid key too, confirms it instead, without spending figures.
   */
  async keyInfo(url: string, apiKey: string | null): Promise<LiteLLMKeyInfo> {
    // `/key/info` lives at the proxy's root, beside `/v1`.
    const root = this.base(url).replace(/\/v1$/, '');
    let result: any;
    try {
      result = await request(this.fetch, root, apiKey, '/key/info', { method: 'GET' }, this.wait);
    } catch (err) {
      if (!(err instanceof LiteLLMError) || err.status !== 404) throw err;
      await this.models(url, apiKey);
      return {};
    }
    const info = (result && result.info) || {};
    return {
      label: info.key_alias || info.key_name || undefined,
      usage: typeof info.spend === 'number' ? info.spend : undefined,
      limit: typeof info.max_budget === 'number' ? info.max_budget : null,
    };
  }
}
