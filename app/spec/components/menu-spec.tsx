import React from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { Menu } from 'mailspring-component-kit';

describe('Menu', function () {
  const platform = process.platform;

  afterEach(() => {
    cleanup();
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
  });

  beforeEach(function () {
    this.onSelect = jasmine.createSpy('onSelect');
    this.onItemAction = jasmine.createSpy('onItemAction');
    this.renderMenu = (props = {}) => {
      const { container } = render(
        <Menu
          items={['first', 'second']}
          itemKey={(item) => item}
          itemContent={(item) => item}
          onSelect={this.onSelect}
          {...props}
        />
      );
      return container.querySelectorAll('.item')[1];
    };
  });

  it('selects the item a right-click lands on', function () {
    const second = this.renderMenu();
    fireEvent.mouseDown(second, { button: 2 });
    fireEvent.contextMenu(second);
    expect(this.onSelect).toHaveBeenCalledWith('second');
  });

  describe('with onItemAction', function () {
    beforeEach(function () {
      this.second = this.renderMenu({ onItemAction: this.onItemAction });
    });

    it('hands a right-clicked item to it without selecting the item', function () {
      fireEvent.mouseDown(this.second, { button: 2 });
      expect(this.onItemAction).not.toHaveBeenCalled();
      fireEvent.contextMenu(this.second);
      expect(this.onItemAction).toHaveBeenCalledWith('second');
      expect(this.onSelect).not.toHaveBeenCalled();
    });

    it('does not select on the Ctrl-click that macOS turns into a right-click', function () {
      Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
      fireEvent.mouseDown(this.second, { button: 0, ctrlKey: true });
      expect(this.onSelect).not.toHaveBeenCalled();
    });

    it('still selects on a plain click on macOS', function () {
      Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
      fireEvent.mouseDown(this.second, { button: 0 });
      expect(this.onSelect).toHaveBeenCalledWith('second');
    });

    it('selects on a Ctrl-click elsewhere, where it is an ordinary click', function () {
      Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
      fireEvent.mouseDown(this.second, { button: 0, ctrlKey: true });
      expect(this.onSelect).toHaveBeenCalledWith('second');
    });
  });
});
