import React from 'react';
import { cleanup, render } from '@testing-library/react';

import { OutlineView } from '../../src/components/outline-view';

describe('OutlineView', () => {
  afterEach(cleanup);

  it('shows its children in place of items until collapsed', () => {
    const { container, rerender } = render(
      <OutlineView title="Work">
        <div className="row">Team</div>
      </OutlineView>
    );
    expect(container.querySelector('.row').textContent).toBe('Team');

    rerender(
      <OutlineView title="Work">
        <div className="row">Holidays</div>
      </OutlineView>
    );
    expect(container.querySelector('.row').textContent).toBe('Holidays');

    rerender(
      <OutlineView title="Work" collapsed onCollapseToggled={() => {}}>
        <div className="row">Holidays</div>
      </OutlineView>
    );
    expect(container.querySelector('.row')).toBe(null);
  });

  it("reads a row's status after its name, and drops it once cleared", () => {
    const item = { id: 'work', name: 'Work', children: [] };
    const status = { icon: <span className="mark" />, label: 'Sync error' };
    const { container, rerender } = render(<OutlineView items={[{ ...item, status }]} />);
    const row = container.querySelector('[role="treeitem"]');
    const mark = () => container.querySelector('.mark');
    expect(row.getAttribute('aria-label')).toBe('Work, Sync error');
    expect(mark().closest('[title]').getAttribute('title')).toBe('Sync error');

    rerender(<OutlineView items={[item]} />);
    expect(row.getAttribute('aria-label')).toBe('Work');
    expect(mark()).toBe(null);
  });
});
