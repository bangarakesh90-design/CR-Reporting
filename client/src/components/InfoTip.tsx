import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  /** Short name of the widget, used for the accessible label. */
  label: string;
  /** What the number or chart means, in plain language. */
  meaning: string;
  /** What leadership can do with it (optional). */
  action?: string;
  /** Extra plain-language lines, e.g. how a colour or abbreviation is read. */
  notes?: string[];
  className?: string;
}

const WIDTH = 320;
const GAP = 8;

// A small "i" button that opens a plain-language explanation. The popover is drawn in a portal with fixed
// positioning so it is never clipped by cards or scrolling tables.
export default function InfoTip({ label, meaning, action, notes, className }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const id = useId();

  const place = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const popHeight = popRef.current?.offsetHeight ?? 180;
    const left = Math.min(Math.max(8, rect.right - WIDTH), window.innerWidth - WIDTH - 8);
    const below = rect.bottom + GAP;
    const top = below + popHeight > window.innerHeight - 8 ? Math.max(8, rect.top - GAP - popHeight) : below;
    setPos({ left, top });
  }, []);

  useLayoutEffect(() => { if (open) place(); }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    const onMove = () => place();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
        className={`inline-flex items-center justify-center align-middle ${className || ''}`}
        style={{ width: 20, height: 20, color: open ? 'var(--interactive)' : '#6f6f6f', background: 'transparent', border: 'none', cursor: 'pointer' }}
      >
        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: 18 }}>info</span>
      </button>
      {open && createPortal(
        <div
          ref={popRef}
          id={id}
          role="dialog"
          aria-label={label}
          className="p-4 text-left"
          style={{
            position: 'fixed', zIndex: 1000, width: WIDTH, maxWidth: 'calc(100vw - 16px)',
            left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden',
            background: '#161616', color: '#f4f4f4', boxShadow: '0 4px 16px rgba(0,0,0,0.3)', fontSize: 13, lineHeight: 1.45, fontWeight: 400,
            textTransform: 'none', letterSpacing: 'normal',
          }}
        >
          <p className="font-semibold mb-1" style={{ color: '#ffffff' }}>{label}</p>
          <p>{meaning}</p>
          {notes?.map(note => <p key={note} className="mt-1.5" style={{ color: '#c6c6c6' }}>{note}</p>)}
          {action && (
            <p className="mt-2 pt-2" style={{ borderTop: '1px solid #393939' }}>
              <strong style={{ color: '#78a9ff' }}>What to do: </strong>{action}
            </p>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
