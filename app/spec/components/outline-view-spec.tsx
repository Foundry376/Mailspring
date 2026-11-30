import React from 'react';
import { Simulate } from 'react-dom/test-utils';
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

  describe('dragging', () => {
    const rowHeight = 20;
    const dataTransfer = { setData: () => {} };
    const makeItems = (...names: string[]) =>
      names.map((name, idx) => ({ id: `id-${idx}`, name, children: [] }));

    const renderRows = (items = makeItems('Personal', 'Work', 'School')) => {
      const onReorderItem = jasmine.createSpy('onReorderItem');
      const { container, rerender } = render(
        <OutlineView items={items} onReorderItem={onReorderItem} />
      );
      const tree = container.querySelector('[role="tree"]');
      const rows = () => Array.from(container.querySelectorAll('[draggable="true"]'));
      const startDrag = (idx: number) => Simulate.dragStart(rows()[idx], { dataTransfer } as any);
      const dragOver = (clientY: number) => {
        rows().forEach((row, idx) => {
          (row as any).getBoundingClientRect = () => ({ top: idx * rowHeight, height: rowHeight });
        });
        Simulate.dragOver(tree, { clientY } as any);
      };
      const line = () => container.querySelector('.insertion-point');
      const update = (next: typeof items) =>
        rerender(<OutlineView items={next} onReorderItem={onReorderItem} />);
      return { items, container, tree, rows, onReorderItem, startDrag, dragOver, line, update };
    };

    [
      { from: 0, clientY: 35, to: 1 },
      { from: 0, clientY: 100, to: 2 },
      { from: 2, clientY: 5, to: 0 },
      { from: 2, clientY: 25, to: 1 },
    ].forEach(({ from, clientY, to }) => {
      it(`moves the row at ${from} to ${to} when dropped at ${clientY}px`, () => {
        const { items, tree, onReorderItem, startDrag, dragOver } = renderRows();
        startDrag(from);
        dragOver(clientY);
        Simulate.drop(tree);
        expect(onReorderItem.calls.length).toBe(1);
        expect(onReorderItem).toHaveBeenCalledWith(items[from], from, to);
      });
    });

    it('moves nothing when a row is dropped on either side of where it was', () => {
      const { tree, onReorderItem, startDrag, dragOver } = renderRows();
      [25, 35].forEach((clientY) => {
        startDrag(1);
        dragOver(clientY);
        Simulate.drop(tree);
      });
      expect(onReorderItem).not.toHaveBeenCalled();
    });

    it('ignores a drag that started elsewhere, or that was cancelled', () => {
      const { tree, rows, onReorderItem, startDrag, dragOver, line } = renderRows();
      dragOver(35);
      expect(line()).toBe(null);
      Simulate.drop(tree);

      startDrag(0);
      dragOver(35);
      expect(line()).not.toBe(null);
      Simulate.dragEnd(rows()[0]);
      expect(line()).toBe(null);
      dragOver(35);
      Simulate.drop(tree);
      expect(onReorderItem).not.toHaveBeenCalled();
    });

    it('moves the right row after rows that look the same trade places', () => {
      const { items, container, tree, onReorderItem, startDrag, dragOver, update } = renderRows(
        makeItems('Work', 'Work')
      );
      const [first, second] = items;
      update([second, first]);
      expect(Array.from(container.querySelectorAll('.item')).map((el) => el.id)).toEqual([
        second.id,
        first.id,
      ]);

      startDrag(0);
      dragOver(100);
      Simulate.drop(tree);
      expect(onReorderItem).toHaveBeenCalledWith(second, 0, 1);
    });

    it('leaves a list without onReorderItem as it was', () => {
      const { container } = render(<OutlineView items={makeItems('Inbox')} />);
      expect(container.querySelector('[draggable]')).toBe(null);
      expect(container.querySelector('[role="tree"]').firstElementChild.getAttribute('role')).toBe(
        'treeitem'
      );
    });
  });
});
