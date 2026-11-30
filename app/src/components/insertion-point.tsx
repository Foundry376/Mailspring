import React from 'react';

/** The line showing where a dragged row will land. */
export const InsertionPoint = () => (
  <div className="insertion-point">
    <div />
  </div>
);

/** The index of the row a drop at `clientY` goes before, or `rows.length` to go last. */
export function insertionIndexAt(rows: Element[], clientY: number) {
  return rows.filter((row) => {
    const { top, height } = row.getBoundingClientRect();
    return clientY > top + height / 2;
  }).length;
}

/** The dragged row's new index. Taking it out moves the rows below it up one. */
export function indexAfterMove(startIdx: number, insertionIdx: number) {
  return insertionIdx > startIdx ? insertionIdx - 1 : insertionIdx;
}
