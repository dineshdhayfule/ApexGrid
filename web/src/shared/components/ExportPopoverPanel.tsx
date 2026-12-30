import { type ReactNode, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, Download, X } from 'lucide-react';
import { ExportPopover } from './ExportPopover';

export interface ExportPresetOption<T extends string = string> {
  key: T;
  label: string;
  meta: string;
  disabled?: boolean;
}

export type ExportFeedback = 'idle' | 'copied' | 'downloaded' | 'error';

interface ExportPopoverPanelProps<T extends string> {
  triggerDisabled?: boolean;
  triggerTitle?: string;
  ariaLabel?: string;
  presetGroupLabel: string;
  presets: ReadonlyArray<ExportPresetOption<T>>;
  preset: T;
  onPresetChange: (next: T) => void;
  pngFeedback: ExportFeedback;
  csvFeedback: ExportFeedback;
  pngDisabled?: boolean;
  csvDisabled?: boolean;
  onDownloadPng: () => void;
  onCopyPng: () => Promise<boolean | void> | boolean | void;
  onDownloadCsv: () => void;
  onCopyCsv: () => void;
  extraContent?: ReactNode;
}

export function ExportPopoverPanel<T extends string>({
  triggerDisabled = false,
  triggerTitle = 'Open PNG & CSV export options',
  ariaLabel = 'Export PNG and CSV options',
  presetGroupLabel,
  presets,
  preset,
  onPresetChange,
  pngFeedback,
  csvFeedback,
  pngDisabled = false,
  csvDisabled = false,
  onDownloadPng,
  onCopyPng,
  onDownloadCsv,
  onCopyCsv,
  extraContent,
}: ExportPopoverPanelProps<T>) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const isCopied = pngFeedback === 'copied' || csvFeedback === 'copied';
  const isSaved = csvFeedback === 'downloaded';

  return (
    <div className="pred-export-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={`export-btn ${isCopied || isSaved ? 'copied' : ''}`}
        disabled={triggerDisabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        title={triggerTitle}
      >
        {isCopied ? (
          <Check size={11} aria-hidden="true" />
        ) : (
          <Download size={11} aria-hidden="true" />
        )}
        {pngFeedback === 'copied'
          ? 'COPIED PNG'
          : csvFeedback === 'copied'
            ? 'COPIED CSV'
            : isSaved
              ? 'SAVED CSV'
              : 'EXPORT'}
        <ChevronDown size={11} aria-hidden="true" />
      </button>

      <ExportPopover
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        ariaLabel={ariaLabel}
      >
        <div className="pred-export-pop-head">
          <span>Export &amp; Share</span>
          <button
            type="button"
            className="pred-export-close"
            aria-label="Close export menu"
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>

        <div className="pred-export-presets" role="radiogroup" aria-label={presetGroupLabel}>
          {presets.map((opt) => (
            <button
              key={opt.key}
              type="button"
              role="radio"
              aria-checked={preset === opt.key}
              disabled={opt.disabled}
              className={`pred-export-preset${preset === opt.key ? ' active' : ''}`}
              onClick={() => onPresetChange(opt.key)}
            >
              <span className="pred-export-radio" aria-hidden="true" />
              <span className="pred-export-preset-copy">
                <strong>{opt.label}</strong>
                <small>{opt.meta}</small>
              </span>
            </button>
          ))}
        </div>

        {extraContent}

        {pngFeedback === 'error' && (
          <div className="pred-export-err" role="status">
            Image clipboard blocked — use Download PNG.
          </div>
        )}

        <div className="pred-export-actions">
          <button
            type="button"
            className="pred-export-btn-primary"
            disabled={pngDisabled}
            onClick={() => {
              onDownloadPng();
              setOpen(false);
            }}
          >
            <Download size={12} aria-hidden="true" />
            Download PNG
          </button>
          <button
            type="button"
            className="pred-export-btn-secondary"
            disabled={pngDisabled}
            onClick={() => {
              void Promise.resolve(onCopyPng()).then((ok) => {
                if (ok !== false) setOpen(false);
              });
            }}
          >
            <Copy size={12} aria-hidden="true" />
            Copy Image
          </button>
        </div>

        <div className="pred-export-actions">
          <button
            type="button"
            className="pred-export-btn-secondary"
            disabled={csvDisabled}
            onClick={() => {
              onDownloadCsv();
              setOpen(false);
            }}
          >
            <Download size={12} aria-hidden="true" />
            {isSaved ? 'Saved CSV' : 'Download CSV'}
          </button>
          <button
            type="button"
            className="pred-export-btn-secondary"
            disabled={csvDisabled}
            onClick={() => {
              onCopyCsv();
              setOpen(false);
            }}
          >
            {csvFeedback === 'copied' ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
            {csvFeedback === 'copied' ? 'Copied CSV' : 'Copy CSV'}
          </button>
        </div>
      </ExportPopover>
    </div>
  );
}
