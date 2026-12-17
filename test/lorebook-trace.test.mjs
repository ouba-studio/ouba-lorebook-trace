import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  detectLorebookFormat,
  parseLorebook,
  toSillyTavern,
  toNovelAI,
  toAiDungeon,
  matchSingleKey,
  evaluateEntryMatch,
  simulateTriggers,
  buildTriggerGraph,
  detectCycles,
  auditLorebook,
  toMermaid,
} from '../src/index.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SAMPLE_WI = JSON.parse(readFileSync(join(ROOT, 'fixtures/sample-world-info.json'), 'utf8'));
const SAMPLE_AID = JSON.parse(readFileSync(join(ROOT, 'fixtures/sample-aidungeon-cards.json'), 'utf8'));

test('format detection and round-trip conversion across SillyTavern, NovelAI, and AI Dungeon', () => {
  assert.equal(detectLorebookFormat(SAMPLE_WI), 'sillytavern');
  assert.equal(detectLorebookFormat(SAMPLE_AID), 'aidungeon');

  const ir = parseLorebook(SAMPLE_WI);
  assert.equal(ir.entries.length, 8);

  const nai = toNovelAI(ir);
  assert.equal(detectLorebookFormat(nai), 'novelai');
  const irFromNai = parseLorebook(nai);
  assert.equal(irFromNai.entries.length, 8);
  assert.equal(irFromNai.entries[0].constant, true);

  const aid = toAiDungeon(ir);
  assert.equal(detectLorebookFormat(aid), 'aidungeon');
  assert.equal(aid.length, 8);
  assert.ok(aid[1].keys.includes('belltower'));

  const backToSt = toSillyTavern(parseLorebook(SAMPLE_AID));
  assert.equal(detectLorebookFormat(backToSt), 'sillytavern');
  assert.equal(Object.keys(backToSt.entries).length, 2);
});

test('matcher honors whole words, regex keys, and selectiveLogic NOT ANY', () => {
  assert.equal(matchSingleKey('king', 'Long live the king!', { matchWholeWords: true }), true);
  assert.equal(matchSingleKey('king', 'It is not to my liking.', { matchWholeWords: true }), false);
  assert.equal(matchSingleKey('/storm|gale/i', 'A fierce GALE rolled in.'), true);

  const ir = parseLorebook(SAMPLE_WI);
  const squallEntry = ir.entries.find((e) => e.uid === '6');
  const outdoor = evaluateEntryMatch(squallEntry, 'A sudden gale hits the cliff.');
  assert.equal(outdoor.matched, true);

  const indoor = evaluateEntryMatch(squallEntry, 'A sudden gale rattles the indoor shutters.');
  assert.equal(indoor.matched, false);
  assert.equal(indoor.blockedBySecondary, true);
});

test('simulateTriggers traces multi-step recursion, delayUntilRecursion, and scanDepth', () => {
  const trace = simulateTriggers(
    SAMPLE_WI,
    ['Old turn mentioning Mirror Gate', 'Recent turn: We climb the belltower before dusk.'],
    { scanDepth: 1, maxRecursionSteps: 4, tokenBudget: 2048 },
  );

  // Constant entry (0) + belltower (1) -> Salt Compact (2) -> Tidewarden (3, delayUntilRecursion)
  const uids = trace.activated.map((a) => a.uid);
  assert.deepEqual(uids, ['0', '1', '2', '3']);
  assert.equal(trace.recursionDepthReached, 2);
  // Mirror Gate was outside scanDepth: 1 so must NOT activate
  assert.equal(uids.includes('4'), false);
});

test('simulateTriggers enforces token budget cutoff cleanly', () => {
  const tight = simulateTriggers(
    SAMPLE_WI,
    'We climb the belltower during a gale.',
    { tokenBudget: 35, maxRecursionSteps: 4 },
  );
  assert.ok(tight.totalTokens <= 35);
  assert.ok(tight.budgetDropped.length >= 1);
});

test('graph builder and audit detect recursion cycles and unreachable delayed entries', () => {
  const graph = buildTriggerGraph(SAMPLE_WI);
  const cycles = detectCycles(graph);
  assert.ok(cycles.length >= 1, 'Expected Mirror Gate <-> Hollow Cloister cycle');
  assert.ok(cycles.some((c) => c.includes('4') && c.includes('5')));

  const audit = auditLorebook(SAMPLE_WI);
  assert.ok(audit.deadEntries.some((d) => d.uid === '7'));
  assert.ok(audit.cycles.length >= 1);
  assert.equal(audit.regexErrors.length, 0);

  const mermaid = toMermaid(graph);
  assert.ok(mermaid.startsWith('flowchart LR'));
  assert.ok(mermaid.includes('N_1 -->'));
});

test('CLI trace, audit, graph, and convert commands work end-to-end', () => {
  const cli = join(ROOT, 'bin/ouba-lorebook-trace.mjs');
  const fixture = join(ROOT, 'fixtures/sample-world-info.json');

  const traceOut = JSON.parse(
    execFileSync(process.execPath, [cli, 'trace', fixture, '--prompt', 'Ring the belltower', '--json'], { encoding: 'utf8' }),
  );
  assert.ok(traceOut.activated.some((a) => a.title === 'Tidewarden Guild'));

  const auditOut = JSON.parse(
    execFileSync(process.execPath, [cli, 'audit', fixture, '--json'], { encoding: 'utf8' }),
  );
  assert.ok(auditOut.deadEntries.length >= 1);

  const convertedAid = JSON.parse(
    execFileSync(process.execPath, [cli, 'convert', fixture, '--to', 'aidungeon'], { encoding: 'utf8' }),
  );
  assert.equal(Array.isArray(convertedAid), true);
  assert.equal(convertedAid.length, 8);
});
