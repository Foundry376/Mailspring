import Rx from 'rx-lite';

describe('Rx.Observable.fromConfig', function () {
  const KEY = 'mailspring.observablesSpec';
  const OTHER_KEY = 'mailspring.observablesSpecOther';

  it('sends the current value, then each change', () => {
    AppEnv.config.set(KEY, 'a');
    const values = [];
    const subscription = Rx.Observable.fromConfig(KEY).subscribe((v) => values.push(v));
    AppEnv.config.set(KEY, 'b');
    subscription.dispose();
    expect(values).toEqual(['a', 'b']);
  });

  it('removes its config listener when the subscription is disposed', () => {
    const subscription = Rx.Observable.fromConfig(KEY).subscribe(() => {});
    // A config listener reads its own key again whenever any setting changes.
    const get = spyOn(AppEnv.config, 'get').andCallThrough();
    AppEnv.config.set(OTHER_KEY, 1);
    expect(get).toHaveBeenCalledWith(KEY);

    subscription.dispose();
    get.reset();
    AppEnv.config.set(OTHER_KEY, 2);
    expect(get).not.toHaveBeenCalledWith(KEY);
  });
});
