import React, { useRef, useState } from 'react';
import { InsertionPoint, indexAfterMove, insertionIndexAt } from './insertion-point';

interface DraggableRowsProps {
  /** Each row's key is the id `onReorder` gets. */
  children: React.ReactElement[];
  onReorder: (id: string, newIndex: number) => void;
}

/** Rows that can be dragged into a new order. Adds no element of its own, so the rows stay
 * children of the caller's list, such as a settings box. */
export function DraggableRows({ children, onReorder }: DraggableRowsProps) {
  const draggedId = useRef<string | null>(null);
  const [dropIndex, setDropIndex] = useState(-1);
  const ids = children.map((row) => String(row.key));
  const movable = children.length > 1;

  const onDragStart = (event: React.DragEvent, id: string) => {
    draggedId.current = id;
    event.dataTransfer.setData('draggable-row', id);
    event.dataTransfer.effectAllowed = 'move';
  };

  // Only these rows take the drop, so a row can't move to another list.
  const onDragOver = (event: React.DragEvent<HTMLElement>) => {
    if (draggedId.current === null) return;
    event.preventDefault();
    const rows = Array.from(
      event.currentTarget.parentElement.querySelectorAll(':scope > [draggable="true"]')
    );
    setDropIndex(insertionIndexAt(rows, event.clientY));
  };

  const onDragLeave = (event: React.DragEvent<HTMLElement>) => {
    if (!event.currentTarget.parentElement.contains(event.relatedTarget as Node)) {
      setDropIndex(-1);
    }
  };

  const onDrop = () => {
    const startIdx = ids.indexOf(draggedId.current);
    const endIdx = indexAfterMove(startIdx, dropIndex);
    if (startIdx !== -1 && endIdx !== startIdx) onReorder(draggedId.current, endIdx);
  };

  // Also sent when the drag is cancelled.
  const onDragEnd = () => {
    draggedId.current = null;
    setDropIndex(-1);
  };

  const rows = children.map((row, idx) =>
    React.cloneElement(row, {
      draggable: movable || undefined,
      onDragStart: movable ? (event: React.DragEvent) => onDragStart(event, ids[idx]) : undefined,
      onDragOver,
      onDragLeave,
      onDrop,
      onDragEnd,
    })
  );
  if (dropIndex !== -1) {
    rows.splice(dropIndex, 0, <InsertionPoint key="insertion-point" />);
  }
  return <>{rows}</>;
}
