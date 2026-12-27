import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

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
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef.current?.focus();
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        dialogRef.current &&
        !dialogRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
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
  }, [open, onClose, triggerRef]);

  if (!open || typeof document === 'undefined') return null;

  if (isMobile) {
    return createPortal(
      <div
        className="pred-export-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
            triggerRef.current?.focus();
          }
        }}
      >
        <div
          ref={dialogRef}
          className="pred-export-popover is-mobile-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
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
      className="pred-export-popover is-desktop-anchored"
      role="dialog"
      aria-label={ariaLabel}
      style={{ top: `${coords.top}px`, left: `${coords.left}px` }}
    >
      {children}
    </div>,
    document.body,
  );
}
