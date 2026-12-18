import React, { useEffect, useRef, useState } from 'react';

// Modal dialog with a symmetric, interruptible enter/exit (CSS transitions run from the live value).
// Originates from the control that opened it (transform-origin) and materializes (blur + scale together).
// `open` drives it; children are kept while the exit plays so content does not vanish mid-animation.
export default function Dialog({ open, onClose, labelledBy, children }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const last = useRef(children);
  const origin = useRef(null);
  const opener = useRef(null);
  const box = useRef(null);
  if (open) last.current = children;

  useEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      const r = opener.current?.getBoundingClientRect?.();
      origin.current = r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      setMounted(true);
      const id = requestAnimationFrame(() => {
        const el = box.current;
        if (el && origin.current) {
          const b = el.getBoundingClientRect();
          el.style.transformOrigin = `${origin.current.x - b.left}px ${origin.current.y - b.top}px`;
        }
        requestAnimationFrame(() => setShown(true));
      });
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const t = setTimeout(() => { setMounted(false); opener.current?.focus?.({ preventScroll: true }); }, 280);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (shown && open) box.current?.querySelector('button:not(:disabled), textarea, input, select')?.focus({ preventScroll: true });
  }, [shown, open]);

  if (!mounted) return null;
  const dismiss = () => onClose?.();
  return (
    <div className="modal-backdrop" data-state={shown && open ? 'open' : 'closed'}
      onMouseDown={(e) => { if (e.target === e.currentTarget && onClose) dismiss(); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && onClose) dismiss();
        if (e.key === 'Tab') { // keep focus inside the dialog
          const f = box.current.querySelectorAll('button:not(:disabled), [href], input, select, textarea');
          if (!f.length) return;
          const first = f[0]; const lastEl = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus(); }
          else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
        }
      }}>
      <div className="dialog" ref={box} role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
        {last.current}
      </div>
    </div>
  );
}
