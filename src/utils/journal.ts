import type { JournalEntry, PlayerProfile } from '../types/game';
import { CHECKPOINTS_DATA } from '../data/birdsData';

export type EntryCategory = 'mindar' | 'field' | 'ai' | 'station';
export type JournalRecord = Omit<JournalEntry, 'timestamp'> & { timestamp?: number };
export function getEntryCategory(entry: JournalRecord): EntryCategory {
  if (entry.source === 'mindar-signal') return 'mindar';
  if (entry.source === 'station-activity') return 'station';
  if (entry.source === 'ai-identification') return 'ai';
  if (!entry.source && (entry.notes?.startsWith('Foto Perfecta XR') || entry.stars !== undefined)) return 'ai';
  return 'field';
}
export const isWelcomeSeed = (entry: JournalRecord): boolean => entry.id === 'j_init';
export const countsTowardDetailBadge = (entry: JournalRecord): boolean => getEntryCategory(entry) === 'field' && !isWelcomeSeed(entry);
export const isRealObservation = (entry: JournalRecord): boolean => ['field', 'ai'].includes(getEntryCategory(entry)) && !isWelcomeSeed(entry);
export const hasPhotoEvidence = (entry: JournalRecord): boolean => getEntryCategory(entry) === 'field' && !!entry.photoId && entry.photoKind === 'user';
export function filterJournal<T extends JournalRecord>(entries: T[], filter: 'all' | EntryCategory | 'photos', order: 'newest' | 'oldest'): T[] {
  return entries.filter(e => filter === 'all' || (filter === 'photos' ? !!e.photoId : getEntryCategory(e) === filter))
    .sort((a, b) => (order === 'newest' ? -1 : 1) * ((a.timestamp ?? 0) - (b.timestamp ?? 0)));
}
export function deriveStationEntries(profile: PlayerProfile): (Omit<JournalEntry, 'timestamp'> & { timestamp: undefined })[] {
  return profile.completedCheckpoints.filter(id => !profile.fieldJournal.some(e => e.source === 'station-activity' && e.stationId === id))
    .map(id => ({ id: `station-${id}`, source: 'station-activity', stationId: id,
      birdName: CHECKPOINTS_DATA.find(s => s.id === id)?.name || `Estación ${id}`, scientificName: '',
      trailName: '', notes: 'Actividad de estación completada', timestamp: undefined }));
}

export function buildScientificReportText(profile: PlayerProfile, exportedAt = new Date()): string {
  const entries = [...profile.fieldJournal.filter(entry => !isWelcomeSeed(entry)), ...deriveStationEntries(profile)];
  const missing = 'Sin registrar';
  const labels: Record<EntryCategory, string> = {
    field: 'Observación de campo declarada',
    ai: 'Identificación sugerida por IA · no confirmada',
    station: 'Actividad de estación · no es un avistamiento',
    mindar: 'Descubrimiento mediante señal MindAR · no es un avistamiento'
  };
  return [
    'SEÑAL NATIVA: AVES EN ACCIÓN',
    'PARQUE BOTÁNICO MUNICIPAL "BARÓN CARLOS MARÍA SCHUEL"',
    'Reserva Natural Urbana · Selva Montana de las Yungas (1334-1463 msnm)',
    `Explorador/a: ${profile.name} (${profile.avatarName})`,
    `Ave Compañera: ${profile.favoriteBird}`,
    `Nivel: ${profile.level} | Experiencia: ${profile.xp} XP`,
    `Puntos de Control Validados: ${profile.completedCheckpoints.length}/${CHECKPOINTS_DATA.length}`,
    `Fecha de Exportación: ${exportedAt.toLocaleString()}`,
    '',
    `DIARIO DE CAMPO CIENTÍFICO (MÉTODO DE 4 TOQUES) - Total: ${entries.length}`,
    ...entries.flatMap((entry, index) => {
      const category = getEntryCategory(entry);
      const date = new Date(entry.timestamp ?? NaN);
      return [
        '',
        `#${index + 1} - ${entry.birdName || missing}${entry.scientificName ? ` (${entry.scientificName})` : ''}`,
        `   Tipo: ${labels[category]}`,
        `   Fecha/Hora: ${Number.isFinite(date.getTime()) ? date.toLocaleString() : missing}`,
        `   Punto del Sendero: ${entry.trailName || missing}`,
        ...(category === 'field' || category === 'ai' ? [
          `   1. Comportamiento: ${entry.behavior || missing}`,
          `   2. Cantidad: ${entry.count || missing}`,
          `   3. Estrato: ${entry.stratum || missing}`,
          `   4. Clima: ${entry.weather || missing}`
        ] : []),
        `   Notas: ${entry.notes || missing}`
      ];
    })
  ].join('\n');
}
