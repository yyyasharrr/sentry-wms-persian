// Shared date formatters (Persian / Jalali calendar, fa-IR locale).
//
// `ship_by_date` / `order_date` arrive as date-only strings ('YYYY-MM-DD').
// `new Date('2026-06-09')` parses as UTC midnight per the ECMAScript spec, so
// `.toLocaleDateString()` in a negative-offset timezone (US Mountain/Pacific)
// renders the PREVIOUS calendar day (e.g. 6/8/2026). For a warehouse in MT/PT
// that makes today's orders look already-late and breaks the picking queue's
// ship-by sort.
//
// The fix is to never build a Date from the date-only string: split the
// 'YYYY-MM-DD' part and rebuild the label directly. Result is
// timezone-independent by construction.
//
// Accepts 'YYYY-MM-DD' or a full ISO timestamp (uses the leading date part).
// Returns the Jalali calendar date in Persian digits (e.g. '۱۴۰۵/۰۳/۱۹'),
// or '' for falsy / malformed input.

const FA = 'fa-IR';

function dateParts(value) {
  if (!value) return null;
  const datePart = String(value).slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return null;
  return { y, m, d };
}

export function formatDateOnly(value) {
  const p = dateParts(value);
  if (!p) return '';
  // Noon UTC keeps the calendar day stable in every timezone.
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d, 12, 0, 0));
  return new Intl.DateTimeFormat(FA, {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC',
  }).format(dt);
}

// Display a date-only or ISO value as a Jalali date. Falls back to the raw
// string when the value cannot be parsed (e.g. already a display label).
export function formatDate(value) {
  if (!value) return '';
  const p = dateParts(value);
  if (!p) return String(value);
  return formatDateOnly(value);
}

// Display a full timestamp as Jalali date + time (fa-IR). For date-only input
// shows just the date.
export function formatDateTime(value) {
  if (!value) return '';
  const s = String(value);
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return formatDate(value);
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s.slice(0, 10)) && s.length <= 10;
  if (isDateOnly) return formatDateOnly(value);
  return new Intl.DateTimeFormat(FA, {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).format(dt);
}

// Time only (fa-IR).
export function formatTime(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return new Intl.DateTimeFormat(FA, { hour: '2-digit', minute: '2-digit' }).format(dt);
}

// Long day label used on charts and headers (e.g. '۱۹ خرداد').
export function formatDayLabel(value, opts = { weekday: 'short', month: 'short', day: 'numeric' }) {
  if (!value) return '';
  let dt;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const p = dateParts(value);
    dt = new Date(Date.UTC(p.y, p.m - 1, p.d, 12));
  } else {
    dt = new Date(value);
  }
  if (Number.isNaN(dt.getTime())) return String(value);
  return new Intl.DateTimeFormat(FA, opts).format(dt);
}

// Short month/day label (e.g. '۱۹ خرداد، ۱۲:۳۴').
export function formatShortDateTime(value) {
  if (!value) return '';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return new Intl.DateTimeFormat(FA, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(dt);
}
