import { parseLorebook } from './formats.mjs';
import { compileKey, evaluateEntryMatch } from './matcher.mjs';

/**
 * Build a directed keyword-recursion dependency graph across all enabled entries.
 * An edge (from -> to) exists when entry `from`'s content matches `to`'s trigger keys
 * and recursion is permitted by both entries.
 * @param {object} lorebookInput
 * @param {{ caseSensitive?: boolean, matchWholeWords?: boolean }} [options]
 */
export function buildTriggerGraph(lorebookInput, options = {}) {
  const ir = lorebookInput?.entries && Array.isArray(lorebookInput.entries) && lorebookInput.format
    ? lorebookInput
    : parseLorebook(lorebookInput);

  const nodes = ir.entries.map((e) => ({
    uid: e.uid,
    title: e.title,
    keys: e.keys,
    tokens: e.tokens,
    constant: e.constant,
    enabled: e.enabled,
    delayUntilRecursion: e.delayUntilRecursion,
    excludeRecursion: e.excludeRecursion,
    preventRecursion: e.preventRecursion,
  }));

  const edges = [];
  for (const source of ir.entries) {
    if (!source.enabled || source.preventRecursion) continue;
    for (const target of ir.entries) {
      if (source.uid === target.uid) continue;
      if (!target.enabled || target.constant || target.excludeRecursion) continue;
      if (target.keys.length === 0) continue;

      const match = evaluateEntryMatch(target, source.content, options);
      if (match.matched) {
        edges.push({
          from: source.uid,
          fromTitle: source.title,
          to: target.uid,
          toTitle: target.title,
          matchedKeys: match.matchedKeys,
        });
      }
    }
  }

  return { name: ir.name, format: ir.format, nodes, edges };
}

/**
 * Find all directed cycles in the trigger dependency graph via DFS.
 * @param {{ nodes: Array<{ uid: string, title: string }>, edges: Array<{ from: string, to: string }> }} graph
 * @returns {Array<string[]>} Unique cycles expressed as arrays of entry UIDs
 */
export function detectCycles(graph) {
  const adj = new Map();
  for (const n of graph.nodes) adj.set(n.uid, []);
  for (const e of graph.edges) {
    if (adj.has(e.from)) adj.get(e.from).push(e.to);
  }

  const cycles = [];
  const seenSignatures = new Set();

  for (const startNode of graph.nodes) {
    const stack = [[startNode.uid, [startNode.uid]]];
    while (stack.length > 0) {
      const [current, path] = stack.pop();
      for (const next of adj.get(current) || []) {
        if (next === startNode.uid && path.length >= 2) {
          const minIdx = path.indexOf([...path].sort()[0]);
          const canonical = [...path.slice(minIdx), ...path.slice(0, minIdx)];
          const sig = canonical.join('->');
          if (!seenSignatures.has(sig)) {
            seenSignatures.add(sig);
            cycles.push([...canonical, canonical[0]]);
          }
        } else if (!path.includes(next) && path.length < 12) {
          stack.push([next, [...path, next]]);
        }
      }
    }
  }

  return cycles;
}

/**
 * Run a static health audit on a lorebook: detects dead entries, unreachable delayed entries,
 * recursion cycles, duplicate shared keys, invalid regex keys, and oversized entries.
 * @param {object} lorebookInput
 * @param {{ oversizedTokenThreshold?: number }} [options]
 */
export function auditLorebook(lorebookInput, options = {}) {
  const oversizedThreshold = options.oversizedTokenThreshold ?? 350;
  const ir = lorebookInput?.entries && Array.isArray(lorebookInput.entries) && lorebookInput.format
    ? lorebookInput
    : parseLorebook(lorebookInput);

  const graph = buildTriggerGraph(ir);
  const cycles = detectCycles(graph);
  const incomingCounts = new Map();
  for (const e of graph.edges) {
    incomingCounts.set(e.to, (incomingCounts.get(e.to) || 0) + 1);
  }

  const deadEntries = [];
  const disabledEntries = [];
  const regexErrors = [];
  const oversizedEntries = [];
  const keyOwners = new Map();

  let totalTokens = 0;
  let constantTokens = 0;

  for (const entry of ir.entries) {
    if (!entry.enabled || entry.probability === 0) {
      disabledEntries.push({ uid: entry.uid, title: entry.title });
      continue;
    }

    totalTokens += entry.tokens;
    if (entry.constant) constantTokens += entry.tokens;

    if (entry.tokens > oversizedThreshold) {
      oversizedEntries.push({ uid: entry.uid, title: entry.title, tokens: entry.tokens });
    }

    if (!entry.constant && entry.keys.length === 0) {
      deadEntries.push({
        uid: entry.uid,
        title: entry.title,
        reason: 'Non-constant entry has zero activation keys.',
      });
    } else if (entry.delayUntilRecursion && (incomingCounts.get(entry.uid) || 0) === 0) {
      deadEntries.push({
        uid: entry.uid,
        title: entry.title,
        reason: 'Marked delayUntilRecursion, but no other entry content triggers its keys.',
      });
    }

    for (const k of [...entry.keys, ...(entry.secondaryKeys || [])]) {
      const compiled = compileKey(k);
      if (compiled.error) {
        regexErrors.push({ uid: entry.uid, title: entry.title, key: k, error: compiled.error });
      }
      const norm = k.trim().toLowerCase();
      if (!keyOwners.has(norm)) keyOwners.set(norm, []);
      keyOwners.get(norm).push({ uid: entry.uid, title: entry.title });
    }
  }

  const duplicateKeys = [];
  for (const [key, owners] of keyOwners.entries()) {
    const uniqueUids = new Set(owners.map((o) => o.uid));
    if (uniqueUids.size > 1) {
      duplicateKeys.push({
        key,
        entries: owners.filter((o, i, arr) => arr.findIndex((x) => x.uid === o.uid) === i),
      });
    }
  }

  const titleByUid = new Map(ir.entries.map((e) => [e.uid, e.title]));
  const formattedCycles = cycles.map((uids) => ({
    uids,
    titles: uids.map((u) => titleByUid.get(u) || u),
  }));

  return {
    name: ir.name,
    format: ir.format,
    entryCount: ir.entries.length,
    enabledCount: ir.entries.length - disabledEntries.length,
    totalTokens,
    constantTokens,
    edgeCount: graph.edges.length,
    cycles: formattedCycles,
    deadEntries,
    disabledEntries,
    duplicateKeys,
    regexErrors,
    oversizedEntries,
  };
}

/**
 * Render a trigger dependency graph as a Mermaid flowchart diagram.
 * @param {{ nodes: Array<object>, edges: Array<object> }} graph
 * @returns {string}
 */
export function toMermaid(graph) {
  const lines = ['flowchart LR'];
  for (const n of graph.nodes) {
    if (!n.enabled) continue;
    const safeId = `N_${String(n.uid).replace(/[^A-Za-z0-9_]/g, '_')}`;
    const label = `${n.title} (${n.tokens}t)`.replace(/"/g, "'");
    lines.push(`  ${safeId}["${label}"]`);
  }
  for (const e of graph.edges) {
    const fromId = `N_${String(e.from).replace(/[^A-Za-z0-9_]/g, '_')}`;
    const toId = `N_${String(e.to).replace(/[^A-Za-z0-9_]/g, '_')}`;
    const keyLabel = e.matchedKeys.slice(0, 2).join(', ').replace(/"/g, "'");
    lines.push(`  ${fromId} -->|"${keyLabel}"| ${toId}`);
  }
  return lines.join('\n');
}
