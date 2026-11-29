import React, { useState, useEffect } from 'react';

/**
 * Number input that keeps a string draft while typing and clamps ONLY on blur / Enter (B3).
 */
export default function DraftNumberInput({
  id,
  value,
  onCommit,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  step = 1,
  className = '',
  ariaLabel
}) {
  const [draft, setDraft] = useState(String(value ?? ''));

  useEffect(() => {
    setDraft(String(value ?? ''));
  }, [value]);

  const commit = () => {
    const parsed = Number(draft.replace(/,/g, '').trim());
    if (draft.trim() === '' || Number.isNaN(parsed)) {
      setDraft(String(value ?? min));
      return;
    }
    const clamped = Math.min(max, Math.max(min, parsed));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      value={draft}
      aria-label={ariaLabel}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      data-step={step}
      className={className}
    />
  );
}
