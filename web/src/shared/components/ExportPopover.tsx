import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { prefersReducedMotionNow } from '../hooks/useReducedMotion';

const MOBILE_BREAKPOINT_PX = 768;
const POPOVER_WIDTH_PX = 286;
const VIEWPORT_MARGIN_PX = 12;
const TRIGGER_GAP_PX = 6;

interface ExportPopoverProps {
  open: boolean;
  onClose: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  ariaLabel: string;
  children: ReactNode;
}

interface DesktopCoords {
  top: number;
  left: number;
}

/**
 * Portal-backed popover that renders as a viewport-locked bottom sheet on mobile
 * (<= 768px) and anchors to its trigger with viewport clamping on desktop (> 768px).
 */
export function ExportPopover({
  open,
  onClose,
  triggerRef,
  ariaLabel,
  children,
}: ExportPopoverProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= MOBILE_BREAKPOINT_PX : false,
  );
  const [coords, setCoords] = useState<DesktopCoords>({ top: 0, left: 0 });
  const [rendered, setRendered] = useState<boolean>(open);
  const [closing, setClosing] = useState<boolean>(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (open) {
      setClosing(false);
      setRendered(true);
      return;
    }
    if (!rendered) return;
    if (prefersReducedMotionNow()) {
      setClosing(false);
      setRendered(false);
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
      closeTimerRef.current = null;
    }, isMobile ? 200 : 180);
  }, [open, isMobile, rendered]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT_PX}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useLayoutEffect(() => {
    if (!open || isMobile) return;

    const positionPopover = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const popWidth = dialogRef.current?.offsetWidth || POPOVER_WIDTH_PX;
      const popHeight = dialogRef.current?.offsetHeight || 280;

      const maxLeft = Math.max(VIEWPORT_MARGIN_PX, window.innerWidth - popWidth - VIEWPORT_MARGIN_PX);
      const desiredLeft = rect.right - popWidth;
      const left = Math.min(Math.max(desiredLeft, VIEWPORT_MARGIN_PX), maxLeft);

      const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_MARGIN_PX;
      const spaceAbove = rect.top - VIEWPORT_MARGIN_PX;
      const openAbove = spaceBelow < popHeight + TRIGGER_GAP_PX && spaceAbove > spaceBelow;

      const rawTop = openAbove
        ? rect.top - popHeight - TRIGGER_GAP_PX
        : rect.bottom + TRIGGER_GAP_PX;
      const maxTop = Math.max(VIEWPORT_MARGIN_PX, window.innerHeight - popHeight - VIEWPORT_MARGIN_PX);
      const top = Math.min(Math.max(rawTop, VIEWPORT_MARGIN_PX), maxTop);

      setCoords({ top, left });
    };

    positionPopover();
    window.addEventListener('resize', positionPopover);
    window.addEventListener('scroll', positionPopover, true);
    return () => {
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
    };
  }, [open, isMobile, triggerRef]);

  useEffect(() => {
    if (!open || !isMobile) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const dialog = dialogRef.current;
    if (dialog) {
      const focusable = dialog.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      (focusable ?? dialog).focus();
    }
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open, isMobile]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'Tab' && isMobile && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (
        e.target instanceof Node &&
        dialogRef.current &&
        !dialogRef.current.contains(e.target) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target)
      ) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open, isMobile, onClose, triggerRef]);

  if (!rendered || typeof document === 'undefined') return null;

  if (isMobile) {
    return createPortal(
      <div
        className={`pred-export-backdrop${closing ? ' closing' : ''}`}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
            triggerRef.current?.focus();
          }
        }}
      >
        <div
          ref={dialogRef}
          className={`pred-export-popover is-mobile-sheet${closing ? ' closing' : ''}`}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          tabIndex={-1}
        >
          {children}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      ref={dialogRef}
      className={`pred-export-popover is-desktop-anchored${closing ? ' closing' : ''}`}
      role="dialog"
      aria-label={ariaLabel}
      style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
    >
      {children}
    </div>,
    document.body,
  );
}
