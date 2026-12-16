// Locale-aware test helper.
//
// The admin UI is localized to Persian (see src/i18n.fa.js). Tests were
// written against the original English copy, so this helper expands an
// English query (string or RegExp) into every string that would match it:
// the raw pattern plus any Persian translation whose English key matches.
// Testing Library accepts a RegExp for text/name matchers, so building an
// alternation lets a test keep asserting the English copy while the UI
// renders Persian.
//
//   import { en } from './enText.js';
//   screen.getByText(en('Something went wrong'));
//   screen.getByRole('button', { name: en(/Change password/i) });

import { FA } from '../i18n.fa.js';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function translatesTo(key, re) {
  // key is the English source; re is the test's query applied to it.
  return re.test(key);
}

export function en(query) {
  if (query instanceof RegExp) {
    const hits = Object.keys(FA).filter((k) => translatesTo(k, query));
    if (!hits.length) return query;
    // Template keys ("Print All ({})") have their placeholder filled at
    // render time; turn the placeholder into a wildcard so the Persian
    // branch matches the rendered text.
    const persian = hits.map((k) => esc(FA[k]).replace(/\\\{\\\}/g, '.*?'));
    const parts = [query.source, ...persian];
    return new RegExp(parts.join('|'), query.flags.replace('g', ''));
  }
  const s = String(query);
  const hit = FA[s];
  if (hit === undefined) return query;
  return new RegExp(`^${esc(s)}$|^${esc(hit)}$`);
}

// Same as en() but for text queries that expect a substring match (the
// default Testing Library behavior for string matchers matches exact text,
// so substring tests use RegExp). Use `sub()` to build a substring query
// matching both the English and its Persian translation.
export function sub(query) {
  if (query instanceof RegExp) return en(query);
  const s = String(query);
  const hit = FA[s];
  if (hit === undefined) return query;
  return new RegExp(`${esc(s)}|${esc(hit)}`);
}
