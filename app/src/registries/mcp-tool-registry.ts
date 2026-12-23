import type { z } from 'zod';
import type { Message } from '../flux/models/message';
import type { Thread } from '../flux/models/thread';

/** What the user's MCP settings let a client see. A tool must not return mail these refuse. */
export interface McpToolContext {
  isAccountAllowed(accountId: string): boolean;
  isThreadAllowed(thread: Pick<Thread, 'accountId' | 'categories'>): boolean;
  /** Judges a message by its own folders and by its thread's labels; false for null. */
  isMessageVisible(message: Message | null): Promise<boolean>;
}

export interface McpToolDefinition {
  /** Lowercase with underscores, and best prefixed with the plugin's name: `myplugin_do_thing`. */
  name: string;
  /** Tells the agent what the tool does and when to call it. */
  description: string;
  /**
   * The arguments as a zod shape, built with the `z` passed in so that a plugin needs no
   * zod of its own: `(z) => ({ messageId: z.string().describe('The message ID') })`.
   */
  schema?: (zod: typeof z) => z.ZodRawShape;
  /**
   * The access level the user must have granted: `read` returns information, `write`
   * changes mail in a way that can be undone, `send` does what cannot be taken back.
   */
  access: 'read' | 'write' | 'send';
  /** Returns a JSON-serializable result. An error it throws is reported to the agent. */
  handler: (args: any, context: McpToolContext) => unknown | Promise<unknown>;
}

const NAME = /^[a-z][a-z0-9_]{2,63}$/;

/**
Public: Lets a plugin add tools to Mailspring's MCP server, which AI agents use to work with
the user's mail. A registered tool is offered behind the same access level and audit log as
the built-in tools.

The MCP server runs in the main window, so register from a package that loads there, and do
it in `activate()`: an agent gets the tools registered when it connects.

```ts
McpToolRegistry.register({
  name: 'myplugin_word_count',
  description: 'Count the words in a message body.',
  schema: (z) => ({ messageId: z.string().describe('The message ID') }),
  access: 'read',
  handler: async ({ messageId }, { isMessageVisible }) => {
    const message = await DatabaseStore.find<Message>(Message, messageId).include(
      Message.attributes.body
    );
    if (!(await isMessageVisible(message))) throw new Error('Message not found');
    if (message.body === null) throw new Error('Message body not downloaded yet');
    return { words: message.body.split(/\s+/).length };
  },
});
```

Section: Extensions
*/
class McpToolRegistry {
  private _tools = new Map<string, McpToolDefinition>();

  register(tool: McpToolDefinition) {
    if (!tool || !NAME.test(tool.name || '')) {
      throw new Error(
        `McpToolRegistry.register(): '${tool?.name}' is not a tool name. Use 3 to 64 lowercase letters, digits and underscores, starting with a letter.`
      );
    }
    if (!tool.description || typeof tool.handler !== 'function') {
      throw new Error(
        `McpToolRegistry.register(): '${tool.name}' needs a description and a handler`
      );
    }
    if (!['read', 'write', 'send'].includes(tool.access)) {
      throw new Error(
        `McpToolRegistry.register(): '${tool.name}' needs \`access\` of 'read', 'write' or 'send'`
      );
    }
    if (this._tools.has(tool.name)) {
      throw new Error(
        `McpToolRegistry.register(): a tool named '${tool.name}' is already registered`
      );
    }
    this._tools.set(tool.name, tool);
  }

  unregister(name: string) {
    this._tools.delete(name);
  }

  tools(): McpToolDefinition[] {
    return [...this._tools.values()];
  }
}

export default new McpToolRegistry();
