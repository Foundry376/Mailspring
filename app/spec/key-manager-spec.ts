import { Account } from 'mailspring-exports';
import KeyManager, { secureStorage } from '../src/key-manager';

const CREDENTIALS_KEY = 'credentials';

// A stored blob is a JSON-serialized Buffer, which is what config.get() hands back.
const storedBlob = () => Buffer.from('v10encrypted').toJSON();

describe('KeyManager', function () {
  beforeEach(function () {
    // The manager is a singleton, so its once-per-session guards leak between specs.
    (KeyManager as any)._fatalErrorReported = false;
    (KeyManager as any)._reEncryptAttempted = false;

    this.config = {};
    spyOn(AppEnv.config, 'get').andCallFake((key: string) => this.config[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key: string, val: any) => {
      this.config[key] = val;
    });
    spyOn(secureStorage, 'isAvailable').andCallFake(() => Promise.resolve(true));
    spyOn(secureStorage, 'encrypt').andCallFake((plaintext: string) =>
      Promise.resolve(Buffer.from(plaintext))
    );
    // The sync API only matters for pre-1.24 blobs; specs that exercise it override this.
    spyOn(secureStorage, 'decryptLegacy').andCallFake(() => {
      throw new Error('sync backend unavailable');
    });
  });

  describe('_getKeyHash', function () {
    it('returns an empty set when nothing has been stored', async function () {
      spyOn(secureStorage, 'decrypt');
      expect(await KeyManager._getKeyHash()).toEqual({});
      expect(secureStorage.decrypt).not.toHaveBeenCalled();
    });

    // A failed keytar migration can leave any of these behind.
    ['null', null, undefined].forEach((value) => {
      it(`returns an empty set for a ${JSON.stringify(value)} placeholder`, async function () {
        this.config[CREDENTIALS_KEY] = value;
        spyOn(secureStorage, 'decrypt');
        expect(await KeyManager._getKeyHash()).toEqual({});
        expect(secureStorage.decrypt).not.toHaveBeenCalled();
      });
    });

    it('returns the decrypted keys', async function () {
      this.config[CREDENTIALS_KEY] = storedBlob();
      spyOn(secureStorage, 'decrypt').andCallFake(() =>
        Promise.resolve({ result: '{"a-imap":"secret"}', shouldReEncrypt: false })
      );
      expect(await KeyManager._getKeyHash()).toEqual({ 'a-imap': 'secret' });
    });

    it('is fatal when a stored blob cannot be decrypted', async function () {
      this.config[CREDENTIALS_KEY] = storedBlob();
      spyOn(secureStorage, 'decrypt').andCallFake(() =>
        Promise.reject(new Error('keyring locked'))
      );
      spyOn(KeyManager, '_reportFatalError').andCallFake((err: Error) => {
        throw err;
      });

      let raised: Error = null;
      try {
        await KeyManager._getKeyHash();
      } catch (err) {
        raised = err;
      }
      expect(raised).not.toBe(null);
      expect(KeyManager._reportFatalError).toHaveBeenCalled();
    });

    // The regression this guards: an unreadable blob resolving to {} let the next
    // read-modify-write mutator persist it over every account's password.
    it('does not overwrite stored credentials when decryption fails', async function () {
      const untouched = storedBlob();
      this.config[CREDENTIALS_KEY] = untouched;
      spyOn(secureStorage, 'decrypt').andCallFake(() =>
        Promise.reject(new Error('keyring locked'))
      );
      spyOn(KeyManager, '_reportFatalError').andCallFake((err: Error) => {
        throw err;
      });

      try {
        await KeyManager.replacePassword('a-imap', 'new');
      } catch (err) {
        // replacePassword reports and rethrows.
      }
      expect(secureStorage.encrypt).not.toHaveBeenCalled();
      expect(this.config[CREDENTIALS_KEY]).toBe(untouched);
    });

    // 1.23 encrypted with the synchronous API, which on KWallet uses a different wallet entry
    // than the async provider, so those blobs only open through decryptString.
    it('falls back to the synchronous API for pre-1.24 blobs and re-encrypts them', async function () {
      this.config[CREDENTIALS_KEY] = storedBlob();
      spyOn(secureStorage, 'decrypt').andCallFake(() =>
        Promise.reject(new Error('Error while decrypting the ciphertext'))
      );
      (secureStorage.decryptLegacy as jasmine.Spy).andCallFake(() => '{"a-imap":"secret"}');
      spyOn(KeyManager, '_reportFatalError');

      expect(await KeyManager._getKeyHash()).toEqual({ 'a-imap': 'secret' });
      expect(KeyManager._reportFatalError).not.toHaveBeenCalled();
      expect(secureStorage.encrypt).toHaveBeenCalledWith('{"a-imap":"secret"}');
      expect(this.config[CREDENTIALS_KEY]).toEqual(Buffer.from('{"a-imap":"secret"}'));
    });

    it('starts over when the decrypted value is not a keyset', async function () {
      this.config[CREDENTIALS_KEY] = storedBlob();
      spyOn(secureStorage, 'decrypt').andCallFake(() =>
        Promise.resolve({ result: 'not json', shouldReEncrypt: false })
      );
      spyOn(KeyManager, '_reportFatalError');
      expect(await KeyManager._getKeyHash()).toEqual({});
      expect(KeyManager._reportFatalError).not.toHaveBeenCalled();
    });
  });

  describe('re-encryption', function () {
    beforeEach(function () {
      this.config[CREDENTIALS_KEY] = storedBlob();
      this.shouldReEncrypt = true;
      spyOn(secureStorage, 'decrypt').andCallFake(() =>
        Promise.resolve({ result: '{"a-imap":"secret"}', shouldReEncrypt: this.shouldReEncrypt })
      );
    });

    it('rewrites the blob when the key provider has changed', async function () {
      expect(await KeyManager._getKeyHash()).toEqual({ 'a-imap': 'secret' });
      expect(secureStorage.encrypt).toHaveBeenCalledWith('{"a-imap":"secret"}');
    });

    it('does not rewrite the blob when the provider is unchanged', async function () {
      this.shouldReEncrypt = false;
      await KeyManager._getKeyHash();
      expect(secureStorage.encrypt).not.toHaveBeenCalled();
    });

    it('only rewrites once per session', async function () {
      await KeyManager._getKeyHash();
      await KeyManager._getKeyHash();
      expect((secureStorage.encrypt as jasmine.Spy).calls.length).toBe(1);
    });

    // The keys just read are valid either way, so a failed rewrite must not quit the app.
    it('returns the keys and stays non-fatal when the rewrite fails', async function () {
      (secureStorage.isAvailable as jasmine.Spy).andCallFake(() => Promise.resolve(false));
      spyOn(KeyManager, '_reportFatalError');
      expect(await KeyManager._getKeyHash()).toEqual({ 'a-imap': 'secret' });
      expect(KeyManager._reportFatalError).not.toHaveBeenCalled();
    });
  });

  describe('_writeKeyHash', function () {
    it('throws when encryption is unavailable', async function () {
      (secureStorage.isAvailable as jasmine.Spy).andCallFake(() => Promise.resolve(false));
      let raised: Error = null;
      try {
        await KeyManager._writeKeyHash({ 'a-imap': 'secret' });
      } catch (err) {
        raised = err;
      }
      expect(raised).not.toBe(null);
      expect(secureStorage.encrypt).not.toHaveBeenCalled();
    });

    describe('on Linux', function () {
      beforeEach(function () {
        this.platform = Object.getOwnPropertyDescriptor(process, 'platform');
        Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
      });
      afterEach(function () {
        Object.defineProperty(process, 'platform', this.platform);
      });

      // isAsyncEncryptionAvailable() is true on Linux even when the keyring failed, because
      // Chromium falls back to a hardcoded key whose ciphertexts are tagged "v10".
      it('refuses to persist a blob encrypted with the hardcoded fallback key', async function () {
        (secureStorage.encrypt as jasmine.Spy).andCallFake(() =>
          Promise.resolve(Buffer.from('v10peanuts'))
        );
        let raised: Error = null;
        try {
          await KeyManager._writeKeyHash({ 'a-imap': 'secret' });
        } catch (err) {
          raised = err;
        }
        expect(raised).not.toBe(null);
        expect(this.config[CREDENTIALS_KEY]).toBeUndefined();
      });

      it('persists a blob encrypted with the desktop keyring', async function () {
        (secureStorage.encrypt as jasmine.Spy).andCallFake(() =>
          Promise.resolve(Buffer.from('v11keyring'))
        );
        await KeyManager._writeKeyHash({ 'a-imap': 'secret' });
        expect(this.config[CREDENTIALS_KEY]).toEqual(Buffer.from('v11keyring'));
      });
    });
  });

  describe('account secrets', function () {
    const account = () =>
      new Account({
        emailAddress: 'a@example.test',
        settings: { imap_password: 'mail', smtp_password: 'mail', caldav_password: 'calendar' },
      } as any);

    beforeEach(function () {
      this.keys = {};
      spyOn(KeyManager, '_getKeyHash').andCallFake(() => Promise.resolve({ ...this.keys }));
      spyOn(KeyManager, '_writeKeyHash').andCallFake((keys) => {
        this.keys = keys;
        return Promise.resolve();
      });
    });

    it('keeps the calendar password in the keychain, not in the account', async function () {
      const stripped = await KeyManager.extractAndStoreAccountSecrets(account());
      expect(stripped.settings.caldav_password).toBeUndefined();
      expect(this.keys['a@example.test-caldav']).toEqual('calendar');

      const restored = await KeyManager.insertAccountSecrets(stripped);
      expect(restored.settings.caldav_password).toEqual('calendar');
      expect(restored.settings.imap_password).toEqual('mail');
    });

    it('deletes the calendar password with the account', async function () {
      await KeyManager.extractAndStoreAccountSecrets(account());
      await KeyManager.deleteAccountSecrets(account());
      expect(this.keys).toEqual({});
    });
  });

  describe('deletePasswordsWithPrefix', function () {
    it('refuses an empty prefix without touching the stored keys', async function () {
      spyOn(KeyManager, '_getKeyHash');
      for (const prefix of ['', undefined]) {
        let error = null;
        try {
          await KeyManager.deletePasswordsWithPrefix(prefix);
        } catch (err) {
          error = err;
        }
        expect(error).not.toBe(null);
      }
      expect(KeyManager._getKeyHash).not.toHaveBeenCalled();
    });

    it('deletes only the keys that start with the prefix', async function () {
      spyOn(KeyManager, '_getKeyHash').andReturn(
        Promise.resolve({ 'view-credential:v1:a': '1', 'view-credential:v2:a': '2' } as any)
      );
      const write = spyOn(KeyManager, '_writeKeyHash').andReturn(Promise.resolve());
      await KeyManager.deletePasswordsWithPrefix('view-credential:v1:');
      expect(write.calls[0].args[0]).toEqual({ 'view-credential:v2:a': '2' });
    });
  });

  describe('_reportFatalError', function () {
    it('shows one dialog no matter how many failures arrive', function () {
      const remote = require('@electron/remote');
      spyOn(remote.dialog, 'showMessageBoxSync').andReturn(1);
      spyOn(remote.app, 'quit');

      for (let i = 0; i < 3; i++) {
        try {
          KeyManager._reportFatalError(new Error('nope'));
        } catch (err) {
          // always rethrows so callers abort
        }
      }
      expect((remote.dialog.showMessageBoxSync as jasmine.Spy).calls.length).toBe(1);
      expect((remote.app.quit as jasmine.Spy).calls.length).toBe(1);
    });
  });
});
