import React from 'react';
import { ComponentRegistry } from 'mailspring-exports';
import { SidebarPanels } from '../lib/sidebar-panels';

const panel = (id: string, title: string, preferred = false) =>
  Object.assign(() => null, { sidebarPanel: { id, title, preferred } });

describe('SidebarPanels', function () {
  let saved: Record<string, any>;
  let panels: SidebarPanels;

  // What the switcher is given, and the claim handed to the Calendar panel.
  const rendered = () => {
    const tree = panels.render();
    const { activeId, onSelect } = tree.props.children[0].props;
    const calendar = tree.props.children[2][0];
    return {
      active: activeId,
      claimActive: calendar.props.children.props.children.props.claimActive,
      select: onSelect,
    };
  };

  beforeEach(function () {
    saved = { 'core.messageListSidebar.panel': 'contact' };
    spyOn(ComponentRegistry, 'findComponentsMatching').andReturn([
      panel('calendar', 'Calendar'),
      panel('view:crm', 'CRM', true),
    ]);
    spyOn(AppEnv.config, 'get').andCallFake((key: string) => saved[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key: string, value: any) => {
      saved[key] = value;
      panels.setState({ rememberedId: saved['core.messageListSidebar.panel'] });
    });
    panels = new SidebarPanels({});
    panels.setState = (update: any) =>
      Object.assign(panels.state, typeof update === 'function' ? update(panels.state) : update);
  });

  it('shows the preferred panel until another is picked, and when the picked one is gone', function () {
    panels.setState({ rememberedId: null });
    expect(rendered().active).toBe('view:crm');
    rendered().select('contact');
    expect(rendered().active).toBe('contact');
    panels.setState({ rememberedId: 'view:removed' });
    expect(rendered().active).toBe('view:crm');
  });

  it('shows Participants when nothing is remembered and no panel is preferred', function () {
    panels.setState({ rememberedId: null, panels: [panel('calendar', 'Calendar')] });
    expect(rendered().active).toBe('contact');
  });

  it('shows a claiming panel without changing the remembered one, and returns to it after', function () {
    rendered().claimActive(true);
    expect(rendered().active).toBe('calendar');
    expect(AppEnv.config.set).not.toHaveBeenCalled();

    rendered().claimActive(false);
    expect(rendered().active).toBe('contact');
  });

  it('shows a panel picked during a claim only until the claim ends', function () {
    rendered().claimActive(true);
    rendered().select('contact');
    rendered().select('calendar');
    expect(rendered().active).toBe('calendar');
    rendered().select('view:crm');
    expect(rendered().active).toBe('view:crm');

    rendered().claimActive(false);
    expect(rendered().active).toBe('contact');
    expect(saved['core.messageListSidebar.panel']).toBe('contact');

    rendered().select('view:crm');
    expect(saved['core.messageListSidebar.panel']).toBe('view:crm');
  });

  it('shows the claiming panel again for a new claim after another panel was picked', function () {
    rendered().claimActive(true);
    rendered().select('contact');
    rendered().claimActive(true);
    expect(rendered().active).toBe('calendar');
  });
});
