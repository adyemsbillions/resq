/**
 * Fuzzy matching for spoken trigger phrases.
 *
 * The recognizer rarely hears a made-up word like "resq" the way it's spelled.
 * It comes back as "rescue", "risk", "res q", "rest" — and the old matcher
 * required an exact substring, so every one of those was a miss. This scores
 * how close the transcript is to the phrase instead, so near-misses still fire.
 *
 * Two ideas carry most of the weight:
 *
 *  - Sound-alike folding. Each word is reduced to a consonant skeleton with
 *    common English spelling-to-sound rules applied, so "resq", "rescue" and
 *    "reskew" all become "rsk". Spelling differences stop mattering; the
 *    shape of the sound is what's compared.
 *
 *  - A sliding window. The phrase is compared against every run of words in
 *    the transcript — and against runs one word longer or shorter, joined
 *    together — so extra words around it ("please help me resq now") and the
 *    recognizer splitting or merging words ("res q" vs "resq") both still line
 *    up.
 *
 * Everything here is pure and synchronous: no platform APIs, so it can be
 * tested directly.
 */

export type Sensitivity = 'strict' | 'balanced' | 'sensitive';

/** Minimum score (0–1) for a phrase to count as heard, per sensitivity level. */
const THRESHOLDS: Record<Sensitivity, number> = {
  strict: 0.9,
  balanced: 0.8,
  sensitive: 0.7,
};

/**
 * Extra margin the SOS phrase must clear on top of the level threshold.
 *
 * A false recording costs nothing — it just saves some audio. A false SOS
 * texts your emergency contacts that you are in danger. Holding the SOS phrase
 * to a slightly higher bar keeps the whole system sensitive without making
 * accidental alerts easy.
 */
export const SOS_MARGIN = 0.05;

export function thresholdFor(sensitivity: Sensitivity, kind: 'sos' | 'record' | 'stop'): number {
  const base = THRESHOLDS[sensitivity] ?? THRESHOLDS.balanced;
  return Math.min(0.97, kind === 'sos' ? base + SOS_MARGIN : base);
}

export function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Reduce a word to the rough shape of its sound: keep the first letter, fold
 * spellings that sound alike, then drop vowels and doubled letters.
 *   resq -> rsk    rescue -> rsk    reskew -> rsk    help -> hlp
 */
export function skeleton(word: string): string {
  let w = word.toLowerCase();
  if (!w) return '';
  w = w
    .replace(/ph/g, 'f')
    .replace(/gh/g, 'g')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/w(?=[aeiou])/g, 'w')
    .replace(/[wy]$/g, '');
  const first = w[0];
  const rest = w.slice(1).replace(/[aeiouhwy]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

/** Classic edit distance. Phrases are short, so the O(n·m) table is fine. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[b.length];
}

function ratio(a: string, b: string): number {
  const longest = Math.max(a.length, b.length);
  return longest === 0 ? 1 : 1 - editDistance(a, b) / longest;
}

/**
 * How alike two words are: the better of their spelling and their sound.
 *
 * The sound comparison is discounted when the words differ a lot in length.
 * Folding throws away vowels, so a long word can collapse onto a short one it
 * sounds nothing like: "research" folds to "rsrk", one letter off "resq"'s
 * "rsk". Real mishearings of a word stay close to its length — "rescue",
 * "risk", "rest" — so a big length gap is strong evidence it's a different
 * word, and the sound match shouldn't get to paper over that.
 */
export function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const sa = stem(a);
  const sb = stem(b);
  if (sa === sb) return 1;
  const spelling = Math.max(ratio(a, b), ratio(sa, sb));
  let sound = ratio(skeleton(sa), skeleton(sb));
  const lengthGap = Math.max(sa.length, sb.length) / Math.max(1, Math.min(sa.length, sb.length));
  if (lengthGap > 1.5) sound *= 1.5 / lengthGap;
  return Math.max(spelling, sound);
}

/**
 * The weakest word in a word-by-word alignment must clear this on its own.
 *
 * Averaging alone let common words carry a phrase: "help" and "me" matching
 * perfectly lifted "help me research" to 0.92 against "help me resq", even
 * though the one word that makes the phrase distinctive didn't match. Every
 * word has to hold up, not just the average.
 */
const WORD_FLOOR = 0.65;

/**
 * The distinctive word in a phrase — "resq" in "help me resq" — has to match
 * much more closely than the everyday words around it.
 *
 * "help me" is something people say constantly; the part that makes it a
 * trigger is the word nobody says by accident. If that word only needs a loose
 * match, then "help me reach" and "help me rest my legs" both read as a call
 * for help, and your contacts get told you're in danger. This holds the
 * distinctive word to a close match while letting the common words be heard
 * loosely, which is what keeps the detector sensitive without crying wolf.
 */
const ANCHOR_FLOOR = 0.8;

/** Everyday words. Any phrase word not in here is treated as distinctive. */
const COMMON_WORDS = new Set([
  'a', 'an', 'the', 'i', 'me', 'my', 'you', 'we', 'us', 'it', 'is', 'am', 'are', 'be',
  'to', 'of', 'in', 'on', 'at', 'for', 'and', 'or', 'now', 'please', 'hey', 'ok', 'okay',
  'help', 'start', 'stop', 'begin', 'end', 'record', 'recording', 'call', 'send', 'go',
]);

function isAnchor(word: string): boolean {
  return !COMMON_WORDS.has(word) && !COMMON_WORDS.has(stem(word));
}

function floorFor(word: string): number {
  return isAnchor(word) ? ANCHOR_FLOOR : WORD_FLOOR;
}

/**
 * Strip the common English endings so inflected forms line up: the recognizer
 * often hears "stopped" or "started" for "stop" and "start".
 */
function stem(word: string): string {
  let w = word;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  // stopp -> stop: undo the doubled consonant English adds before a suffix.
  return w.replace(/([^aeiou])\1$/, '$1');
}

/**
 * Every word of the phrase has to turn up somewhere in the window, at least
 * roughly. Without this the joined comparison could match with a whole word
 * missing: "start the recording" scored 0.75 against "resq start recording",
 * because once everything is squashed into one string, the "rsk" that makes
 * the phrase yours is just 3 characters out of 13. It's the one word that
 * matters most, and it was the easiest to lose.
 */
const WORD_COVERAGE = 0.55;

function coversEveryWord(phraseWords: string[], windowWords: string[]): boolean {
  // Also consider adjacent pairs joined, so a word the recognizer split in
  // two ("res" + "q") can still cover the single phrase word ("resq").
  const pool = [...windowWords];
  for (let i = 0; i + 1 < windowWords.length; i += 1) pool.push(windowWords[i] + windowWords[i + 1]);

  // The distinctive word still needs a close match here — coverage is only
  // loosened for the everyday words around it.
  return phraseWords.every((pw) => {
    const needed = isAnchor(pw) ? ANCHOR_FLOOR : WORD_COVERAGE;
    return pool.some((w) => wordSimilarity(pw, w) >= needed);
  });
}

/**
 * Score (0–1) for how well `phrase` appears somewhere in `transcript`.
 */
export function phraseScore(phrase: string, transcript: string): number {
  const p = words(phrase);
  const t = words(transcript);
  if (!p.length || !t.length) return 0;

  const phraseJoined = skeleton(p.join(''));
  let best = 0;

  for (const size of [p.length - 1, p.length, p.length + 1]) {
    if (size < 1 || size > t.length) continue;
    for (let start = 0; start + size <= t.length; start += 1) {
      const win = t.slice(start, start + size);

      if (size === p.length) {
        // Word-by-word. When the counts line up this is the authoritative
        // comparison, and every word has to pass on its own merits.
        let total = 0;
        let everyWordHolds = true;
        for (let i = 0; i < p.length; i += 1) {
          const s = wordSimilarity(p[i], win[i]);
          total += s;
          if (s < floorFor(p[i])) everyWordHolds = false;
        }
        if (everyWordHolds) best = Math.max(best, total / p.length);
      } else if (coversEveryWord(p, win)) {
        // Counts differ — the recognizer split, merged, dropped or added a
        // word ("res q" for "resq"). Compare as one continuous sound instead.
        // Only used here, never when counts match: squashing words together
        // throws away where the boundaries fall, which is exactly the
        // information that tells "help me research" apart from the phrase.
        const joined = ratio(phraseJoined, skeleton(win.join('')));
        best = Math.max(best, joined * 0.92);
      }

      if (best >= 1) return 1;
    }
  }

  return best;
}

export interface PhraseCandidate<K extends string> {
  key: K;
  phrase: string;
  threshold: number;
}

export interface PhraseMatch<K extends string> {
  key: K;
  score: number;
}

/**
 * Which phrase, if any, the transcript matched.
 *
 * Picks the single best-scoring phrase across every transcript alternative,
 * rather than the first one to clear its threshold. That matters because the
 * phrases resemble each other: "resq stop recording" scores respectably
 * against "resq start recording" too, and only the higher score is the one
 * the person actually said.
 */
export function bestMatch<K extends string>(
  transcripts: string[],
  candidates: PhraseCandidate<K>[],
): PhraseMatch<K> | null {
  let winner: PhraseMatch<K> | null = null;

  for (const candidate of candidates) {
    if (!words(candidate.phrase).length) continue;

    let score = 0;
    for (const t of transcripts) score = Math.max(score, phraseScore(candidate.phrase, t));

    // A one-short-word phrase fuzzed this loosely would fire on half the
    // things you say, so it has to be near-exact whatever the setting.
    const flimsy = words(candidate.phrase).length < 2 || candidate.phrase.replace(/\s/g, '').length < 5;
    const needed = flimsy ? Math.max(candidate.threshold, 0.95) : candidate.threshold;

    if (score >= needed && (!winner || score > winner.score)) {
      winner = { key: candidate.key, score };
    }
  }

  return winner;
}

/** Distinct words across every phrase, fed to the recognizer as hints. */
export function recognitionHints(phrases: string[]): string[] {
  const hints = new Set<string>();
  for (const phrase of phrases) {
    const trimmed = phrase.trim();
    if (trimmed) hints.add(trimmed.toLowerCase());
    for (const w of words(phrase)) hints.add(w);
  }
  return [...hints];
}
