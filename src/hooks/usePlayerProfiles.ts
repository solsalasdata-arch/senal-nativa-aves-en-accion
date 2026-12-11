import { useEffect, useRef, useState } from 'react';
import { BIRDS_DATA, CATALOG_BIRDS_DATA, PACK_EXTRA_BIRDS_DATA } from '../data/birdsData';
import type { CatalogBird, CompanionBirdId, JournalEntry, PhotoRef, PlayerProfile } from '../types/game';
import { soundManager } from '../utils/audio';
import type { BackupPhoto } from '../utils/backup';
import { importBackupPhotos } from '../utils/backupTransfer';
import { isRealObservation } from '../utils/journal';
import { completeMindARChallenge, registerMindARDiscovery, type MindARActionResult } from '../utils/mindarProgress';
import { deletePhoto, migrateLegacyPhotos, savePhoto } from '../utils/photoStore';
import { SAVE_ERROR, type SaveResult, type SightingCapture } from '../utils/profileActions';
import { advanceTrivia, awardCompanionPhoto, awardJournalEntry, awardQuizLevelUp, withRisingObserverBadge } from '../utils/rewards';
import { completeStation } from '../utils/stationProgress';
import {
  commitProfile, createDefaultProfile, getActiveProfile, loadProfilesList,
  loadSquadsList, savePreRestoreProfile, saveProfilesList, setActiveProfileId
} from '../utils/storage';

export function usePlayerProfiles({ onLevelUp, onDetailBadge }: {
  onLevelUp: () => void;
  onDetailBadge: () => void;
}) {
  const [profiles, setProfiles] = useState<PlayerProfile[]>(() => loadProfilesList());
  const [activeProfile, setActiveProfile] = useState<PlayerProfile>(() => getActiveProfile());
  const activeProfileRef = useRef(activeProfile);
  activeProfileRef.current = activeProfile;
  const pendingMindAR = useRef<{ profileId: string; action: 'register' | 'complete'; targetIndex: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const handleMindARRetrySave = (): boolean => {
    const pending = pendingMindAR.current;
    return pending ? handleMindARAction(pending.action, pending.profileId, pending.targetIndex).saved : true;
  };
  const handleMindARAction = (action: 'register' | 'complete', profileId = activeProfileRef.current.id, targetIndex = 1): MindARActionResult => {
    const checked = handleUpdateProfile(latest => (action === 'register' ? registerMindARDiscovery : completeMindARChallenge)(latest, Date.now(), targetIndex), profileId);
    pendingMindAR.current = checked.saved ? null : { profileId, action, targetIndex };
    return { status: checked.status as MindARActionResult['status'], saved: checked.saved };
  };

  type Change = { updates: Partial<PlayerProfile>; status?: string; birds?: CatalogBird[] };
  const handleUpdateProfile = (mutator: ((latest: PlayerProfile) => Change) | Partial<PlayerProfile>,
    profileId = activeProfileRef.current.id): SaveResult & { profile: PlayerProfile; birds?: CatalogBird[] } => {
    let before = activeProfileRef.current;
    try {
      const checked = commitProfile(profileId, latest => {
        before = latest;
        return typeof mutator === 'function' ? mutator(latest) : { updates: mutator };
      });
      if (!checked.saved) {
        setSaveError(SAVE_ERROR);
        return { saved: false, status: checked.result.status || 'error', error: SAVE_ERROR, profile: checked.profile };
      }
      if (activeProfileRef.current.id === profileId) {
        activeProfileRef.current = checked.profile;
        setActiveProfile(checked.profile);
      }
      setProfiles(loadProfilesList());
      setSaveError(null);
      return { saved: true, status: checked.result.status || 'saved', profile: checked.profile,
        xpGained: checked.profile.xp - before.xp, birds: checked.result.birds };
    } catch {
      setSaveError(SAVE_ERROR);
      return { saved: false, status: 'error', error: SAVE_ERROR, profile: before };
    }
  };
  const celebrateLevel = (result: SaveResult & { profile: PlayerProfile }, hadBadge: boolean) => {
    if (result.saved && !hadBadge && result.profile.hasRisingObserverBadge) {
      soundManager.playSuccess();
      onLevelUp();
    }
  };
  useEffect(() => {
    const refresh = () => {
      const latest = getActiveProfile();
      activeProfileRef.current = latest;
      setActiveProfile(latest);
      setProfiles(loadProfilesList());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const migratingProfiles = useRef(new Map<string, ReturnType<typeof migrateLegacyPhotos>>());
  useEffect(() => {
    const id = activeProfile.id;
    if (!migratingProfiles.current.has(id)) {
      migratingProfiles.current.set(id, migrateLegacyPhotos(loadProfilesList().find(p => p.id === id) || activeProfile));
    }
    let disposed = false;
    migratingProfiles.current.get(id)!.then(() => {
      if (!disposed && activeProfileRef.current.id === id) {
        const list = loadProfilesList();
        const latest = list.find(p => p.id === id);
        if (latest) { activeProfileRef.current = latest; setActiveProfile(latest); }
        setProfiles(list);
      }
    }).catch(() => { if (!disposed) setSaveError(SAVE_ERROR); });
    return () => { disposed = true; };
  }, [activeProfile.id]);

  // Create New Profile
  const handleCreateProfile = (name: string, avatarId: string, favoriteBird: CompanionBirdId): SaveResult => {
    const newProf = createDefaultProfile(name, avatarId, favoriteBird);
    if (!saveProfilesList([newProf, ...loadProfilesList()])) {
      setSaveError(SAVE_ERROR);
      return { saved: false, status: 'error', error: SAVE_ERROR };
    }
    setActiveProfileId(newProf.id);
    activeProfileRef.current = newProf;
    setActiveProfile(newProf);
    setProfiles(loadProfilesList());
    return { saved: true, status: 'saved' };
  };

  // Select Existing Profile
  const handleSelectProfile = (profileId: string) => {
    const switched = handleUpdateProfile(() => ({ updates: {} }), profileId);
    if (switched.saved) {
      setActiveProfileId(profileId);
      activeProfileRef.current = switched.profile;
      setActiveProfile(switched.profile);
      setProfiles(loadProfilesList());
    }
    return switched;
  };

  // Delete Profile
  const handleDeleteProfile = (profileId: string) => {
    const remaining = loadProfilesList().filter(p => p.id !== profileId);
    if (!remaining.length) remaining.push(createDefaultProfile());
    if (!saveProfilesList(remaining)) { setSaveError(SAVE_ERROR); return; }
    const activeId = remaining.some(profile => profile.id === activeProfileRef.current.id)
      ? activeProfileRef.current.id
      : remaining[0].id;
    setActiveProfileId(activeId);
    setProfiles(remaining);
    const next = remaining.find(profile => profile.id === activeId)!;
    activeProfileRef.current = next;
    setActiveProfile(next);
  };

  const handleCompleteStation = (stationId: number, scannedToken: string, answerIndex: number) => {
    return handleUpdateProfile(latest => completeStation(latest, { stationId, scannedToken, answerIndex }));
  };

  const persistPhoto = async (source: Blob | string, kind: PhotoRef['kind'], label: string,
    mutate: (latest: PlayerProfile, ref: PhotoRef) => Change, entryId?: string): Promise<SaveResult> => {
    const profileId = activeProfileRef.current.id;
    const latest = loadProfilesList().find(p => p.id === profileId);
    if (!latest) return { saved: false, status: 'error', error: SAVE_ERROR };
    const photo = await savePhoto(source, { profile: latest, kind, entryId, label });
    if (!photo.ok) { setSaveError(SAVE_ERROR); return { saved: false, status: photo.reason, error: SAVE_ERROR }; }
    const result = handleUpdateProfile(current => {
      const ref = current.photos?.find(p => p.hash === photo.ref.hash) || photo.ref;
      const change = mutate(current, ref);
      return { ...change, updates: { ...change.updates,
        photos: [...(current.photos || []).filter(p => p.id !== ref.id), ref] } };
    }, profileId);
    const savedRef = result.profile.photos?.find(p => p.hash === photo.ref.hash);
    if ((!result.saved || savedRef?.id !== photo.ref.id) && !latest.photos?.some(p => p.id === photo.ref.id)) await deletePhoto(photo.ref).catch(() => {});
    return { ...result, photo: result.saved ? savedRef : undefined };
  };
  const handleSightingSuccess = async (capture: SightingCapture): Promise<SaveResult> => {
    const species = CATALOG_BIRDS_DATA.find(b => b.id === capture.birdId) || BIRDS_DATA.find(b => b.id === capture.birdId);
    if (!species) return { saved: false, status: 'unknown-species', error: 'Especie no disponible' };
    let hadBadge = true;
    const result = await persistPhoto(capture.photoUrl, 'composite', 'Fotografía interactiva · composición ilustrativa', (latest, ref) => {
      hadBadge = latest.hasRisingObserverBadge;
      const entry: JournalEntry = { id: capture.entryId, speciesId: capture.birdId, source: 'ai-identification',
        birdName: species.commonName, scientificName: species.scientificName, timestamp: Date.now(),
        trailName: 'Reserva Natural Urbana Barón Schuel · Selva Montana',
        notes: 'Identificación sugerida por IA (Gemini) · puede contener errores. Composición ilustrativa; autoevaluación declarada.',
        identification: { method: 'gemini', status: 'ai-suggested' }, photoId: ref.id, photoKind: 'composite',
        selfAssessment: { checks: capture.checks, stars: Math.max(1, capture.checks.length) } };
      const reward = awardJournalEntry(latest, entry);
      if (!reward.updates.fieldJournal) return reward;
      return { ...reward, updates: withRisingObserverBadge(latest, { ...reward.updates,
        missions: latest.missions.map(m => m.id === 'm-media' ? { ...m, progress: 1, completed: true } : m),
        unlockedSilhouettes: Array.from(new Set([...latest.unlockedSilhouettes, capture.birdId])) }) };
    }, capture.entryId);
    if (result.saved && !hadBadge && getActiveProfile().hasRisingObserverBadge) onLevelUp();
    return result;
  };
  const handleCompanionPhoto = (photoUrl: string, bird: CompanionBirdId): Promise<SaveResult> =>
    persistPhoto(photoUrl, 'companion', 'Composición ilustrativa', latest => awardCompanionPhoto(latest, bird));

  // Questions update from 5 Consignas
  const handleLevelUpSuccessFromQuiz = () => {
    const result = handleUpdateProfile(latest => awardQuizLevelUp(latest));
    if (result.saved && result.status === 'awarded') onLevelUp();
    return result;
  };

  // Questions update from general trivia
  const handleQuestionsAnsweredUpdate = (count: number) => {
    let hadBadge = true;
    const result = handleUpdateProfile(latest => {
      hadBadge = latest.hasRisingObserverBadge;
      return { updates: advanceTrivia(latest, count) };
    });
    celebrateLevel(result, hadBadge);
    return result;
  };

  // Change Companion Bird
  const handleSelectCompanionBird = (birdName: CompanionBirdId) => {
    return handleUpdateProfile({ favoriteBird: birdName });
  };

  // Paso 3: Desbloqueo de Silueta Misteriosa con XP progresivo
  const handleUnlockSilhouette = (birdId: string, xpGain: number) => {
    return handleUpdateProfile(latest => ({ updates: latest.unlockedSilhouettes.includes(birdId) ? {} : {
      unlockedSilhouettes: [...latest.unlockedSilhouettes, birdId], xp: latest.xp + xpGain } }));
  };

  // Paso 3: Desbloqueo de Reconocimiento Acústico
  const handleUnlockAcoustic = (birdId: string, xpGain: number) => {
    return handleUpdateProfile(latest => ({ updates: latest.unlockedAcoustics.includes(birdId) ? {} : {
      unlockedAcoustics: [...latest.unlockedAcoustics, birdId], xp: latest.xp + xpGain } }));
  };

  // Paso 13: Registro Científico en Diario de Campo (4 Toques) (+30 XP)
  const handleAddJournalEntry = (entry: Omit<JournalEntry, 'id' | 'timestamp'>, photo?: File): SaveResult | Promise<SaveResult> => {
    const newEntry: JournalEntry = {
      ...entry,
      id: 'j_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      timestamp: Date.now()
    };

    let hadBadge = true;
    const award = (latest: PlayerProfile, ref?: PhotoRef) => {
      hadBadge = latest.hasDetailObserverBadge;
      return awardJournalEntry(latest, { ...newEntry, source: 'field',
        ...(ref ? { photoId: ref.id, photoKind: 'user', evidence: 'photo' } : {}) });
    };
    const finish = (result: SaveResult & { profile?: PlayerProfile }) => {
      if (result.saved && !hadBadge && (result.profile || activeProfileRef.current).hasDetailObserverBadge) {
        soundManager.playSuccess();
        onDetailBadge();
      }
      return result;
    };
    return photo ? persistPhoto(photo, 'user', 'Foto propia', award, newEntry.id).then(finish)
      : finish(handleUpdateProfile(latest => award(latest)));
  };

  // Paso 9 / Paso 4: Comprar y Equipar Prendas y Equipo del Avatar en Tienda
  const handleEquipItem = (itemId: string, cost: number) => {
    return handleUpdateProfile(latest => {
    const prevPurchased = latest.purchasedGear || ['visera-oficial'];
    const prevEquipped = latest.equippedItems || ['visera-oficial'];
    const alreadyOwned = prevPurchased.includes(itemId);
    const charge = alreadyOwned ? 0 : cost;
    if (latest.xp < charge) return { updates: {}, status: 'insufficient-xp' };

    const nextPurchased = alreadyOwned
      ? prevPurchased
      : Array.from(new Set([...prevPurchased, itemId]));

    let nextEquipped: string[];
    if (alreadyOwned && cost === 0) {
      // Toggle equip if already owned (keep at least 1 item equipped)
      if (prevEquipped.includes(itemId) && prevEquipped.length > 1) {
        nextEquipped = prevEquipped.filter(id => id !== itemId);
      } else {
        nextEquipped = Array.from(new Set([...prevEquipped, itemId]));
      }
    } else {
      nextEquipped = Array.from(new Set([...prevEquipped, itemId]));
    }

    return { updates: {
      xp: latest.xp - charge,
      purchasedGear: nextPurchased,
      equippedItems: nextEquipped,
      equippedGear: {
        ...latest.equippedGear,
        hat: itemId.includes('visera') ? itemId : latest.equippedGear.hat,
        backpack: itemId.includes('chaleco') ? itemId : latest.equippedGear.backpack,
        binoculars: itemId.includes('binoculares') ? itemId : latest.equippedGear.binoculars
      }
    } };
    });
  };

  // Paso 4: Canjear "Sobre Selva Montana" (100 XP)
  const handleBuySilhouettePack = (mode: 'hints' | 'silhouettes', cost: number) => {
    return handleUpdateProfile(latest => {
    if (latest.xp < cost) return { updates: {}, status: 'insufficient-xp', birds: [] };
    const prevAdded = latest.addedPackBirdIds || [];
    const remaining = PACK_EXTRA_BIRDS_DATA.filter(b => !prevAdded.includes(b.id));
    const newlyUnlocked = mode === 'silhouettes' ? remaining.slice(0, 3) : [];
    const newAddedIds = Array.from(new Set([...prevAdded, ...newlyUnlocked.map(b => b.id)]));

    return { updates: {
      xp: latest.xp - cost,
      addedPackBirdIds: newAddedIds,
      freeSilhouetteHints: (latest.freeSilhouetteHints || 0) + 2,
      packsOpenedCount: (latest.packsOpenedCount || 0) + 1
    }, birds: newlyUnlocked };
    });
  };

  // Consumir pistas gratis del Sobre Selva Montana al abrir una Silueta Misteriosa
  const handleConsumeFreeHints = (usedCount: number) => {
    return handleUpdateProfile(latest => ({ updates: {
      freeSilhouetteHints: Math.max(0, (latest.freeSilhouetteHints || 0) - usedCount)
    } }));
  };

  // Paso 15: Registrar especie de la Temporada de Aves Migrantes
  const handleRegisterMigrantBird = (migrantId: string, xpReward: number) => {
    return handleUpdateProfile(latest => {
      const prev = latest.registeredMigrantIds || ['mig-loro-alisero'];
      return { updates: prev.includes(migrantId) ? {} : { registeredMigrantIds: [...prev, migrantId], xp: latest.xp + xpReward } };
    });
  };

  // Paso 15: Desbloquear Ficha Exclusiva de Evento Especial (Global Big Day / Q'MI RAYMI)
  const handleUnlockSpecialEvent = (eventId: string, xpReward: number) => {
    return handleUpdateProfile(latest => {
      const prev = latest.unlockedSpecialEvents || [];
      return { updates: prev.includes(eventId) ? {} : { unlockedSpecialEvents: [...prev, eventId], xp: latest.xp + xpReward } };
    });
  };

  // Paso 15: Reclamar recompensa de Meta Grupal Cooperativa de Cuadrilla
  const handleClaimSquadGoalReward = (squadId: string) => {
    return handleUpdateProfile(latest => {
      const squad = loadSquadsList().find(s => s.id === squadId);
      const key = `squad-goal:${squadId}`;
      const profiles = loadProfilesList();
      const species = new Set(squad?.members.flatMap(member => {
        const profile = profiles.find(p => p.id === member.id);
        return profile ? profile.fieldJournal.filter(isRealObservation).map(e => e.birdName) : member.contributedSpecies;
      }));
      if (!squad || !squad.members.some(m => m.id === latest.id) || species.size < squad.goalTarget)
        return { updates: {}, status: 'not-eligible' };
      if (squad.goalRewardClaimed || profiles.some(p => p.rewardLedger?.includes(key))) return { updates: {}, status: 'already-awarded' };
      return { status: 'awarded', updates: { xp: latest.xp + 150, rewardLedger: [...(latest.rewardLedger || []), key] } };
    });
  };

  // Reset Progress of Active Profile
  const handleResetProgress = () => {
    return handleUpdateProfile(latest => ({ updates: {
      level: 1,
      xp: 0,
      sightingsCompleted: 0,
      questionsAnswered: 0,
      hasRisingObserverBadge: false,
      hasRouteCompleteSeal: false,
      hasDetailObserverBadge: false,
      rewardLedger: [],
      photos: [],
      unlockedPhotos: [],
      missions: createDefaultProfile().missions,
      completedCheckpoints: [],
      birdPhotoStars: {},
      fieldJournal: [],
      mindarDiscoveries: []
    } }));
  };

  const commitRestore = (profileId: string, data: Partial<PlayerProfile>): SaveResult | Promise<SaveResult> => {
    const result = handleUpdateProfile(latest => {
      savePreRestoreProfile(latest);
      return { updates: { ...data, id: latest.id,
        mindarDiscoveries: (data.mindarDiscoveries || []).map(d => ({ ...d, profileId: latest.id })),
        photos: (data.photos || []).map(p => ({ ...p, profileId: latest.id })) } };
    }, profileId);
    if (!result.saved || !result.profile.unlockedPhotos.some(url => url.startsWith('data:'))) return result;
    const migration = migrateLegacyPhotos(result.profile);
    migratingProfiles.current.set(profileId, migration);
    return migration.then(() => {
      const profiles = loadProfilesList();
      const latest = profiles.find(profile => profile.id === profileId);
      if (latest && activeProfileRef.current.id === profileId) {
        activeProfileRef.current = latest;
        setActiveProfile(latest);
      }
      setProfiles(profiles);
      return result;
    });
  };

  const handleRestoreProfileData = (profile: Partial<PlayerProfile>) => commitRestore(activeProfileRef.current.id, profile);

  const handleRestoreLocalBackup = async (profile: PlayerProfile, photos: BackupPhoto[]): Promise<SaveResult> => {
    const profileId = activeProfileRef.current.id;
    let newRefs: PhotoRef[] = [];
    try {
      const target = loadProfilesList().find(p => p.id === profileId);
      if (!target) throw new Error(SAVE_ERROR);
      const imported = await importBackupPhotos(profile, photos, target);
      newRefs = imported.newRefs;
      const result = await commitRestore(profileId, imported.profile);
      if (!result.saved) await Promise.all(newRefs.map(ref => deletePhoto(ref).catch(() => {})));
      return result;
    } catch (error) {
      await Promise.all(newRefs.map(ref => deletePhoto(ref).catch(() => {})));
      const message = error instanceof Error && !['QuotaExceededError', 'SecurityError'].includes(error.name) ? error.message : SAVE_ERROR;
      setSaveError(message);
      return { saved: false, status: 'error', error: message };
    }
  };

  const clearSaveError = () => setSaveError(null);
  const handleUpdateAvatar = (avatarId: string, avatarIcon: string, favoriteBird?: CompanionBirdId) =>
    handleUpdateProfile({ avatarId, avatarIcon, ...(favoriteBird ? { favoriteBird } : {}) });

  return {
    profiles, activeProfile, saveError, clearSaveError, handleCreateProfile, handleSelectProfile, handleDeleteProfile,
    handleMindARRetrySave, handleMindARAction, handleCompleteStation, handleSightingSuccess, handleCompanionPhoto,
    handleLevelUpSuccessFromQuiz, handleQuestionsAnsweredUpdate, handleSelectCompanionBird, handleUpdateAvatar,
    handleUnlockSilhouette, handleUnlockAcoustic, handleAddJournalEntry, handleEquipItem, handleBuySilhouettePack,
    handleConsumeFreeHints, handleRegisterMigrantBird, handleUnlockSpecialEvent, handleClaimSquadGoalReward,
    handleResetProgress, handleRestoreProfileData, handleRestoreLocalBackup
  };
}
