import { formatDriverName } from '../utils/driverNames';

interface DriverNameProps {
  code: string | null | undefined;
  providedFullName?: string | null;
  className?: string;
}

export function DriverName({ code, providedFullName, className }: DriverNameProps) {
  const full = formatDriverName(code, 'full', providedFullName);
  const short = formatDriverName(code, 'short', providedFullName);
  return (
    <span className={className} title={full || undefined}>
      <span className="driver-name-desktop">{full}</span>
      <span className="driver-name-mobile">{short}</span>
    </span>
  );
}
