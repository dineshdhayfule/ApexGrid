// Constructor stripe palette
const TEAM_COLORS: Record<string, string> = {
  'red bull racing': '#3B82F6',
  'red bull': '#3B82F6',
  mercedes: '#27F4D2',
  ferrari: '#FF2A3A',
  mclaren: '#FF8000',
  'aston martin': '#229971',
  alpine: '#0093CC',
  williams: '#64C4FF',
  'racing bulls': '#7FA6FF',
  rb: '#7FA6FF',
  'haas f1 team': '#9CA3AF',
  haas: '#9CA3AF',
  audi: '#F0F0F5',
  sauber: '#52E252',
  'kick sauber': '#52E252',
  cadillac: '#D4AF37',
};

export function getTeamColor(teamName: string | undefined | null): string {
  if (!teamName) return '#8a8a93';
  const key = teamName.trim().toLowerCase();
  if (TEAM_COLORS[key]) return TEAM_COLORS[key];
  for (const [pattern, color] of Object.entries(TEAM_COLORS)) {
    if (key.includes(pattern)) return color;
  }
  return '#8a8a93';
}
