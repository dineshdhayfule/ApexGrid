export type TrackDirection = 'Clockwise' | 'Counter-Clockwise';

export interface CircuitMetaEntry {
  pitLossSec: number;
  direction: TrackDirection;
  elevationM: number | null;
}

export const DEFAULT_PIT_LOSS_SEC = 22.0;

export const CIRCUIT_META: Record<string, CircuitMetaEntry> = {
  australia: { pitLossSec: 20.5, direction: 'Clockwise', elevationM: 4 },
  china: { pitLossSec: 23.0, direction: 'Clockwise', elevationM: 12 },
  japan: { pitLossSec: 22.5, direction: 'Clockwise', elevationM: 40 },
  miami: { pitLossSec: 20.5, direction: 'Counter-Clockwise', elevationM: 4 },
  canada: { pitLossSec: 18.5, direction: 'Clockwise', elevationM: 5 },
  monaco: { pitLossSec: 24.5, direction: 'Clockwise', elevationM: 42 },
  barcelona: { pitLossSec: 22.0, direction: 'Clockwise', elevationM: 30 },
  austria: { pitLossSec: 20.0, direction: 'Clockwise', elevationM: 65 },
  silverstone: { pitLossSec: 20.0, direction: 'Clockwise', elevationM: 11 },
  spa: { pitLossSec: 22.0, direction: 'Clockwise', elevationM: 102 },
  hungary: { pitLossSec: 21.0, direction: 'Clockwise', elevationM: 35 },
  zandvoort: { pitLossSec: 21.5, direction: 'Clockwise', elevationM: 15 },
  monza: { pitLossSec: 24.0, direction: 'Clockwise', elevationM: 13 },
  madrid: { pitLossSec: 22.0, direction: 'Clockwise', elevationM: null },
  baku: { pitLossSec: 21.0, direction: 'Counter-Clockwise', elevationM: 27 },
  bahrain: { pitLossSec: 23.0, direction: 'Clockwise', elevationM: 17 },
  sepang: { pitLossSec: 22.5, direction: 'Clockwise', elevationM: 24 },
  singapore: { pitLossSec: 28.0, direction: 'Counter-Clockwise', elevationM: 5 },
  austin: { pitLossSec: 20.5, direction: 'Counter-Clockwise', elevationM: 41 },
  mexico: { pitLossSec: 22.0, direction: 'Clockwise', elevationM: 3 },
  sao_paulo: { pitLossSec: 21.5, direction: 'Counter-Clockwise', elevationM: 43 },
  las_vegas: { pitLossSec: 20.5, direction: 'Counter-Clockwise', elevationM: 3 },
  qatar: { pitLossSec: 24.0, direction: 'Clockwise', elevationM: 5 },
  abu_dhabi: { pitLossSec: 21.5, direction: 'Counter-Clockwise', elevationM: 11 },
  jeddah: { pitLossSec: 20.5, direction: 'Counter-Clockwise', elevationM: 5 },
  imola: { pitLossSec: 25.0, direction: 'Counter-Clockwise', elevationM: 34 },
  le_castellet: { pitLossSec: 21.0, direction: 'Clockwise', elevationM: 432 },
  styria: { pitLossSec: 20.0, direction: 'Clockwise', elevationM: 65 },
  portimao: { pitLossSec: 21.0, direction: 'Clockwise', elevationM: 28 },
  sochi: { pitLossSec: 22.0, direction: 'Clockwise', elevationM: 8 },
  istanbul: { pitLossSec: 21.5, direction: 'Counter-Clockwise', elevationM: 39 },
};

export function getCircuitMeta(trackKey: string): CircuitMetaEntry | null {
  return CIRCUIT_META[trackKey.toLowerCase()] ?? null;
}
