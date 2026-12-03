#!/usr/bin/env node
// ru7-market MCP server — stdio transport.
// Tool implementations live in tools.js (shared with api/tool/[name].js REST).
// Env: RU7_API_BASE (default http://localhost:3000), RU7_TIMEOUT_MS (default 15000)

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, HANDLERS } from './tools.js';

const server = new Server(
  { name: 'ru7-market', version: '0.2.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  const fn = HANDLERS[name];
  if (!fn) return { content: [{ type: 'text', text: `unknown tool: ${name}` }], isError: true };
  try {
    const result = await fn(args);
    return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
  } catch (e) {
    return { content: [{ type: 'text', text: `error calling ${name}: ${e.message}` }], isError: true };
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
