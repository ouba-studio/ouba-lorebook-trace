/**
 * Parsers and bidirectional converters for:
 * 1. SillyTavern World Info JSON (entries map OR Tavern V2 character_book entries array)
 * 2. NovelAI Lorebook JSON (lorebookVersion + entries[])
 * 3. AI Dungeon Story Cards JSON (array of { type, title, keys, value/entry, description })
 */

/**
 * Estimate token count for a lorebook entry body (BPE approximation, zero dependencies).
 * @param {string} text
 * @returns {number}
 */
export function estimateLoreTokens(text) {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const punct = (trimmed.match(/[.,;:!?()[\]{}"'/-]/g) || []).length;
  return Math.max(1, Math.round(words * 1.25 + punct * 0.35));
}

/**
 * Detect the source format of a parsed JSON lorebook object.
 * @param {unknown} raw
 * @returns {'aidungeon'|'novelai'|'sillytavern'|'character_book'|'unknown'}
 */
export function detectLorebookFormat(raw) {
  if (Array.isArray(raw)) {
    if (raw.length === 0) return 'aidungeon';
    const first = raw[0];
    if (first && typeof first === 'object' && ('keys' in first || 'value' in first || 'entry' in first || 'title' in first)) {
      return 'aidungeon';
    }
    return 'unknown';
  }

  if (!raw || typeof raw !== 'object') return 'unknown';

  if (typeof raw.lorebookVersion === 'number' && Array.isArray(raw.entries)) {
    return 'novelai';
  }
  if (raw.entries && Array.isArray(raw.entries)) {
    // Distinguish NovelAI vs Tavern V2 character_book
    const first = raw.entries[0];
    if (first && ('displayName' in first || 'text' in first || 'forceActivation' in first)) {
      return 'novelai';
    }
    return 'character_book';
  }
  if (raw.entries && typeof raw.entries === 'object') {
    return 'sillytavern';
  }
  if (raw.data?.character_book?.entries) {
    return 'character_book';
  }
  return 'unknown';
}

function normalizeKeys(rawKeys) {
  if (Array.isArray(rawKeys)) {
    return rawKeys.map((k) => String(k).trim()).filter(Boolean);
  }
  if (typeof rawKeys === 'string') {
    return rawKeys.split(',').map((k) => k.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Parse SillyTavern World Info, Tavern V2 character_book, NovelAI Lorebook, or AI Dungeon Story Cards
 * into a unified intermediate representation (IR).
 * @param {unknown} raw
 */
export function parseLorebook(raw) {
  const format = detectLorebookFormat(raw);
  if (format === 'unknown') {
    throw new Error('Unrecognized lorebook JSON format. Expected SillyTavern World Info, NovelAI Lorebook, or AI Dungeon Story Cards.');
  }

  if (format === 'aidungeon') {
    const entries = raw.map((card, idx) => {
      const content = String(card.value ?? card.entry ?? '').trim();
      return {
        uid: String(card.id ?? idx),
        title: String(card.title || card.name || `Story Card ${idx + 1}`).trim(),
        category: String(card.type || 'character').toLowerCase(),
        keys: normalizeKeys(card.keys),
        secondaryKeys: [],
        selective: false,
        selectiveLogic: 0,
        content,
        constant: false,
        enabled: card.enabled !== false,
        order: 100 + idx,
        position: 0,
        probability: 100,
        scanDepth: null,
        caseSensitive: null,
        matchWholeWords: null,
        excludeRecursion: false,
        preventRecursion: false,
        delayUntilRecursion: false,
        tokens: estimateLoreTokens(content),
      };
    });
    return { format: 'aidungeon', name: 'AI Dungeon Story Cards', entries };
  }

  if (format === 'novelai') {
    const entries = (raw.entries || []).map((entry, idx) => {
      const content = String(entry.text || '').trim();
      return {
        uid: String(entry.id ?? idx),
        title: String(entry.displayName || `Entry ${idx + 1}`).trim(),
        category: String(entry.category || 'lore'),
        keys: normalizeKeys(entry.keys),
        secondaryKeys: [],
        selective: false,
        selectiveLogic: 0,
        content,
        constant: Boolean(entry.forceActivation),
        enabled: entry.enabled !== false,
        order: Number(entry.contextConfig?.budgetPriority ?? (100 + idx)),
        position: 0,
        probability: 100,
        scanDepth: typeof entry.searchRange === 'number' ? Math.max(1, Math.round(entry.searchRange / 250)) : null,
        caseSensitive: null,
        matchWholeWords: null,
        excludeRecursion: Boolean(entry.nonStoryActivatable),
        preventRecursion: false,
        delayUntilRecursion: false,
        tokens: estimateLoreTokens(content),
      };
    });
    return { format: 'novelai', name: raw.name || 'NovelAI Lorebook', entries };
  }

  // SillyTavern World Info or Tavern V2 character_book
  const book = raw.data?.character_book || raw;
  const rawList = Array.isArray(book.entries)
    ? book.entries
    : Object.entries(book.entries || {}).map(([k, v]) => ({ uid: v.uid ?? k, ...v }));

  const entries = rawList.map((e, idx) => {
    const content = String(e.content || '').trim();
    const keys = normalizeKeys(e.key ?? e.keys);
    const secondaryKeys = normalizeKeys(e.keysecondary ?? e.secondary_keys);
    const enabled = e.disable === true ? false : (e.enabled !== false);
    return {
      uid: String(e.uid ?? e.id ?? idx),
      title: String(e.comment || e.name || keys[0] || `Entry ${idx + 1}`).trim(),
      category: String(e.extensions?.category || 'world_info'),
      keys,
      secondaryKeys,
      selective: Boolean(e.selective && secondaryKeys.length > 0),
      selectiveLogic: Number(e.selectiveLogic ?? 0),
      content,
      constant: Boolean(e.constant),
      enabled,
      order: Number(e.order ?? e.insertion_order ?? 100),
      position: Number(e.position ?? 0),
      probability: e.useProbability === false ? 100 : Number(e.probability ?? 100),
      scanDepth: typeof e.scanDepth === 'number' ? e.scanDepth : null,
      caseSensitive: typeof e.caseSensitive === 'boolean' ? e.caseSensitive : null,
      matchWholeWords: typeof e.matchWholeWords === 'boolean' ? e.matchWholeWords : null,
      excludeRecursion: Boolean(e.excludeRecursion),
      preventRecursion: Boolean(e.preventRecursion),
      delayUntilRecursion: Boolean(e.delayUntilRecursion),
      tokens: estimateLoreTokens(content),
    };
  });

  return {
    format,
    name: String(book.name || 'SillyTavern World Info'),
    entries,
  };
}

/**
 * Convert normalized lorebook IR to SillyTavern World Info JSON.
 * @param {{ name?: string, entries: Array<object> }} ir
 */
export function toSillyTavern(ir) {
  const entries = {};
  ir.entries.forEach((e, idx) => {
    entries[String(idx)] = {
      uid: idx,
      key: [...e.keys],
      keysecondary: [...(e.secondaryKeys || [])],
      comment: e.title,
      content: e.content,
      constant: Boolean(e.constant),
      selective: Boolean(e.selective),
      selectiveLogic: Number(e.selectiveLogic ?? 0),
      order: Number(e.order ?? 100),
      position: Number(e.position ?? 0),
      disable: !e.enabled,
      excludeRecursion: Boolean(e.excludeRecursion),
      preventRecursion: Boolean(e.preventRecursion),
      delayUntilRecursion: Boolean(e.delayUntilRecursion),
      probability: Number(e.probability ?? 100),
      useProbability: Number(e.probability ?? 100) < 100,
      scanDepth: e.scanDepth,
      caseSensitive: e.caseSensitive,
      matchWholeWords: e.matchWholeWords,
    };
  });
  return { name: ir.name || 'Converted World Info', entries };
}

/**
 * Convert normalized lorebook IR to NovelAI Lorebook v3 JSON.
 * @param {{ name?: string, entries: Array<object> }} ir
 */
export function toNovelAI(ir) {
  return {
    lorebookVersion: 6,
    name: ir.name || 'Converted NovelAI Lorebook',
    entries: ir.entries.map((e, idx) => ({
      id: e.uid || `entry-${idx}`,
      displayName: e.title,
      keys: [...e.keys],
      text: e.content,
      enabled: Boolean(e.enabled),
      forceActivation: Boolean(e.constant),
      keyRelative: false,
      nonStoryActivatable: Boolean(e.excludeRecursion),
      searchRange: e.scanDepth ? e.scanDepth * 250 : 1000,
      contextConfig: {
        prefix: '',
        suffix: '\n',
        tokenBudget: Math.max(128, e.tokens || 128),
        reservedTokens: 0,
        budgetPriority: Number(e.order ?? 400),
        trimDirection: 'trimBottom',
        insertionType: 'newline',
        maximumTrimType: 'sentence',
        insertionPosition: -1,
      },
    })),
    categories: [],
    settings: { orderByKeyLocations: false },
  };
}

/**
 * Convert normalized lorebook IR to AI Dungeon Story Cards JSON array.
 * @param {{ entries: Array<object> }} ir
 */
export function toAiDungeon(ir) {
  return ir.entries
    .filter((e) => e.enabled !== false)
    .map((e) => ({
      type: normalizeAiDungeonType(e.category),
      title: e.title,
      keys: e.keys.join(', '),
      value: e.content,
      description: e.constant ? 'Always-active world lore (converted from constant entry).' : '',
    }));
}

function normalizeAiDungeonType(category) {
  const c = String(category || '').toLowerCase();
  if (['character', 'location', 'faction', 'item', 'class', 'race'].includes(c)) return c;
  return 'custom';
}
