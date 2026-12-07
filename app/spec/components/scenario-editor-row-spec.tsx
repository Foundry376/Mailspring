import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import ScenarioEditorRow from '../../src/components/scenario-editor-row';
import { ConditionTemplates } from '../../src/mail-rules-templates';

describe('ScenarioEditorRow', function () {
  afterEach(cleanup);

  // A value kept across kinds sits behind an empty-looking menu, never flagged as missing.
  const switchFromContainsNewsTo = (templateKey: string) => {
    const onChange = jasmine.createSpy('onChange');
    const { container } = render(
      <ScenarioEditorRow
        instance={{ templateKey: 'from', comparatorKey: 'contains', value: 'news' }}
        templates={ConditionTemplates}
        removable={false}
        removeLabel="Remove Condition"
        onChange={onChange}
        onRemove={() => {}}
        onFocusIn={() => {}}
        onFocusOut={() => {}}
      />
    );
    fireEvent.change(container.querySelector('select'), { target: { value: templateKey } });
    return onChange.mostRecentCall.args[0];
  };

  it('keeps typed text when the row switches to another kind that takes text', () => {
    expect(switchFromContainsNewsTo('subject').value).toBe('news');
  });

  it('clears typed text when the row switches to a kind chosen from a menu', () => {
    expect(switchFromContainsNewsTo('starred').value).toBeUndefined();
  });
});
