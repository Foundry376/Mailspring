import React from 'react';
import ReactDOM from 'react-dom';
import { Simulate } from 'react-dom/test-utils';

import PreferencesMcp from '../lib/preferences-mcp';
import McpServerManager from '../lib/mcp-server-manager';

describe('PreferencesMcp', function () {
  let host: HTMLDivElement;
  let config: { [keyPath: string]: any };

  const portField = () => host.querySelector<HTMLInputElement>('input[aria-label="Port"]');

  const typePort = (text: string) => {
    const field = portField();
    Simulate.focus(field);
    field.value = text;
    Simulate.change(field);
    Simulate.blur(field);
  };

  beforeEach(function () {
    host = document.createElement('div');
    config = { 'core.mcp.enabled': true, 'core.mcp.port': 2587 };
    spyOn(AppEnv.config, 'get').andCallFake((keyPath) => config[keyPath]);
    spyOn(AppEnv.config, 'set');
    spyOn(McpServerManager, 'listen').andReturn(() => {});
    spyOn(McpServerManager, 'getToken').andReturn('token');
    spyOn(McpServerManager, 'isRunning').andReturn(true);
    spyOn(McpServerManager, 'getError').andReturn(null);
    ReactDOM.render(<PreferencesMcp />, host);
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(host);
  });

  it('saves a port typed into the field', function () {
    typePort('3000');
    expect(AppEnv.config.set).toHaveBeenCalledWith('core.mcp.port', 3000);
  });

  // The server restarts on whatever port is saved.
  it('keeps the old port when the new one is out of range', function () {
    typePort('70000');
    expect(AppEnv.config.set).not.toHaveBeenCalledWith('core.mcp.port', jasmine.any(Number));
    expect(portField().value).toBe('2587');
  });

  it('keeps the old port when the new one is not a number', function () {
    typePort('port');
    expect(AppEnv.config.set).not.toHaveBeenCalledWith('core.mcp.port', jasmine.any(Number));
    expect(portField().value).toBe('2587');
  });
});
