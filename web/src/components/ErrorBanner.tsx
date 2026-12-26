import { RotateCcw } from 'lucide-react';

export interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorBanner({
  message,
  onRetry,
  retryLabel = 'RETRY',
  className = '',
}: ErrorBannerProps) {
  return (
    <div className={`error-box error-box-inline${className ? ` ${className}` : ''}`} role="alert">
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="export-btn error-retry-btn" onClick={onRetry}>
          <RotateCcw size={12} aria-hidden="true" />
          <span>{retryLabel}</span>
        </button>
      )}
    </div>
  );
}
