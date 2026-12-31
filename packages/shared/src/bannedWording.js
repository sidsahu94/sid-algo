/**
 * Banned Promotional and Misleading Wording Definitions
 * Enforces Principle P9: No guarantees, ever.
 */

export const BANNED_PATTERNS = [
  /\bguaranteed?\b/i,
  /\bsure[- ]?shot\b/i,
  /\b100% (?:accurate|win|profitable|success)\b/i,
  /\brisk[- ]?free\b/i,
  /\bcan(?:not|'?t) lose\b/i,
  /\bno[- ]?loss\b/i,
  /\bholy grail\b/i,
  /\beasy money\b/i,
  /\bget rich\b/i,
  /\bnever fail\b/i,
  /\bsecret formula\b/i,
  /\bunlimited profit\b/i,
  /\bzero risk\b/i,
  /\bfree money\b/i,
  /\b100% accuracy\b/i
];

/**
 * Scans a string for prohibited promotional, misleading, or pseudo-certain language.
 * @param {string} text 
 * @returns {Array<string>} Array of detected banned phrases
 */
export function scanForBannedWording(text) {
  if (!text || typeof text !== 'string') return [];
  const found = [];
  for (const pattern of BANNED_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      found.push(match[0]);
    }
  }
  return [...new Set(found)];
}

/**
 * Asserts that a text block contains zero banned phrases; throws an error if violations exist.
 * @param {string} text 
 * @param {string} [context=""]
 */
export function assertNoBannedWording(text, context = "") {
  const violations = scanForBannedWording(text);
  if (violations.length > 0) {
    throw new Error(
      `[BannedWordingViolation] Context: ${context || 'General'}. Violations detected: ${violations.join(', ')}`
    );
  }
}