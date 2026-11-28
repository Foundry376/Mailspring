import React from 'react';
import ReactDOM from 'react-dom';
import { Account, AccountStore } from 'mailspring-exports';
import PageTopBar from '../lib/page-top-bar';
import * as OnboardingActions from '../lib/onboarding-actions';

describe('PageTopBar', () => {
  let container: HTMLDivElement;
  let accounts: Account[];

  const render = (props: { pageDepth: number; allowMoveBack?: boolean; firstRun?: boolean }) =>
    ReactDOM.render(<PageTopBar {...props} />, container);
  const control = (name: string) =>
    container.querySelector(`.toolbar-window-controls .${name}`) as HTMLButtonElement;
  const back = () => container.querySelector('.back') as HTMLElement;

  beforeEach(() => {
    container = document.createElement('div');
    accounts = [];
    spyOn(AccountStore, 'accounts').andCallFake(() => accounts);
    spyOn(AppEnv, 'close');
    spyOn(AppEnv, 'quit');
    spyOn(AppEnv, 'minimize');
    spyOn(OnboardingActions, 'moveToPreviousPage');
  });

  afterEach(() => ReactDOM.unmountComponentAtNode(container));

  it("draws the main window's three controls, with zoom off in a window of one size", () => {
    render({ pageDepth: 1 });
    expect(control('close').disabled).toBe(false);
    expect(control('minimize').disabled).toBe(false);
    expect(control('maximize').disabled).toBe(true);
    expect(back()).toBe(null);
  });

  it('quits from the close control while there is no account', () => {
    render({ pageDepth: 1 });
    control('close').click();
    expect(AppEnv.quit).toHaveBeenCalled();
    expect(AppEnv.close).not.toHaveBeenCalled();
  });

  it('closes only the window once there is an account', () => {
    accounts = [new Account({ id: 'a' })];
    render({ pageDepth: 1 });
    control('close').click();
    expect(AppEnv.close).toHaveBeenCalled();
    expect(AppEnv.quit).not.toHaveBeenCalled();
  });

  it('minimizes the window', () => {
    render({ pageDepth: 1 });
    control('minimize').click();
    expect(AppEnv.minimize).toHaveBeenCalled();
  });

  it('keeps the controls on later pages, beside a Back that returns to the page before', () => {
    accounts = [new Account({ id: 'a' })];
    render({ pageDepth: 3, allowMoveBack: true });
    back().click();
    expect(OnboardingActions.moveToPreviousPage).toHaveBeenCalled();
    control('close').click();
    expect(AppEnv.close).toHaveBeenCalled();
  });

  it('closes from a later page with no way back when the main window is open', () => {
    accounts = [new Account({ id: 'a' })];
    render({ pageDepth: 3, allowMoveBack: false });
    expect(back()).toBe(null);
    control('close').click();
    expect(AppEnv.close).toHaveBeenCalled();
  });

  describe('on a first run, where the main window opens only when setup is finished', () => {
    it('quits from any page while there is no account', () => {
      render({ pageDepth: 4, allowMoveBack: false, firstRun: true });
      expect(control('close').disabled).toBe(false);
      control('close').click();
      expect(AppEnv.quit).toHaveBeenCalled();
    });

    it('switches close off on every page once the first account exists', () => {
      accounts = [new Account({ id: 'a' })];
      // The success page, the preferences page (no way back) and the Pro page after it.
      for (const props of [
        { pageDepth: 6, allowMoveBack: true },
        { pageDepth: 7, allowMoveBack: false },
        { pageDepth: 8, allowMoveBack: true },
      ]) {
        render({ ...props, firstRun: true });
        expect(control('close').disabled).toBe(true);
        control('close').click();
      }
      expect(AppEnv.close).not.toHaveBeenCalled();
      expect(AppEnv.quit).not.toHaveBeenCalled();
    });

    it('still goes back from the Pro page to the preferences page', () => {
      accounts = [new Account({ id: 'a' })];
      render({ pageDepth: 8, allowMoveBack: true, firstRun: true });
      back().click();
      expect(OnboardingActions.moveToPreviousPage).toHaveBeenCalled();
    });
  });
});
