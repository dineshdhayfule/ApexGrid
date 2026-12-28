import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface RoundStepperProps {
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  prevLabel?: string;
  nextLabel?: string;
  size?: number;
  className?: string;
  label?: string;
}

export function RoundStepper({
  canPrev,
  canNext,
  onPrev,
  onNext,
  prevLabel = 'Previous round',
  nextLabel = 'Next round',
  size = 14,
  className = '',
  label,
}: RoundStepperProps) {
  return (
    <div className={`round-stepper${className ? ` ${className}` : ''}`} role="group" aria-label={label ?? 'Round navigation'}>
      <button
        type="button"
        className="round-stepper-btn"
        onClick={onPrev}
        disabled={!canPrev}
        aria-label={prevLabel}
        title={prevLabel}
      >
        <ChevronLeft size={size} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="round-stepper-btn"
        onClick={onNext}
        disabled={!canNext}
        aria-label={nextLabel}
        title={nextLabel}
      >
        <ChevronRight size={size} aria-hidden="true" />
      </button>
    </div>
  );
}
