#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import {
  parseLorebook,
  toSillyTavern,
  toNovelAI,
  toAiDungeon,
  simulateTriggers,
  buildTriggerGraph,
  auditLorebook,
  toMermaid,
} from '../src/index.mjs';

const VERSION = '1.0.0';

function printHelp() {
  console.log(`ouba-lorebook-trace v${VERSION}
Zero-dependency CLI to trace SillyTavern World Info / NovelAI Lorebook recursion, detect dead keys, and convert to AI Dungeon Story Cards.
Online 100%-local browser version: https://www.ouba.art/tools/lorebook-trigger-debugger

Usage:
  ouba-lorebook-trace trace <lorebook.json> --prompt "<text>" [--scan-depth 4] [--budget 2048] [--max-recursion 5] [--json]
  ouba-lorebook-trace audit <lorebook.json> [--oversized 350] [--json]
  ouba-lorebook-trace graph <lorebook.json> [--format mermaid|json]
  ouba-lorebook-trace convert <input.json> --to sillytavern|novelai|aidungeon [-o out.json]
  ouba-lorebook-trace --help | --version
`);
}

function parseFlags(args) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (['--prompt', '--messages', '--to', '-o', '--out', '--format'].includes(a)) {
      flags[a.replace(/^-+/, '')] = args[++i];
    } else if (['--scan-depth', '--budget', '--max-recursion', '--oversized'].includes(a)) {
      flags[a.replace(/^-+/, '')] = Number(args[++i]);
    } else if (a.startsWith('--')) {
      flags[a.slice(2)] = true;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.length === 0 || rawArgs.includes('--help') || rawArgs.includes('-h')) {
    printHelp();
    process.exit(0);
  }
  if (rawArgs.includes('--version') || rawArgs.includes('-v')) {
    console.log(VERSION);
    process.exit(0);
  }

  const [command, ...rest] = rawArgs;
  const { positional, flags } = parseFlags(rest);

  try {
    const filePath = positional[0];
    if (!filePath) throw new Error(`Missing lorebook JSON file for "${command}"`);
    const rawJson = JSON.parse(readFileSync(filePath, 'utf8'));
    const ir = parseLorebook(rawJson);

    if (command === 'trace') {
      let messages = [];
      if (flags.messages) {
        const parsedMsgs = JSON.parse(readFileSync(flags.messages, 'utf8'));
        messages = Array.isArray(parsedMsgs) ? parsedMsgs.map(String) : [String(parsedMsgs)];
      }
      if (flags.prompt) {
        messages.push(flags.prompt);
      }
      if (messages.length === 0) {
        throw new Error('Provide --prompt "<text>" or --messages <chat.json> for "trace"');
      }

      const result = simulateTriggers(ir, messages, {
        scanDepth: flags['scan-depth'] ?? 4,
        tokenBudget: flags.budget ?? 2048,
        maxRecursionSteps: flags['max-recursion'] ?? 5,
        recursiveScan: !flags['no-recursion'],
      });

      if (flags.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`Lorebook: ${result.lorebookName} [${result.format}]`);
        console.log(`Activated: ${result.activated.length} entries | Tokens: ${result.totalTokens}/${result.tokenBudget} (${result.budgetUtilizationPct}%) | Recursion Depth: ${result.recursionDepthReached}`);
        for (const item of result.activated) {
          const via = item.triggerSource === 'constant'
            ? 'constant'
            : `${item.triggerSource} via "${item.triggeredBy}" [keys: ${item.matchedKeys.join(', ')}]`;
          console.log(`  Step ${item.step} | ${item.title} (${item.tokens}t, order ${item.order}) <- ${via}`);
        }
        if (result.budgetDropped.length > 0) {
          console.log('\nBudget-Dropped Entries:');
          for (const d of result.budgetDropped) {
            console.log(`  [DROPPED] ${d.title} (${d.tokens}t): ${d.reason}`);
          }
        }
      }
      process.exit(0);
    }

    if (command === 'audit') {
      const report = auditLorebook(ir, { oversizedTokenThreshold: flags.oversized ?? 350 });
      if (flags.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(`Audit: ${report.name} [${report.format}]`);
        console.log(`Entries: ${report.entryCount} (${report.enabledCount} enabled) | Total Tokens: ${report.totalTokens} (Constant: ${report.constantTokens}) | Recursion Edges: ${report.edgeCount}`);
        console.log(`Cycles: ${report.cycles.length} | Dead Entries: ${report.deadEntries.length} | Duplicate Keys: ${report.duplicateKeys.length} | Regex Errors: ${report.regexErrors.length}`);
        for (const c of report.cycles) console.log(`  [CYCLE] ${c.titles.join(' -> ')}`);
        for (const d of report.deadEntries) console.log(`  [DEAD] ${d.title}: ${d.reason}`);
        for (const r of report.regexErrors) console.log(`  [REGEX] ${r.title} (${r.key}): ${r.error}`);
      }
      process.exit(0);
    }

    if (command === 'graph') {
      const graph = buildTriggerGraph(ir);
      if (flags.format === 'json') {
        console.log(JSON.stringify(graph, null, 2));
      } else {
        console.log(toMermaid(graph));
      }
      process.exit(0);
    }

    if (command === 'convert') {
      const target = String(flags.to || '').toLowerCase();
      let converted;
      if (target === 'sillytavern') converted = toSillyTavern(ir);
      else if (target === 'novelai') converted = toNovelAI(ir);
      else if (target === 'aidungeon') converted = toAiDungeon(ir);
      else throw new Error('Specify --to sillytavern, --to novelai, or --to aidungeon');

      const outText = JSON.stringify(converted, null, 2) + '\n';
      const outPath = flags.o || flags.out;
      if (outPath) {
        writeFileSync(outPath, outText, 'utf8');
        console.log(`Converted ${ir.format} -> ${target} (${ir.entries.length} entries) written to ${outPath}`);
      } else {
        console.log(outText);
      }
      process.exit(0);
    }

    throw new Error(`Unknown command "${command}". Run with --help to see usage.`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main();
