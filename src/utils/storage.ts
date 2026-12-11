import { PlayerProfile, CompanionBirdId, Squad } from '../types/game';
import { INITIAL_MISSIONS, EXPLORER_AVATARS } from '../data/birdsData';
import { isRealObservation } from './journal';
import { MINDAR_INITIAL_UNLOCKS, MINDAR_TARGETS } from './mindarProgress';

const STORAGE_KEY_PROFILES = 'senial_nativa_profiles_list_v2';
const STORAGE_KEY_ACTIVE_ID = 'senial_nativa_active_profile_id_v2';
const STORAGE_KEY_SQUADS = 'senial_nativa_squads_list_v1';

export function savePreRestoreProfile(profile: PlayerProfile): void {
  localStorage.setItem(`senial_nativa_pre_restore_${profile.id}`, JSON.stringify(profile));
}

export function readPreRestoreProfile(profileId: string): string | null {
  return localStorage.getItem(`senial_nativa_pre_restore_${profileId}`);
}

function preserveCorruptProfiles(raw: string): void {
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key?.startsWith('senial_nativa_profiles_corrupt_') && localStorage.getItem(key) === raw) return;
  }
  let timestamp = Date.now();
  while (localStorage.getItem(`senial_nativa_profiles_corrupt_${timestamp}`) !== null) timestamp++;
  localStorage.setItem(`senial_nativa_profiles_corrupt_${timestamp}`, raw);
}

const COMPANION_BIRD_SCIENTIFIC_NAMES: Record<CompanionBirdId, string> = {
  'Tucán Grande': 'Ramphastos toco',
  'Benteveo': 'Pitangus sulphuratus',
  'Chinchero Chico': 'Lepidocolaptes angustirostris',
  'Picaflor Cometa': 'Sappho sparganurus'
};

export function createDefaultProfile(
  name = 'Explorador Yungas',
  avatarId = 'avatar-santi',
  favoriteBird?: CompanionBirdId
): PlayerProfile {
  const avatar = EXPLORER_AVATARS.find(a => a.id === avatarId) || EXPLORER_AVATARS[0];
  const resolvedBird: CompanionBirdId = favoriteBird || avatar.favoriteBird || 'Tucán Grande';
  const now = Date.now();
  return {
    id: 'prof_' + now + '_' + Math.random().toString(36).substring(2, 7),
    name: name.trim() || 'Explorador',
    avatarId: avatar.id,
    avatarName: avatar.name,
    avatarIcon: avatar.icon,
    favoriteBird: resolvedBird,
    level: 1,
    xp: 0,
    mindarDiscoveries: [],
    sightingsCompleted: 0,
    questionsAnswered: 0,
    hasRisingObserverBadge: false,
    hasRouteCompleteSeal: false,
    hasDetailObserverBadge: false,
    completedCheckpoints: [],
    birdPhotoStars: {},
    unlockedRareBirds: [],
    unlockedSilhouettes: [...MINDAR_INITIAL_UNLOCKS],
    unlockedAcoustics: [],
    addedPackBirdIds: [],
    freeSilhouetteHints: 0,
    packsOpenedCount: 0,
    purchasedGear: ['visera-oficial'],
    equippedItems: ['visera-oficial'],
    unlockedSpecialEvents: [],
    registeredMigrantIds: ['mig-loro-alisero'],
    missions: JSON.parse(JSON.stringify(INITIAL_MISSIONS)),
    fieldJournal: [
      {
        id: 'j_init',
        birdName: resolvedBird,
        scientificName: COMPANION_BIRD_SCIENTIFIC_NAMES[resolvedBird] || 'Especie Nativa',
        trailName: 'Sendero de las Yungas (Entrada)',
        notes: '¡Compañero alado elegido para la expedición en el Parque Barón Schuel!',
        timestamp: now,
        behavior: 'Cantando',
        count: '1 individuo',
        stratum: 'Subdosel',
        weather: 'Soleado'
      }
    ],
    unlockedPhotos: [],
    equippedGear: {
      hat: 'visera-oficial',
      backpack: 'mochila-schuel',
      binoculars: 'prismaticos-oro'
    },
    createdAt: now,
    lastPlayedAt: now
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === 'string';
const isCount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

export function normalizeEquippedGear(value: unknown, defaults: PlayerProfile['equippedGear']): PlayerProfile['equippedGear'] {
  if (!isRecord(value)) return defaults;
  return {
    hat: typeof value.hat === 'string' ? value.hat : defaults.hat,
    backpack: typeof value.backpack === 'string' ? value.backpack : defaults.backpack,
    binoculars: typeof value.binoculars === 'string' ? value.binoculars : defaults.binoculars
  };
}

function isStoredProfile(value: unknown, defaults: PlayerProfile): value is Partial<PlayerProfile> & { id: string } {
  if (!isRecord(value) || typeof value.id !== 'string' || !value.id.trim()) return false;
  for (const [key, fallback] of Object.entries(defaults)) {
    const stored = value[key];
    if (key === 'equippedGear' || stored === undefined) continue;
    if (Array.isArray(fallback) ? !Array.isArray(stored) :
      typeof fallback === 'number' ? !isCount(stored) : typeof stored !== typeof fallback) return false;
  }
  const list = (key: keyof PlayerProfile, valid: (item: unknown) => boolean) => {
    const stored = value[key];
    return stored === undefined || (Array.isArray(stored) && stored.every(valid));
  };
  for (const key of ['rewardLedger', 'unlockedRareBirds', 'unlockedSilhouettes', 'unlockedAcoustics',
    'addedPackBirdIds', 'purchasedGear', 'equippedItems', 'unlockedSpecialEvents', 'registeredMigrantIds', 'unlockedPhotos'] as const) {
    if (!list(key, isText)) return false;
  }
  return (value.favoriteBird === undefined || Object.hasOwn(COMPANION_BIRD_SCIENTIFIC_NAMES, String(value.favoriteBird))) &&
    (value.birdPhotoStars === undefined || (isRecord(value.birdPhotoStars) && Object.values(value.birdPhotoStars).every(isCount))) &&
    list('completedCheckpoints', isCount) &&
    list('missions', item => isRecord(item) && isText(item.id) && isCount(item.progress) && isCount(item.target) && typeof item.completed === 'boolean') &&
    list('fieldJournal', item => isRecord(item) && isText(item.id) &&
      ['birdName', 'scientificName', 'trailName', 'notes', 'photoUrl', 'photoId', 'speciesId'].every(key => item[key] === undefined || isText(item[key])) &&
      (item.timestamp === undefined || isCount(item.timestamp))) &&
    list('mindarDiscoveries', item => isRecord(item) && isText(item.targetId) && isText(item.speciesId) &&
      isText(item.profileId) && isCount(item.discoveredAt) && isCount(item.xpAwarded)) &&
    list('photos', item => isRecord(item) && isText(item.id) && isText(item.profileId) && isText(item.mime) && isText(item.hash));
}

function readStoredProfiles(raw: string, defaults: PlayerProfile) {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { profiles: [], corrupt: true }; }
  if (!Array.isArray(parsed)) return { profiles: [], corrupt: true };
  const profiles: (Partial<PlayerProfile> & { id: string })[] = [];
  const ids = new Set<string>();
  for (const value of parsed) {
    if (!isStoredProfile(value, defaults) || ids.has(value.id)) continue;
    ids.add(value.id);
    profiles.push({ ...value, equippedGear: normalizeEquippedGear(value.equippedGear, defaults.equippedGear) });
  }
  return { profiles, corrupt: profiles.length !== parsed.length };
}

function recoveryProfile(defaults: PlayerProfile): PlayerProfile {
  return { ...defaults, id: 'prof_corrupt_recovery', createdAt: 0, lastPlayedAt: 0, fieldJournal: [] };
}

export function loadProfilesList(): PlayerProfile[] {
  const defaults = createDefaultProfile();
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILES);
    if (!raw) {
      // Seed initial default explorer if completely empty
      const defaultProf = createDefaultProfile('Santi Guardián', 'avatar-santi', 'Benteveo');
      saveProfilesList([defaultProf]);
      setActiveProfileId(defaultProf.id);
      return [defaultProf];
    }
    const { profiles, corrupt } = readStoredProfiles(raw, defaults);
    if (corrupt) {
      try { preserveCorruptProfiles(raw); } catch { /* Save will not overwrite without a recovery copy. */ }
      if (profiles.length === 0) return [recoveryProfile(defaults)];
    }
    if (profiles.length === 0) {
      const defaultProf = createDefaultProfile('Santi Guardián', 'avatar-santi', 'Benteveo');
      saveProfilesList([defaultProf]);
      setActiveProfileId(defaultProf.id);
      return [defaultProf];
    }
    return profiles.map(p => {
      const storedUnlocks = p.unlockedSilhouettes ?? [...MINDAR_INITIAL_UNLOCKS];
      const mindarUnlocks = (p.mindarDiscoveries || [])
        .filter(discovery => discovery.profileId === p.id)
        .map(discovery => discovery.speciesId);
      const hasOnlyWelcomeEntry = (p.fieldJournal || []).every(entry => entry.id === 'j_init');
      const hasLegacyDefaultBenteveo = storedUnlocks.length === 1 && storedUnlocks[0] === '007-benteveo'
        && mindarUnlocks.length === 0 && (p.sightingsCompleted || 0) === 0 && (p.xp || 0) === 0 && hasOnlyWelcomeEntry;
      const rawUnlocked = Array.from(new Set([
        ...(hasLegacyDefaultBenteveo ? [...MINDAR_INITIAL_UNLOCKS] : storedUnlocks),
        ...mindarUnlocks
      ]));
      const migratedUnlocked = Array.from(
        new Set(rawUnlocked.map(id => (id === '016-benteveo' ? '007-benteveo' : id)))
      );
      return {
        ...defaults,
        ...p,
        createdAt: p.createdAt ?? p.lastPlayedAt ?? 0,
        lastPlayedAt: p.lastPlayedAt ?? p.createdAt ?? 0,
        completedCheckpoints: p.completedCheckpoints || [],
        hasRouteCompleteSeal: p.hasRouteCompleteSeal ?? false,
        hasDetailObserverBadge: p.hasDetailObserverBadge ?? false,
        unlockedSilhouettes: migratedUnlocked,
        unlockedAcoustics: p.unlockedAcoustics || [],
        addedPackBirdIds: p.addedPackBirdIds || [],
        freeSilhouetteHints: p.freeSilhouetteHints ?? 0,
        packsOpenedCount: p.packsOpenedCount ?? 0,
        purchasedGear: Array.from(new Set(['visera-oficial', ...(p.purchasedGear || [])])),
        equippedItems: p.equippedItems && p.equippedItems.length > 0 ? p.equippedItems : ['visera-oficial'],
        unlockedSpecialEvents: p.unlockedSpecialEvents || [],
        registeredMigrantIds: p.registeredMigrantIds || ['mig-loro-alisero'],
        birdPhotoStars: p.birdPhotoStars || {},
        unlockedRareBirds: p.unlockedRareBirds || [],
        fieldJournal: p.fieldJournal || [],
        mindarDiscoveries: p.mindarDiscoveries || []
      };
    });
  } catch {
    return [recoveryProfile(defaults)];
  }
}

export function saveProfilesList(profiles: PlayerProfile[]): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PROFILES);
    if (raw && readStoredProfiles(raw, createDefaultProfile()).corrupt) preserveCorruptProfiles(raw);
    localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(profiles));
    return true;
  } catch {
    return false;
  }
}

export function commitProfile<T extends { updates: Partial<PlayerProfile> }>(profileId: string, mutator: (latest: PlayerProfile) => T): { profile: PlayerProfile; saved: boolean; result: T } {
  const profiles = loadProfilesList();
  const index = profiles.findIndex(p => p.id === profileId);
  if (index < 0) throw new Error('Perfil no encontrado');
  const latest = profiles[index];
  const result = mutator(structuredClone(latest));
  const updated = { ...latest, ...result.updates, id: latest.id, lastPlayedAt: Date.now() };
  profiles[index] = updated;
  const saved = saveProfilesList(profiles);
  return { profile: saved ? updated : latest, saved, result };
}

export function updateActiveProfileChecked(profile: PlayerProfile, updates: Partial<PlayerProfile>): { profile: PlayerProfile; saved: boolean } {
  const profiles = loadProfilesList();
  const updated = { ...profile, ...updates, lastPlayedAt: Date.now() };
  const index = profiles.findIndex(p => p.id === profile.id);
  if (index === -1) profiles.push(updated);
  else profiles[index] = updated;
  const saved = saveProfilesList(profiles);
  return { profile: updated, saved };
}

export function getActiveProfileId(): string {
  try {
    const id = localStorage.getItem(STORAGE_KEY_ACTIVE_ID);
    if (id) return id;
  } catch {
    // ignore
  }
  const profiles = loadProfilesList();
  return profiles[0]?.id || '';
}

export function setActiveProfileId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY_ACTIVE_ID, id);
  } catch {
    // ignore
  }
}

export function getActiveProfile(): PlayerProfile {
  const profiles = loadProfilesList();
  const activeId = getActiveProfileId();
  const found = profiles.find(p => p.id === activeId);
  if (found) return found;
  if (profiles.length > 0) {
    setActiveProfileId(profiles[0].id);
    return profiles[0];
  }
  const newProf = createDefaultProfile();
  saveProfilesList([newProf]);
  setActiveProfileId(newProf.id);
  return newProf;
}

export function createNewProfile(
  name: string,
  avatarId: string,
  favoriteBird: CompanionBirdId
): PlayerProfile {
  const profiles = loadProfilesList();
  const newProf = createDefaultProfile(name, avatarId, favoriteBird);
  const updated = [newProf, ...profiles];
  saveProfilesList(updated);
  setActiveProfileId(newProf.id);
  return newProf;
}

export function updateActiveProfile(updates: Partial<PlayerProfile>): PlayerProfile {
  const profiles = loadProfilesList();
  const activeId = getActiveProfileId();
  const idx = profiles.findIndex(p => p.id === activeId);
  if (idx === -1) {
    const newProf = { ...createDefaultProfile(), ...updates, lastPlayedAt: Date.now() };
    saveProfilesList([newProf, ...profiles]);
    setActiveProfileId(newProf.id);
    return newProf;
  }
  const updatedProfile: PlayerProfile = {
    ...profiles[idx],
    ...updates,
    lastPlayedAt: Date.now()
  };
  profiles[idx] = updatedProfile;
  saveProfilesList(profiles);
  return updatedProfile;
}

export function switchActiveProfile(profileId: string): PlayerProfile | null {
  const profiles = loadProfilesList();
  const target = profiles.find(p => p.id === profileId);
  if (!target) return null;
  target.lastPlayedAt = Date.now();
  saveProfilesList(profiles);
  setActiveProfileId(profileId);
  return target;
}

export function deleteProfile(profileId: string): PlayerProfile[] {
  let profiles = loadProfilesList();
  profiles = profiles.filter(p => p.id !== profileId);
  if (profiles.length === 0) {
    const fresh = createDefaultProfile('Nuevo Explorador', 'avatar-santi', 'Benteveo');
    profiles = [fresh];
  }
  saveProfilesList(profiles);
  setActiveProfileId(profiles[0].id);
  return profiles;
}

// ============================================================================
// SQUADS (CUADRILLAS ESCOLARES / EQUIPO - HASTA 5 INTEGRANTES) PERSISTENCE
// ============================================================================

export function loadSquadsList(): Squad[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SQUADS);
    if (!raw) {
      const activeProf = getActiveProfile();
      const defaultSquad: Squad = {
        id: 'squad_init_1',
        name: 'Exploradores Los Perales',
        schoolOrGroup: 'Escuela Provincial · San Salvador de Jujuy',
        members: [
          {
            id: activeProf.id,
            name: activeProf.name,
            avatarIcon: activeProf.avatarIcon || '🧢',
            favoriteBird: activeProf.favoriteBird,
            isDeviceProfile: true,
            contributedSpecies: ['Benteveo', 'Chinchero Chico', activeProf.favoriteBird],
            journalCount: (activeProf.fieldJournal || []).filter(isRealObservation).length
          },
          {
            id: 'comp_1',
            name: 'Sofía (Guardiana)',
            avatarIcon: '🎒',
            favoriteBird: 'Picaflor Cometa',
            isDeviceProfile: false,
            contributedSpecies: ['Picaflor Cometa', 'Zorzal Colorado'],
            journalCount: 3
          },
          {
            id: 'comp_2',
            name: 'Lucas (Vigía)',
            avatarIcon: '🔭',
            favoriteBird: 'Loro Alisero' as unknown as CompanionBirdId,
            isDeviceProfile: false,
            contributedSpecies: ['Loro Alisero', 'Hornero'],
            journalCount: 2
          }
        ],
        sharedSightings: [
          'Benteveo',
          'Chinchero Chico',
          'Tucán Grande',
          'Picaflor Cometa',
          'Zorzal Colorado',
          'Loro Alisero',
          'Hornero'
        ],
        goalTarget: 10,
        goalRewardClaimed: false,
        createdAt: Date.now()
      };
      localStorage.setItem(STORAGE_KEY_SQUADS, JSON.stringify([defaultSquad]));
      return [defaultSquad];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [];
    return parsed;
  } catch {
    return [];
  }
}

export function saveSquadsList(squads: Squad[]): void {
  try {
    localStorage.setItem(STORAGE_KEY_SQUADS, JSON.stringify(squads));
  } catch {
    // ignore
  }
}
