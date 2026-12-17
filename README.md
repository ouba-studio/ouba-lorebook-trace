# `ouba-lorebook-trace`

Zero-dependency MIT CLI and ESM library to **simulate SillyTavern World Info & NovelAI Lorebook keyword trigger recursion, detect cycles and dead entries, audit token budgets, and convert cleanly to AI Dungeon Story Cards** without spending a single API token.

- **100%-Local Browser Visualizer & Trigger Debugger:** [ouba.art/tools/lorebook-trigger-debugger](https://www.ouba.art/tools/lorebook-trigger-debugger)
- **Sister Ouba Tool - Tavern V2/V3 Character Card Token Validator:** [ouba.art/tools/character-card-token-validator](https://www.ouba.art/tools/character-card-token-validator)

[![License: MIT](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](./LICENSE)
[![dependencies: 0](https://img.shields.io/badge/dependencies-0-22c55e?style=flat-square)](./package.json)
[![Node.js >=20](https://img.shields.io/badge/node-%3E%3D20-3b82f6?style=flat-square)](./package.json)
[![Ouba Tools](https://img.shields.io/badge/Ouba-Free%20Browser%20Tools-c084fc?style=flat-square)](https://www.ouba.art/tools/lorebook-trigger-debugger)

---

## Features

- **Zero-token recursion simulator**: Traces step-by-step activation from constant entries, initial chat `scanDepth`, and recursive World Info chains while respecting `preventRecursion`, `excludeRecursion`, `delayUntilRecursion`, and `tokenBudget` cutoffs.
- **Full SillyTavern matching semantics**: Supports whole-word matching, case sensitivity, JavaScript `/regex/flags` keys, and secondary `selectiveLogic` modes (`AND ANY`, `NOT ALL`, `NOT ANY`, `AND ALL`).
- **Static lorebook auditor & graph generator**: Detects directed recursion cycles, unreachable `delayUntilRecursion` or keyless dead entries, shared duplicate keys, invalid regex patterns, and exports Mermaid flowcharts.
- **Bidirectional format converter**: Auto-detects and converts between SillyTavern World Info JSON, Tavern V2 `character_book`, NovelAI Lorebook JSON, and AI Dungeon Story Cards JSON.

---

## Quick Start (CLI)

```bash
git clone https://github.com/ouba-studio/ouba-lorebook-trace.git
cd ouba-lorebook-trace

# Run unit tests
npm test

# Trace exactly which entries fire for a sample prompt and why
node bin/ouba-lorebook-trace.mjs trace ./fixtures/sample-world-info.json --prompt "We climb the belltower before dusk."

# Audit a lorebook for cycles, dead keys, duplicate keys, and token bloat
node bin/ouba-lorebook-trace.mjs audit ./fixtures/sample-world-info.json

# Export a Mermaid trigger dependency diagram
node bin/ouba-lorebook-trace.mjs graph ./fixtures/sample-world-info.json --format mermaid

# Convert SillyTavern World Info to AI Dungeon Story Cards (or NovelAI)
node bin/ouba-lorebook-trace.mjs convert ./fixtures/sample-world-info.json --to aidungeon -o ./story-cards.json
```

---

## Programmatic ESM API

```js
import { readFileSync } from 'node:fs';
import {
  parseLorebook,
  simulateTriggers,
  auditLorebook,
  toAiDungeon,
} from './src/index.mjs';

const raw = JSON.parse(readFileSync('./fixtures/sample-world-info.json', 'utf8'));
const ir = parseLorebook(raw);

const trace = simulateTriggers(ir, ['We climb the belltower before dusk.'], {
  scanDepth: 4,
  maxRecursionSteps: 5,
  tokenBudget: 2048,
});
console.log(trace.activated.map((a) => `${a.step}: ${a.title}`));

const audit = auditLorebook(ir);
console.log('Cycles:', audit.cycles.length, 'Dead entries:', audit.deadEntries.length);

const storyCards = toAiDungeon(ir);
console.log('Converted AI Dungeon cards:', storyCards.length);
```

---

## Supported Formats

| Format | Detection Signature | Supported Directions |
| :--- | :--- | :--- |
| SillyTavern World Info | `{ entries: { "0": { key, content, ... } } }` | Parse, Trace, Audit, Graph, Export |
| Tavern V2 `character_book` | `{ entries: [{ keys, content, ... }] }` or nested `data.character_book` | Parse, Trace, Audit, Graph |
| NovelAI Lorebook | `{ lorebookVersion, entries: [{ displayName, keys, text }] }` | Parse, Trace, Audit, Graph, Export |
| AI Dungeon Story Cards | `[{ type, title, keys, value }]` | Parse, Trace, Audit, Graph, Export |

---

## License

[MIT](./LICENSE) Copyright (c) 2026 Ouba Studio.

## Ouba Open Tools

- **Lorebook Trigger Debugger (Browser):** https://www.ouba.art/tools/lorebook-trigger-debugger
- **Tavern V2/V3 Character Card Token Validator:** https://www.ouba.art/tools/character-card-token-validator
- **AI Roleplay API & Context Memory Calculator:** https://www.ouba.art/tools/ai-roleplay-api-cost-calculator
- **Play interactive fiction & `/create` world builder:** https://www.ouba.art/
- **Contact:** team@ouba.art
