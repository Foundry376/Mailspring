import { IdentityStore } from '../src/flux/stores/identity-store';
import { makeRequest } from '../src/flux/mailspring-api-request';
import { requestJSON } from '../internal_packages/views/lib/agent/client';

describe('Identity server requests', function () {
  let sent: Headers[];

  beforeEach(function () {
    sent = [];
    spyOn(IdentityStore, 'identity').andReturn({ token: 'token' } as any);
    spyOn(AppEnv, 'getVersion').andReturn('2.0.1-1a2b3c4d');
    spyOn(window, 'fetch').andCallFake(async (url, init: RequestInit) => {
      sent.push(new Headers(init.headers));
      return new Response('{}', { status: 200 });
    });
  });

  it('tell the server which version and platform the app is', async function () {
    await makeRequest({ server: 'identity', method: 'GET', path: '/api/me' });
    await requestJSON('https://id.example', 'GET', '/api/views/agent/usage');
    for (const headers of sent) {
      expect(headers.get('X-Mailspring-Version')).toBe('2.0.1-1a2b3c4d');
      expect(headers.get('X-Mailspring-Platform')).toBe(`${process.platform}-${process.arch}`);
      expect(headers.get('Authorization')).toBe(`Basic ${btoa('token:')}`);
    }
    expect(sent.length).toBe(2);
  });
});
