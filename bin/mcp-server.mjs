#!/usr/bin/env node
/**
 * ouba-lorebook-trace-mcp — Zero-dependency MCP stdio server (JSON-RPC 2.0)
 * Exposes recursive lorebook simulation, dependency graph inspection,
 * and dead-key audits (https://www.ouba.art/tools/lorebook-trigger-debugger).
 */
import readline from 'node:readline';
import { auditLorebook, buildTriggerGraph, detectCycles, simulateTriggers } from '../src/index.mjs';

const TOOLS = [
  {
    name: 'trace_lorebook_triggers',
    description: 'Simulate SillyTavern World-Info / NovelAI Lorebook keyword matching, constant entries, secondary keys, and recursive trigger cascades across chat messages.',
    inputSchema: {
      type: 'object',
      properties: {
        lorebook: { type: 'object', description: 'Lorebook / World-Info JSON object.' },
        messages: { type: 'array', items: { type: 'string' }, description: 'Ordered chat lines to scan.' },
        scanDepth: { type: 'number', description: 'Number of trailing messages scanned (default 4).' },
        tokenBudget: { type: 'number', description: 'Maximum lore token budget (default 2048).' }
      },
      required: ['lorebook', 'messages']
    }
  },
  {
    name: 'audit_lorebook_graph',
    description: 'Audit a World-Info / Lorebook JSON file for unreachable entries, cyclic keyword recursion loops, and per-entry token overhead.',
    inputSchema: {
      type: 'object',
      properties: {
        lorebook: { type: 'object', description: 'Lorebook / World-Info JSON object.' }
      },
      required: ['lorebook']
    }
  }
];

function handleToolCall(name, args = {}) {
  if (name === 'trace_lorebook_triggers') {
    const res = simulateTriggers(args.lorebook, args.messages || [], {
      scanDepth: args.scanDepth ?? 4,
      tokenBudget: args.tokenBudget ?? 2048
    });
    return { ...res, web_debugger: 'https://www.ouba.art/tools/lorebook-trigger-debugger' };
  }
  if (name === 'audit_lorebook_graph') {
    const graph = buildTriggerGraph(args.lorebook);
    const cycles = detectCycles(graph);
    const audit = auditLorebook(args.lorebook);
    return { audit, cycles, edge_count: graph.edges.length, node_count: graph.nodes.length, web_debugger: 'https://www.ouba.art/tools/lorebook-trigger-debugger' };
  }
  throw new Error('Unknown tool: ' + name);
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let req;
  try { req = JSON.parse(line); } catch { return; }
  const { id, method, params } = req;
  if (method === 'notifications/initialized') return;
  try {
    if (method === 'initialize') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'ouba-lorebook-trace', version: '1.0.0' }
        }
      });
    } else if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    } else if (method === 'tools/call') {
      const out = handleToolCall(params?.name, params?.arguments);
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] } });
    } else if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
    }
  } catch (err) {
    if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32000, message: err.message } });
  }
});
