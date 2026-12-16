// i18n layer for the Persian (fa-IR) admin panel.
//
// The source code keeps the original English strings as translation keys.
// `t(key)` returns the Persian string for `key` (falling back to the key
// itself so an untranslated string is still shown, never blank), and
// `tf(template, ...args)` does the same for template strings whose
// placeholders are written as `{}` (positional, in order) or `{0}`, `{1}`
// (explicit index so a Persian sentence can reorder its arguments).
//
// Translations live in ./i18n.fa.js (single dictionary object). Keep the
// keys byte-identical to the English source strings so the codemod and
// tests can look them up directly.

import { FA } from './i18n.fa.js';

export function T(key) {
  if (key === null || key === undefined) return key;
  const s = String(key);
  const hit = FA[s];
  return hit !== undefined ? hit : s;
}

export function TF(template, ...args) {
  const s = String(template);
  const out = FA[s] !== undefined ? FA[s] : s;
  let auto = 0;
  return out.replace(/\{(\d*)\}/g, (match, idx) => {
    const i = idx === '' ? auto++ : Number(idx);
    const v = args[i];
    return v === undefined || v === null ? match : String(v);
  });
}

// Translate a backend-supplied enum/status token (OPEN, PARTIAL, …) for
// display. Falls back to the raw token so unknown values stay visible.
export function TStatus(status) {
  if (!status) return status;
  const hit = FA[String(status)];
  return hit !== undefined ? hit : status;
}

export const DIRECTION = 'rtl';
export const LOCALE = 'fa-IR';

// Convenience aliases.
export const t = T;
export const tf = TF;
export const tStatus = TStatus;

// Translate a backend-supplied human message / error code for display.
// Returns the input unchanged when no translation is known, so it is safe to
// apply at render time to strings that were already localized client-side.
export function TMsg(message) {
  if (message === null || message === undefined) return message;
  const s = String(message);
  const hit = FA[s];
  return hit !== undefined ? hit : s;
}
