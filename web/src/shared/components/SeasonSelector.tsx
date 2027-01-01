import { CustomSelect } from './CustomSelect';

interface SeasonSelectorProps {
  year: number;
  seasons?: number[];
  defaultSeason?: number;
  onChange: (year: number) => void;
  idPrefix?: string;
  disabled?: boolean;
}

export function SeasonSelector({
  year,
  seasons,
  defaultSeason,
  onChange,
  idPrefix = 'season',
  disabled = false,
}: SeasonSelectorProps) {
  const options = seasons && seasons.length > 0 ? seasons : [year];
  const currentUtcYear = new Date().getUTCFullYear();
  const latestSeason =
    defaultSeason ?? (options.length > 0 ? Math.max(...options) : null);
  const awaitingYear =
    latestSeason !== null &&
    currentUtcYear > latestSeason &&
    !options.includes(currentUtcYear)
      ? currentUtcYear
      : null;

  return (
    <div className={`field season-field${awaitingYear !== null ? ' has-offseason-badge' : ''}`}>
      <div className="season-control">
        <div className="season-select-wrap">
          <CustomSelect
            id={`${idPrefix}-year-select`}
            value={String(year)}
            options={options.map((y) => ({ value: String(y), label: String(y) }))}
            onChange={(val) => onChange(Number(val))}
            disabled={disabled}
            ariaLabel="Season"
          />
        </div>
        {awaitingYear !== null && (
          <span
            className="badge season-offseason-badge"
            title={`The ${awaitingYear} FIA F1 calendar has not been published yet; showing ${latestSeason}.`}
          >
            Awaiting {awaitingYear} calendar
          </span>
        )}
      </div>
    </div>
  );
}
