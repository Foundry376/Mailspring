import { LiteLLMEngine, liteLLMBaseUrl } from '../src/browser/litellm';
import { chatPrompt } from '../src/flux/stores/local-model-prompt';

function response(status: number, body: any, headers: { [k: string]: string } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `HTTP ${status}`,
    headers: { get: (name: string) => headers[name.toLowerCase()] || null },
    json: () => Promise.resolve(body),
  } as any;
}

function engine(responses: any[]) {
  const calls: { url: string; init: any }[] = [];
  const fetch = (url: string, init: any) => {
    calls.push({ url, init: { ...init, body: init.body && JSON.parse(init.body) } });
    const next = responses.shift();
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  };
  return { calls, engine: new LiteLLMEngine({ fetch, wait: () => Promise.resolve() }) };
}

const schema = { type: 'object', properties: { merchant: { type: 'string' } } };
const base = { url: 'http://localhost:4000', apiKey: 'sk-litellm', model: 'gpt-4.1-mini' };

describe('liteLLMBaseUrl', function () {
  it('reaches /v1 whether or not the address already ends in it', function () {
    expect(liteLLMBaseUrl('http://localhost:4000')).toBe('http://localhost:4000/v1');
    expect(liteLLMBaseUrl('http://localhost:4000/')).toBe('http://localhost:4000/v1');
    expect(liteLLMBaseUrl('http://localhost:4000/v1/')).toBe('http://localhost:4000/v1');
    expect(liteLLMBaseUrl('https://gw.example.com/litellm')).toBe(
      'https://gw.example.com/litellm/v1'
    );
  });

  it('rejects anything that is not an http(s) address', function () {
    expect(liteLLMBaseUrl('')).toBe(null);
    expect(liteLLMBaseUrl('localhost:4000')).toBe(null);
    expect(liteLLMBaseUrl(null)).toBe(null);
  });
});

describe('LiteLLMEngine', function () {
  it('confirms a master key through the model list when /key/info does not know it', async function () {
    const { calls, engine: e } = engine([
      response(404, { error: { message: 'Key not found in database' } }),
      response(200, { data: [{ id: 'gpt-4.1-mini' }] }),
    ]);
    expect(await e.keyInfo('http://localhost:4000', 'sk-master')).toEqual({});
    expect(calls.map((c) => c.url)).toEqual([
      'http://localhost:4000/key/info',
      'http://localhost:4000/v1/models',
    ]);
  });

  it('still refuses a master-key check when the model list rejects the key', async function () {
    const { engine: e } = engine([
      response(404, { error: { message: 'Key not found in database' } }),
      response(401, { error: { message: 'Invalid proxy server token passed.' } }),
    ]);
    let error: any = null;
    try {
      await e.keyInfo('http://localhost:4000', 'sk-wrong');
    } catch (err) {
      error = err;
    }
    expect(error.status).toBe(401);
  });

  it('sends system and user messages to the proxy with drop_params and the schema', async function () {
    const { calls, engine: e } = engine([
      response(200, { choices: [{ message: { content: '{"merchant":"Lyft"}' } }] }),
    ]);
    const result = await e.run({
      ...base,
      prompt: chatPrompt('Find the merchant.', 'Your Lyft receipt'),
      jsonSchema: schema,
      maxTokens: 200,
    });
    expect(result.value).toEqual({ merchant: 'Lyft' });
    const { url, init } = calls[0];
    expect(url).toBe('http://localhost:4000/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer sk-litellm');
    expect(init.headers['HTTP-Referer']).toBeUndefined();
    expect(init.body.model).toBe('gpt-4.1-mini');
    expect(init.body.drop_params).toBe(true);
    expect(init.body.messages).toEqual([
      { role: 'system', content: 'Find the merchant.' },
      { role: 'user', content: 'Your Lyft receipt' },
    ]);
    expect(init.body.response_format.json_schema.schema).toEqual(schema);
    expect(init.body.provider).toBeUndefined();
    expect(init.body.max_tokens).toBeGreaterThan(200);
  });

  it('sends no Authorization header when the proxy needs no key', async function () {
    const { calls, engine: e } = engine([
      response(200, { choices: [{ message: { content: 'A summary.' } }] }),
    ]);
    const result = await e.run({
      ...base,
      apiKey: null,
      prompt: chatPrompt('s', 'u'),
      jsonSchema: null,
      maxTokens: 10,
    });
    expect(result.value).toEqual({ text: 'A summary.' });
    expect(calls[0].init.headers.Authorization).toBeUndefined();
    expect(calls[0].init.body.response_format).toBeUndefined();
  });

  it('accepts a fenced JSON answer and fills fields the model left out', async function () {
    const { engine: e } = engine([
      response(200, { choices: [{ message: { content: '```json\n{}\n```' } }] }),
    ]);
    const result = await e.run({
      ...base,
      prompt: chatPrompt('s', 'u'),
      jsonSchema: schema,
      maxTokens: 10,
    });
    expect(result.value).toEqual({ merchant: null });
  });

  it('retries a rate limit, then succeeds', async function () {
    const { calls, engine: e } = engine([
      response(429, { error: { message: 'slow down' } }, { 'retry-after': '1' }),
      response(200, { choices: [{ message: { content: 'ok' } }] }),
    ]);
    const result = await e.run({
      ...base,
      prompt: chatPrompt('s', 'u'),
      jsonSchema: null,
      maxTokens: 10,
    });
    expect(result.value).toEqual({ text: 'ok' });
    expect(calls.length).toBe(2);
  });

  it("says when the proxy rejects the key, with the proxy's reason", async function () {
    const { engine: e } = engine([
      response(401, {
        error: { message: 'Authentication Error, Invalid proxy server token passed.' },
      }),
    ]);
    let error: any = null;
    try {
      await e.run({ ...base, prompt: chatPrompt('s', 'u'), jsonSchema: null, maxTokens: 10 });
    } catch (err) {
      error = err;
    }
    expect(error.status).toBe(401);
    expect(error.message).toBe(
      'The LiteLLM proxy rejected the key: Authentication Error, Invalid proxy server token passed.'
    );
  });

  it('names the address when the proxy cannot be reached', async function () {
    const { engine: e } = engine([
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
    ]);
    let error: any = null;
    try {
      await e.run({ ...base, prompt: chatPrompt('s', 'u'), jsonSchema: null, maxTokens: 10 });
    } catch (err) {
      error = err;
    }
    expect(error.message).toContain('http://localhost:4000/v1');
    expect(error.status).toBe(null);
  });

  it('refuses an address that is not a URL before sending anything', async function () {
    const { calls, engine: e } = engine([]);
    let error: any = null;
    try {
      await e.run({
        ...base,
        url: 'localhost',
        prompt: chatPrompt('s', 'u'),
        jsonSchema: null,
        maxTokens: 10,
      });
    } catch (err) {
      error = err;
    }
    expect(error.message).toContain("isn't a valid LiteLLM proxy address");
    expect(calls.length).toBe(0);
  });

  it('reports a model that ran out of output tokens instead of caching an empty answer', async function () {
    const { engine: e } = engine([
      response(200, { choices: [{ finish_reason: 'length', message: { content: '' } }] }),
    ]);
    let error: any = null;
    try {
      await e.run({ ...base, prompt: chatPrompt('s', 'u'), jsonSchema: null, maxTokens: 10 });
    } catch (err) {
      error = err;
    }
    expect(error.message).toBe('The model used up its output tokens before answering.');
  });

  it("lists the proxy's models, sorted and without duplicates", async function () {
    const { calls, engine: e } = engine([
      response(200, {
        data: [{ id: 'gpt-4.1-mini' }, { id: 'gemini-2.5-flash' }, { id: 'gpt-4.1-mini' }, {}],
      }),
    ]);
    expect(await e.models('http://localhost:4000/v1', 'sk-litellm')).toEqual([
      'gemini-2.5-flash',
      'gpt-4.1-mini',
    ]);
    expect(calls[0].url).toBe('http://localhost:4000/v1/models');
    expect(calls[0].init.headers.Authorization).toBe('Bearer sk-litellm');
  });

  it("reads the key's alias, spend and budget from /key/info at the proxy's root", async function () {
    const { calls, engine: e } = engine([
      response(200, { key: 'sk-litellm', info: { key_alias: 'mail', spend: 1.5, max_budget: 10 } }),
      response(200, { info: { spend: 0.25, max_budget: null } }),
    ]);
    expect(await e.keyInfo('http://localhost:4000', 'sk-litellm')).toEqual({
      label: 'mail',
      usage: 1.5,
      limit: 10,
    });
    expect(calls[0].url).toBe('http://localhost:4000/key/info');
    expect(await e.keyInfo('http://localhost:4000/v1', 'sk-other')).toEqual({
      label: undefined,
      usage: 0.25,
      limit: null,
    });
  });
});
