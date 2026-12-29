import { CustomSelect } from './CustomSelect';

interface SeasonSelectorProps {
  year: number;
  seasons?: number[];
  onChange: (year: number) => void;
  idPrefix?: string;
  disabled?: boolean;
}

export function SeasonSelector({
  year,
  seasons,
  onChange,
  idPrefix = 'season',
  disabled = false,
}: SeasonSelectorProps) {
  const options = seasons && seasons.length > 0 ? seasons : [year];

  return (
    <div className="field season-field">
      <div className="season-control">
        <CustomSelect
          id={`${idPrefix}-year-select`}
          value={String(year)}
          options={options.map((y) => ({ value: String(y), label: String(y) }))}
          onChange={(val) => onChange(Number(val))}
          disabled={disabled}
          ariaLabel="Season"
        />
      </div>
    </div>
  );
}
