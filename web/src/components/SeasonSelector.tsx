interface SeasonSelectorProps {
  year: number;
  seasons?: number[];
  onChange: (year: number) => void;
  idPrefix?: string;
}

export function SeasonSelector({
  year,
  seasons,
  onChange,
  idPrefix = 'season',
}: SeasonSelectorProps) {
  const options = seasons && seasons.length > 0 ? seasons : [year];

  return (
    <div className="field">
      <label id={`${idPrefix}-year-label`}>Season</label>
      <div className="season-control">
        <div
          className="pill-group"
          role="group"
          aria-labelledby={`${idPrefix}-year-label`}
        >
          {options.map((y) => (
            <button
              key={y}
              type="button"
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
