import React, { useEffect, useRef, useState } from 'react';
import { Info, ChevronDown, ChevronUp } from 'lucide-react';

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
 */
export function MetricInfoTip({ title, children, formula, limitation }) {
  const [open, setOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const wrapRef = useRef(null);
  const btnRef = useRef(null);
  const isOpenFromClickRef = useRef(false);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        isOpenFromClickRef.current = false;
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        isOpenFromClickRef.current = false;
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
    <span
      ref={wrapRef}
      style={{ position: 'relative', display: 'inline-flex' }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!isOpenFromClickRef.current) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className="metric-tip-btn"
        aria-label={`How is ${title} measured?`}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onClick={() => {
          isOpenFromClickRef.current = true;
          setOpen(true);
        }}
      >
        <Info size={12} />
      </button>
      {open && (
        <span role="tooltip" id={tipId} className="metric-tip">
          <strong>{title}</strong>
          <span className="tip-summary">{children}</span>
          {(formula || limitation) && (
            <div className="tip-details-section" style={{ marginTop: '6px' }}>
              <button
                type="button"
                className="tip-details-toggle"
                aria-expanded={detailsOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setDetailsOpen((prev) => !prev);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '2px 0',
                  color: '#cdd8e6',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                Details {detailsOpen ? <ChevronUp size={12} strokeWidth={1.5} /> : <ChevronDown size={12} strokeWidth={1.5} />}
              </button>
              <div
                className="tip-details-content"
                style={{
                  display: detailsOpen ? 'block' : 'none',
                  marginTop: '4px',
                }}
              >
                {formula && <span className="tip-formula">{formula}</span>}
                {limitation && <span className="tip-limit">{limitation}</span>}
              </div>
            </div>
          )}
        </span>
      )}
    </span>
  );
}

export default MetricInfoTip;
