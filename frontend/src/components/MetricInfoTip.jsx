import React, { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';

/**
 * MetricInfoTip — a small information icon next to a metric title that
 * reveals an accessible tooltip describing what the metric measures, the
 * ACTUAL implemented calculation (derived from the backend source), its
 * sampling/denominator, the meaning of its confidence value, and known
 * limitations.
 *
 * Accessibility: the trigger is a real <button> with aria-describedby wired
 * to the tooltip, so keyboard focus shows the same content as hover; Escape
 * dismisses; touch activation toggles the popover.
 *
 * The `formula` and `limitation` strings passed in must come from the real
 * implementation — never invent them.
 */
export function MetricInfoTip({ title, children, formula, limitation }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  // Distinguishes hover-open from click/keyboard-toggle: while the pointer
  // is over the trigger, clicking must not immediately re-close the tooltip
  // (mouseenter opens, then click would toggle it shut).
  const hoverRef = useRef(false);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const tipId = `tip-${React.useId().replace(/:/g, '')}`;

  return (
    <span ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        ref={btnRef}
        type="button"
        className="metric-tip-btn"
        aria-label={`How is ${title} measured?`}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onClick={() => {
          // Hover already opened it — a click (mouse or keyboard activation
          // while hovering) keeps it open; otherwise toggle (touch/keyboard).
          if (hoverRef.current) {
            setOpen(true);
          } else {
            setOpen((o) => !o);
          }
        }}
        onMouseEnter={() => { hoverRef.current = true; setOpen(true); }}
        onMouseLeave={() => { hoverRef.current = false; setOpen(false); }}
      >
        <Info size={12} />
      </button>
      {open && (
        <span role="tooltip" id={tipId} className="metric-tip">
          <strong>{title}</strong>
          {children}
          {formula && <span className="tip-formula">{formula}</span>}
          {limitation && <span className="tip-limit">{limitation}</span>}
        </span>
      )}
    </span>
  );
}

export default MetricInfoTip;
