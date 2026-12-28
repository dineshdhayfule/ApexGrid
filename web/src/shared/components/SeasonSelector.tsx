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
    <div className="field">
      {/* <label id={`${idPrefix}-year-label`} htmlFor={`${idPrefix}-year-group`}>Season</label> */}
      <div className="season-control">
        <div
          id={`${idPrefix}-year-group`}
          className="pill-group"
          role="group"
          aria-labelledby={`${idPrefix}-year-label`}
        >
          {options.map((y) => (
            <button
              key={y}
              type="button"
              disabled={disabled}
              className={`pill-btn ${year === y ? 'active' : ''}`}
              aria-pressed={year === y}
              onClick={() => onChange(y)}
            >
              {y}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
