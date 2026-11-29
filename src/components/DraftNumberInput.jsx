import React, { useState, useEffect } from 'react';

// Plain decimal numbers only — rejects hex (0x1F), exponent (1e3), Infinity and other Number() quirks.
const NUMERIC_PATTERN = /^-?(\d+\.?\d*|\.\d+)$/;

/**
 * Parse a user-typed draft into a clamped number, or null if it is not a plain number.
 * Integers are enforced unless allowDecimal is set (rounded to 2 dp).
 */
export function parseDraftNumber(draft, { min, max, allowDecimal }) {
  const cleaned = String(draft ?? '').replace(/,/g, '').trim();
  if (cleaned === '' || !NUMERIC_PATTERN.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  const rounded = allowDecimal ? Math.round(parsed * 100) / 100 : Math.round(parsed);
  return Math.min(max, Math.max(min, rounded));
}

/**
 * Number input that keeps a string draft while typing and clamps ONLY on blur / Enter (B3).
 */
export default function DraftNumberInput({
  id,
  value,
  onCommit,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  allowDecimal = false,
  className = '',
  ariaLabel
}) {
  const [draft, setDraft] = useState(String(value ?? ''));

  useEffect(() => {
    setDraft(String(value ?? ''));
  }, [value]);

  const commit = () => {
    const next = parseDraftNumber(draft, { min, max, allowDecimal });
    if (next === null) {
      setDraft(String(value ?? min));
      return;
    }
    setDraft(String(next));
    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <input
      id={id}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={draft}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
}
