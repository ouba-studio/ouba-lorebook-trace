import { parseLorebook } from './formats.mjs';
import { evaluateEntryMatch } from './matcher.mjs';

/**
 * Simulate SillyTavern / NovelAI lorebook keyword activation and recursive triggering
 * with zero API calls and full step-by-step provenance + token budget tracking.
 *
 * @param {object} lorebookInput Raw JSON or already-parsed IR
 * @param {string | string[]} messages Single prompt string or ordered chat history (oldest -> newest)
 * @param {{
 *   scanDepth?: number,
 *   recursiveScan?: boolean,
 *   maxRecursionSteps?: number,
 *   tokenBudget?: number,
 *   caseSensitive?: boolean,
 *   matchWholeWords?: boolean,
 * }} [options]
 */
export function simulateTriggers(lorebookInput, messages, options = {}) {
  const ir = lorebookInput?.entries && Array.isArray(lorebookInput.entries) && lorebookInput.format
    ? lorebookInput
    : parseLorebook(lorebookInput);

  const msgList = Array.isArray(messages)
    ? messages.map(String)
    : [String(messages || '')];

  const scanDepth = options.scanDepth ?? 4;
  const recursiveScan = options.recursiveScan !== false;
  const maxRecursionSteps = options.maxRecursionSteps ?? 5;
  const tokenBudget = options.tokenBudget ?? 2048;
  const globalMatchOpts = {
    caseSensitive: Boolean(options.caseSensitive),
    matchWholeWords: options.matchWholeWords !== false,
  };

  const enabledEntries = ir.entries
    .filter((e) => e.enabled && e.probability > 0)
    .slice()
    .sort((a, b) => b.order - a.order);

  const activatedMap = new Map();
  const activated = [];
  const budgetDropped = [];
  const blockedBySecondary = [];
  let usedTokens = 0;

  function tryActivate(entry, traceInfo) {
    if (activatedMap.has(entry.uid)) return false;
    if (usedTokens + entry.tokens > tokenBudget) {
      budgetDropped.push({
        uid: entry.uid,
        title: entry.title,
        tokens: entry.tokens,
        order: entry.order,
        ...traceInfo,
        reason: `Exceeds token budget (${usedTokens + entry.tokens} > ${tokenBudget})`,
      });
      return false;
    }
    usedTokens += entry.tokens;
    const record = {
      uid: entry.uid,
      title: entry.title,
      tokens: entry.tokens,
      order: entry.order,
      ...traceInfo,
    };
    activatedMap.set(entry.uid, { entry, record });
    activated.push(record);
    return true;
  }

  // Step 0: Constant (always-active / blue-circle) entries activate first
  for (const entry of enabledEntries) {
    if (entry.constant) {
      tryActivate(entry, {
        step: 0,
        triggerSource: 'constant',
        triggeredBy: null,
        matchedKeys: [],
      });
    }
  }

  // Step 1: Initial chat-history scan honoring scanDepth (and per-entry scanDepth overrides)
  const step1Activated = [];
  for (const entry of enabledEntries) {
    if (entry.constant || entry.delayUntilRecursion) continue;
    const effectiveDepth = entry.scanDepth !== null ? entry.scanDepth : scanDepth;
    if (effectiveDepth <= 0) continue;

    const slice = msgList.slice(-effectiveDepth).join('\n');
    const res = evaluateEntryMatch(entry, slice, globalMatchOpts);
    if (res.blockedBySecondary) {
      blockedBySecondary.push({
        uid: entry.uid,
        title: entry.title,
        matchedKeys: res.matchedKeys,
        matchedSecondaryKeys: res.matchedSecondaryKeys,
        selectiveLogic: entry.selectiveLogic,
      });
      continue;
    }
    if (res.matched) {
      const ok = tryActivate(entry, {
        step: 1,
        triggerSource: 'chat',
        triggeredBy: 'chat_history',
        matchedKeys: res.matchedKeys,
      });
      if (ok) step1Activated.push(entry);
    }
  }

  // Steps 2..N: Recursive scanning over newly activated entries (unless preventRecursion is set)
  let recursionDepthReached = 0;
  let frontier = [
    ...enabledEntries.filter((e) => e.constant && activatedMap.has(e.uid) && !e.preventRecursion),
    ...step1Activated.filter((e) => !e.preventRecursion),
  ];

  if (recursiveScan && maxRecursionSteps > 1) {
    for (let step = 2; step <= maxRecursionSteps; step += 1) {
      if (frontier.length === 0) break;
      const nextFrontier = [];

      for (const candidate of enabledEntries) {
        if (activatedMap.has(candidate.uid)) continue;
        if (candidate.excludeRecursion) continue;

        for (const source of frontier) {
          if (source.uid === candidate.uid) continue;
          const res = evaluateEntryMatch(candidate, source.content, globalMatchOpts);
          if (res.matched) {
            const ok = tryActivate(candidate, {
              step,
              triggerSource: 'recursion',
              triggeredBy: source.title,
              triggeredByUid: source.uid,
              matchedKeys: res.matchedKeys,
            });
            if (ok) {
              recursionDepthReached = step - 1;
              if (!candidate.preventRecursion) {
                nextFrontier.push(candidate);
              }
            }
            break;
          }
        }
      }

      frontier = nextFrontier;
    }
  }

  return {
    lorebookName: ir.name,
    format: ir.format,
    settings: {
      scanDepth,
      recursiveScan,
      maxRecursionSteps,
      tokenBudget,
    },
    activated,
    budgetDropped,
    blockedBySecondary,
    totalTokens: usedTokens,
    tokenBudget,
    budgetUtilizationPct: tokenBudget > 0 ? Number(((usedTokens / tokenBudget) * 100).toFixed(1)) : 0,
    recursionDepthReached,
  };
}
