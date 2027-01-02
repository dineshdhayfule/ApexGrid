import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useReducedMotion } from '../hooks/useReducedMotion';

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function CustomSelect({
  id,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = 'Select…',
  ariaLabel,
  className,
  style,
}: CustomSelectProps) {
  const listboxId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const typeAheadRef = useRef<{ query: string; timer: number | null }>({ query: '', timer: null });
  const [flipUp, setFlipUp] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const reducedMotion = useReducedMotion();

  const openMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setOpen(true);
  };

  const requestClose = useCallback(
    (immediate = false) => {
      if (!open || closing) return;
      if (immediate || reducedMotion) {
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
        setOpen(false);
        setClosing(false);
        return;
      }
      setClosing(true);
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = window.setTimeout(() => {
        setOpen(false);
        setClosing(false);
        closeTimerRef.current = null;
      }, 150);
    },
    [open, closing, reducedMotion],
  );

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
      if (typeAheadRef.current.timer !== null) window.clearTimeout(typeAheadRef.current.timer);
    };
  }, []);

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value],
  );
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      if (rootRef.current && (!(e.target instanceof Node) || !rootRef.current.contains(e.target))) {
        requestClose();
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [open, requestClose]);

  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    setFlipUp(spaceBelow < 240 && spaceAbove > spaceBelow);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const initial = selectedIndex >= 0 ? selectedIndex : options.findIndex((o) => !o.disabled);
    setActiveIndex(initial);
  }, [open, selectedIndex, options]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const commit = (idx: number) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    onChange(opt.value);
    requestClose();
    triggerRef.current?.focus();
  };

  const moveActive = (delta: number) => {
    if (options.length === 0) return;
    let next = activeIndex;
    for (let i = 0; i < options.length; i++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIndex(next);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) openMenu();
      else moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) openMenu();
      else moveActive(-1);
    } else if (e.key === 'Home') {
      if (!open) return;
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === 'End') {
      if (!open) return;
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) openMenu();
      else if (activeIndex >= 0) commit(activeIndex);
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        requestClose();
      }
    } else if (e.key === 'Tab' && open) {
      requestClose(true);
    } else if (
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      /\S/.test(e.key)
    ) {
      e.preventDefault();
      const ta = typeAheadRef.current;
      ta.query = `${ta.query}${e.key.toLowerCase()}`;
      if (ta.timer !== null) window.clearTimeout(ta.timer);
      ta.timer = window.setTimeout(() => {
        ta.query = '';
        ta.timer = null;
      }, 650);

      const startIdx = open ? activeIndex : selectedIndex;
      const len = options.length;
      if (len === 0) return;

      const findMatch = (q: string): number => {
        // When typing a single repeated char or first char, cycle forward
        const offset = q.length === 1 ? 1 : 0;
        for (let i = 0; i < len; i++) {
          const idx = (Math.max(0, startIdx) + offset + i) % len;
          const opt = options[idx];
          if (!opt || opt.disabled) continue;
          const lbl = opt.label.toLowerCase();
          if (lbl.startsWith(q) || (q.length >= 2 && lbl.includes(q))) {
            return idx;
          }
        }
        return -1;
      };

      let matchIdx = findMatch(ta.query);
      if (matchIdx < 0 && ta.query.length > 1) {
        ta.query = e.key.toLowerCase();
        matchIdx = findMatch(ta.query);
      }
      if (matchIdx >= 0) {
        if (!open) {
          onChange(options[matchIdx].value);
        } else {
          setActiveIndex(matchIdx);
        }
      }
    }
  };

  const activeOptionId = open && activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined;

  return (
    <div
      ref={rootRef}
      className={`cselect-root${className ? ` ${className}` : ''}`}
      style={style}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open && !closing}
        aria-controls={listboxId}
        aria-activedescendant={activeOptionId}
        aria-label={ariaLabel}
        disabled={disabled}
        className={`cselect-trigger${open ? ' open' : ''}`}
        onClick={() => {
          if (disabled) return;
          if (open && !closing) requestClose();
          else openMenu();
        }}
        onKeyDown={handleKeyDown}
      >
        <span className={`cselect-label${!selectedOption ? ' placeholder' : ''}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={`cselect-chevron${open ? ' open' : ''}`}
        />
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabel ? undefined : id}
          className={`cselect-menu${flipUp ? ' up' : ''}${closing ? ' closing' : ''}`}
        >
          {options.length === 0 ? (
            <li className="cselect-empty" role="status">{placeholder}</li>
          ) : (
            options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isActive = idx === activeIndex;
              return (
                <li
                  key={`${opt.value}-${idx}`}
                  id={`${listboxId}-opt-${idx}`}
                  data-index={idx}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={opt.disabled || undefined}
                  className={`cselect-option${isSelected ? ' selected' : ''}${isActive ? ' active' : ''}${opt.disabled ? ' disabled' : ''}`}
                  onMouseEnter={() => {
                    if (!opt.disabled) setActiveIndex(idx);
                  }}
                  onMouseDown={(e) => {
                    // Keep focus on trigger without prematurely selecting during touch scroll
                    e.preventDefault();
                  }}
                  onClick={() => {
                    commit(idx);
                  }}
                >
                  {opt.label}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
