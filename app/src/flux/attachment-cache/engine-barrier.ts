type Release = () => void;
let acquire: (() => Promise<Release>) | null = null;

export function installEngineBarrier(provider: () => Promise<Release>) {
  acquire = provider;
}

export function acquireEngineBarrier(): Promise<Release> {
  if (!acquire) {
    return Promise.reject(new Error('Attachment cleanup is unavailable until sync is ready.'));
  }
  return acquire();
}
