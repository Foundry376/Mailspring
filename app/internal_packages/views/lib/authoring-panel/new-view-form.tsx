import React, { useEffect, useState } from 'react';
import classnames from 'classnames';
import { localized } from 'mailspring-exports';
import { messageLengthHint } from '../agent/quota';

const IDEA_MS = 5000;
// Matches the placeholder transition in authoring-panel.less.
const IDEA_FADE_MS = 350;

// Shown as placeholders. They suggest the range of what can be built, so none repeats a starter.
const ideas = () => [
  {
    name: localized('Trips'),
    request: localized(
      'Put my upcoming flights and hotels on a timeline, with their confirmation numbers.'
    ),
  },
  {
    name: localized('Action Items'),
    request: localized(
      'In the sidebar, list what the email I’m reading asks me to do, with any deadlines.'
    ),
  },
  {
    name: localized('Subscriptions'),
    request: localized('List my subscriptions with what they cost and when they renew next.'),
  },
  {
    name: localized('Job Search'),
    request: localized(
      'List the companies I’ve applied to, where each one stands, and who I owe a reply.'
    ),
  },
  {
    name: localized('Follow-Ups'),
    request: localized('Show the emails I sent over a week ago that nobody has answered.'),
  },
  {
    name: localized('Invoices'),
    request: localized(
      'Show which invoices are due, overdue or paid, with a total for each month.'
    ),
  },
];

/** Steps through the example ideas, fading one out before the next fades in. */
function useRotatingIdea(paused: boolean) {
  const [index, setIndex] = useState(0);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    setFading(false);
    if (paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    let swap: ReturnType<typeof setTimeout>;
    const timer = setInterval(() => {
      setFading(true);
      swap = setTimeout(() => {
        setIndex((i) => i + 1);
        setFading(false);
      }, IDEA_FADE_MS);
    }, IDEA_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(swap);
    };
  }, [paused]);

  const all = ideas();
  return { idea: all[index % all.length], fading };
}

interface Props {
  nameRef: (el: HTMLInputElement | null) => void;
  name: string;
  request: string;
  requestLimit: number;
  /** Start Building offers Pro instead, so it works without the fields filled in. */
  mustUpgrade: boolean;
  onChangeName: (name: string) => void;
  onChangeRequest: (request: string) => void;
  onSubmit: () => void;
  /** The examples to share and any error, shown under the fields. */
  children: React.ReactNode;
}

/**
 * What the authoring panel shows for a View that doesn't exist yet. No agent session starts
 * until it's submitted, when the panel becomes the View's chat.
 */
export function NewViewForm(props: Props) {
  const { name, request, requestLimit, mustUpgrade } = props;
  const { idea, fading } = useRotatingIdea(!!name || !!request);
  const hint = messageLengthHint(request.trim().length, requestLimit);
  const incomplete = !name.trim() || !request.trim() || !!(hint && hint.over);

  return (
    <form
      className={classnames('ap-new-view', { 'idea-fading': fading })}
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit();
      }}
    >
      <div className="ap-new-view-body">
        <label>
          {localized('Name')}
          <input
            type="text"
            autoFocus
            ref={props.nameRef}
            maxLength={60}
            placeholder={localized('e.g. %@', idea.name)}
            value={name}
            onChange={(e) => props.onChangeName(e.target.value)}
          />
        </label>
        <label>
          {localized('What should it show?')}
          <textarea
            rows={4}
            placeholder={localized('e.g. %@', idea.request)}
            value={request}
            onChange={(e) => props.onChangeRequest(e.target.value)}
          />
        </label>
        {hint && (
          <div className={classnames('ap-composer-hint', { over: hint.over })}>{hint.text}</div>
        )}
        {props.children}
        <div className="ap-new-view-note">
          {localized(
            "When you build a View, example emails and screenshots you explicitly share are sent to Mailspring's servers. Once built, Views are entirely private and use Apple Intelligence or open models to extract data and summarize mail locally on your computer."
          )}
        </div>
      </div>
      <div className="ap-footer ap-new-view-footer">
        <button
          type="submit"
          className="ap-btn ap-btn-primary"
          disabled={incomplete && !mustUpgrade}
        >
          {localized('Start Building')}
        </button>
      </div>
    </form>
  );
}
