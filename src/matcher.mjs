/**
 * Keyword matching engine supporting SillyTavern plaintext keys, whole-word matching,
 * case sensitivity, JavaScript /regex/flags keys, and secondary selectiveLogic filters.
 *
 * selectiveLogic codes (SillyTavern standard):
 *   0 = AND ANY (primary + at least 1 secondary)
 *   1 = NOT ALL (primary + NOT all secondary present)
 *   2 = NOT ANY (primary + NONE of secondary present)
 *   3 = AND ALL (primary + ALL secondary present)
 */

const REGEX_KEY_RE = /^\/(.+)\/([dgimsuvy]*)$/;

/**
 * Parse a key string into either a RegExp key or a plaintext key descriptor.
 * @param {string} rawKey
 * @returns {{ isRegex: boolean, raw: string, regex?: RegExp, error?: string }}
 */
export function compileKey(rawKey) {
  const trimmed = String(rawKey || '').trim();
  const match = trimmed.match(REGEX_KEY_RE);
  if (match) {
    try {
      return { isRegex: true, raw: trimmed, regex: new RegExp(match[1], match[2]) };
    } catch (err) {
      return { isRegex: true, raw: trimmed, error: err.message };
    }
  }
  return { isRegex: false, raw: trimmed };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Test whether a single keyword (plaintext or /regex/flags) matches a haystack buffer.
 * @param {string} rawKey
 * @param {string} haystack
 * @param {{ caseSensitive?: boolean, matchWholeWords?: boolean }} [options]
 * @returns {boolean}
 */
export function matchSingleKey(rawKey, haystack, options = {}) {
  if (!rawKey || !haystack) return false;
  const compiled = compileKey(rawKey);
  if (compiled.error) return false;

  if (compiled.isRegex && compiled.regex) {
    return compiled.regex.test(haystack);
  }

  const caseSensitive = Boolean(options.caseSensitive);
  const matchWholeWords = options.matchWholeWords !== false;
  const key = compiled.raw;
  if (!key) return false;

  // Match whole words applies when key is a single word without whitespace (SillyTavern behavior)
  const isSingleWord = !/\s/.test(key) && /^[A-Za-z0-9_'-]+$/.test(key);
  if (matchWholeWords && isSingleWord) {
    const flags = caseSensitive ? '' : 'i';
    const re = new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(key)}(?![A-Za-z0-9_])`, flags);
    return re.test(haystack);
  }

  if (caseSensitive) {
    return haystack.includes(key);
  }
  return haystack.toLowerCase().includes(key.toLowerCase());
}

/**
 * Evaluate whether an entry matches a given text buffer (primary keys + optional secondary filter).
 * @param {object} entry
 * @param {string} haystack
 * @param {{ caseSensitive?: boolean, matchWholeWords?: boolean }} [globalOptions]
 * @returns {{ matched: boolean, matchedKeys: string[], matchedSecondaryKeys: string[], blockedBySecondary: boolean }}
 */
export function evaluateEntryMatch(entry, haystack, globalOptions = {}) {
  const opts = {
    caseSensitive: entry.caseSensitive ?? globalOptions.caseSensitive ?? false,
    matchWholeWords: entry.matchWholeWords ?? globalOptions.matchWholeWords ?? true,
  };

  const matchedKeys = [];
  for (const key of entry.keys || []) {
    if (matchSingleKey(key, haystack, opts)) {
      matchedKeys.push(key);
    }
  }

  if (matchedKeys.length === 0) {
    return { matched: false, matchedKeys: [], matchedSecondaryKeys: [], blockedBySecondary: false };
  }

  const secKeys = entry.secondaryKeys || [];
  if (!entry.selective || secKeys.length === 0) {
    return { matched: true, matchedKeys, matchedSecondaryKeys: [], blockedBySecondary: false };
  }

  const matchedSecondaryKeys = [];
  for (const sk of secKeys) {
    if (matchSingleKey(sk, haystack, opts)) {
      matchedSecondaryKeys.push(sk);
    }
  }

  const logic = Number(entry.selectiveLogic ?? 0);
  let passesSecondary = true;
  if (logic === 0) {
    // AND ANY
    passesSecondary = matchedSecondaryKeys.length > 0;
  } else if (logic === 1) {
    // NOT ALL
    passesSecondary = matchedSecondaryKeys.length < secKeys.length;
  } else if (logic === 2) {
    // NOT ANY
    passesSecondary = matchedSecondaryKeys.length === 0;
  } else if (logic === 3) {
    // AND ALL
    passesSecondary = matchedSecondaryKeys.length === secKeys.length;
  }

  return {
    matched: passesSecondary,
    matchedKeys,
    matchedSecondaryKeys,
    blockedBySecondary: !passesSecondary,
  };
}
