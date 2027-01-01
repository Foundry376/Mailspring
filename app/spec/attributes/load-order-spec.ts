import { dirname, join, sep } from 'path';

const SRC = dirname(dirname(require.resolve('../../src/flux/attributes')));

// Requires a module of app/src as if it were the first of the app's modules to load.
function requireFirst(name: string) {
  const isAppSource = (path: string) =>
    path.startsWith(SRC + sep) && !path.startsWith(join(SRC, 'global') + sep);
  const cached = Object.entries(require.cache).filter(([path]) => isAppSource(path));
  const clear = () =>
    Object.keys(require.cache)
      .filter(isAppSource)
      .forEach((path) => delete require.cache[path]);

  clear();
  try {
    return require(join(SRC, name));
  } finally {
    clear();
    cached.forEach(([path, mod]) => (require.cache[path] = mod));
  }
}

// A theme's code runs before the app has loaded its models, so what it reads decides which
// of these modules loads first.
describe('Load order of attributes and models', function () {
  it('can start with the attributes', function () {
    const { String: StringAttribute } = requireFirst('flux/attributes');
    expect(StringAttribute({ modelKey: 'name' }).modelKey).toBe('name');
  });

  it('can start with Model', function () {
    const { Model } = requireFirst('flux/models/model');
    expect(new Model({ id: 'a' }).id).toBe('a');
  });

  it('can start with Category', function () {
    const { Category } = requireFirst('flux/models/category');
    expect(new Category({ path: 'INBOX/Work' }).displayName).toBe('Work');
  });
});
