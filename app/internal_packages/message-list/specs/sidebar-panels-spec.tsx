import React from 'react';
import { ComponentRegistry } from 'mailspring-exports';
import { SidebarPanels } from '../lib/sidebar-panels';

const panel = (id: string, title: string) =>
  Object.assign(() => null, { sidebarPanel: { id, title } });

describe('SidebarPanels', function () {
  let saved: Record<string, any>;
  let panels: SidebarPanels;

  // What the switcher is given, and the claim handed to the Calendar panel.
  const rendered = () => {
    const tree = panels.render();
    const { activeId, choices, onSelect } = tree.props.children[0].props;
    const calendar = tree.props.children[2][0];
    return {
      active: activeId,
      newPanels: choices.filter((c) => c.isNew).map((c) => c.id),
      claimActive: calendar.props.children.props.children.props.claimActive,
      select: onSelect,
    };
  };

  const open = () => {
    panels = new SidebarPanels({});
    panels.setState = (update: any) =>
      Object.assign(panels.state, typeof update === 'function' ? update(panels.state) : update);
  };

  beforeEach(function () {
    saved = { 'core.messageListSidebar.panel': 'contact' };
    spyOn(ComponentRegistry, 'findComponentsMatching').andReturn([
      panel('calendar', 'Calendar'),
      panel('view:crm', 'CRM'),
      panel('view:notes', 'Notes'),
    ]);
    spyOn(AppEnv.config, 'get').andCallFake((key: string) => saved[key]);
    spyOn(AppEnv.config, 'set').andCallFake((key: string, value: any) => {
      saved[key] = value;
      panels.setState(panels._savedState());
    });
    open();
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

  it('marks an added panel as new until it is picked, and remembers that it was', function () {
    expect(rendered().newPanels).toEqual(['view:crm', 'view:notes']);

    rendered().select('view:crm');
    rendered().select('contact');
    expect(rendered().newPanels).toEqual(['view:notes']);

    open();
    expect(rendered().newPanels).toEqual(['view:notes']);
  });

  it('counts the remembered panel as opened when no opened panels were saved', function () {
    saved = { 'core.messageListSidebar.panel': 'view:crm' };
    open();
    rendered().claimActive(true);
    expect(rendered().newPanels).toEqual(['view:notes']);

    rendered().claimActive(false);
    rendered().select('contact');
    expect(rendered().newPanels).toEqual(['view:notes']);
  });
});
