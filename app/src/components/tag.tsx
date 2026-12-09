import React from 'react';
import classnames from 'classnames';

type TagProps = React.HTMLAttributes<HTMLSpanElement> & {
  /** With no type, a neutral grey, for a state the person chose, such as Off. */
  type?: 'success' | 'warning' | 'error';
};

/** A short status after a name, such as Running, Invalid or Remote. */
export const Tag = ({ type, className, ...props }: TagProps) => (
  <span className={classnames('tag', type && `tag-${type}`, className)} {...props} />
);
