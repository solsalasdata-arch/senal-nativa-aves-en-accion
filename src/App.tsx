import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { Screen1Splash } from './components/Screen1Splash';
import { Screen2PlayerSelector } from './components/Screen2PlayerSelector';
import { Screen3HostPresentation } from './components/Screen3HostPresentation';
import { Screen4MainHub, HubSheet } from './components/Screen4MainHub';
import { Screen5TipsModal } from './components/Screen5TipsModal';
import { PhotoCompanionModal } from './components/PhotoCompanionModal';
import { GoogleDriveModal, SightingSimulationModal, TriviaAndBirdGuideModal } from './components/lazyViews';
import { TrailMapModal } from './components/TrailMapModal';
import { ShopModal } from './components/ShopModal';
import { LevelUpCelebrationModal } from './components/LevelUpCelebrationModal';
import { OptionsModal } from './components/OptionsModal';
import { QuizConsignasModal } from './components/QuizConsignasModal';
import { SquadsAndSeasonsModal } from './components/SquadsAndSeasonsModal';
import { MiroFlowAndAvatarModal } from './components/MiroFlowAndAvatarModal';
import { usePlayerProfiles } from './hooks/usePlayerProfiles';
import { soundManager } from './utils/audio';
import { LanguageProvider, useLanguage } from './utils/i18n';
import { OfflineIndicator } from './components/PWAInstallButton';
import { getReturningProfile } from './utils/welcome';
import { savePendingStationToken, readPendingStationToken, clearPendingStationToken } from './utils/stationProgress';
import { parseStationQr } from './utils/stationQr';
import { ModalHeader } from './components/ui';
import { useModalEscape } from './components/ui/useModalEscape';
import { SkipToContent } from './components/SkipToContent';

type ScreenId = 'screen1' | 'screen2' | 'screen3' | 'screen4';

function LocalizedSkipToContent() {
  const { tx } = useLanguage();
  return <SkipToContent label={tx('Saltar al contenido principal', 'Skip to main content')} />;
}

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenId>('screen1');
  const previousScreen = useRef(currentScreen);
  useLayoutEffect(() => {
    if (previousScreen.current === currentScreen) return;
    previousScreen.current = currentScreen;
    document.getElementById('contenido-principal')?.focus();
  }, [currentScreen]);
  const [showLevelUpModal, setShowLevelUpModal] = useState(false);
  const [showDetailCelebration, setShowDetailCelebration] = useState(false);
  const {
    profiles, activeProfile, saveError, clearSaveError, handleCreateProfile, handleSelectProfile, handleDeleteProfile,
    handleMindARRetrySave, handleMindARAction, handleCompleteStation, handleSightingSuccess, handleCompanionPhoto,
    handleLevelUpSuccessFromQuiz, handleQuestionsAnsweredUpdate, handleSelectCompanionBird, handleUpdateAvatar,
    handleUnlockSilhouette, handleUnlockAcoustic, handleAddJournalEntry, handleEquipItem, handleBuySilhouettePack,
    handleConsumeFreeHints, handleRegisterMigrantBird, handleUnlockSpecialEvent, handleClaimSquadGoalReward,
    handleResetProgress, handleRestoreProfileData, handleRestoreLocalBackup
  } = usePlayerProfiles({
    onLevelUp: () => setShowLevelUpModal(true),
    onDetailBadge: () => setShowDetailCelebration(true)
  });

  // Global Audio Toggles
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [bgmEnabled, setBgmEnabled] = useState(false);

  // Modals
  const [showTipsModal, setShowTipsModal] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [showSightingModal, setShowSightingModal] = useState(false);
  const [showBirdsModal, setShowBirdsModal] = useState(false);
  const [birdsInitialTab, setBirdsInitialTab] = useState<'catalog' | 'audio' | 'journal' | 'trivia'>('catalog');
  const detailDialogRef = useModalEscape(showDetailCelebration, () => setShowDetailCelebration(false));
  const [showMapModal, setShowMapModal] = useState(false);
  const [initialStationToken, setInitialStationToken] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const parsed = parseStationQr(url.searchParams.get('sn') || '');
    if (parsed.ok) {
      savePendingStationToken(parsed.token);
      url.searchParams.delete('sn');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);
  useEffect(() => {
    if (currentScreen !== 'screen4' || !activeProfile.id) return;
    const token = readPendingStationToken();
    if (!token || !parseStationQr(token).ok) return;
    setInitialStationToken(token);
    setShowMapModal(true);
  }, [currentScreen, activeProfile.id]);
  const consumeInitialStationToken = useCallback(() => {
    clearPendingStationToken();
    setInitialStationToken(null);
  }, []);
  const [showShopModal, setShowShopModal] = useState(false);
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [showQuizConsignasModal, setShowQuizConsignasModal] = useState(false);
  const [showDriveModal, setShowDriveModal] = useState(false);
  const [showSquadsModal, setShowSquadsModal] = useState(false);
  const [showMiroModal, setShowMiroModal] = useState(false);
  const [hubSheet, setHubSheet] = useState<HubSheet>(null);
  const [miroModalInitialMode, setMiroModalInitialMode] = useState<'yo_jugadores' | 'miro_flow' | 'character_study'>('yo_jugadores');

  // Compute current active modal identifier for History API
  const activeModalId =
    showDetailCelebration
      ? 'detail_celebration'
      : showLevelUpModal
      ? 'levelup'
      : showQuizConsignasModal
      ? 'quiz'
      : showSightingModal
      ? 'sighting'
      : showMapModal
      ? 'map'
      : showBirdsModal
      ? 'birds'
      : showShopModal
      ? 'shop'
      : showTipsModal
      ? 'tips'
      : showPhotoModal
      ? 'photo'
      : showOptionsModal
      ? 'options'
      : showDriveModal
      ? 'drive'
      : showSquadsModal
      ? 'squads'
      : showMiroModal
      ? 'miro'
      : hubSheet;

  const closeAllModals = useCallback(() => {
    setShowTipsModal(false);
    setShowPhotoModal(false);
    setShowSightingModal(false);
    setShowBirdsModal(false);
    setShowDetailCelebration(false);
    setShowMapModal(false);
    setShowShopModal(false);
    setShowLevelUpModal(false);
    setShowOptionsModal(false);
    setShowQuizConsignasModal(false);
    setShowDriveModal(false);
    setShowSquadsModal(false);
    setShowMiroModal(false);
    setHubSheet(null);
  }, []);

  const navStateRef = useRef<{ screen: ScreenId; modal: string | null }>({
    screen: currentScreen,
    modal: activeModalId
  });
  const isHandlingPopStateRef = useRef(false);

  // Keep ref updated with latest state
  useEffect(() => {
    navStateRef.current = { screen: currentScreen, modal: activeModalId };
  }, [currentScreen, activeModalId]);

  // Initialize History API and listen to physical/gesture mobile "Back" button (popstate)
  useEffect(() => {
    window.history.replaceState({ screen: 'screen1', modal: null, guard: true }, '');
    window.history.pushState({ screen: 'screen1', modal: null }, '');

    const handlePopState = () => {
      isHandlingPopStateRef.current = true;
      const { screen, modal } = navStateRef.current;

      if (modal !== null) {
        // a) If a modal is open, close it first and return to the underlying screen
        closeAllModals();
        window.history.pushState({ screen, modal: null }, '');
      } else if (screen === 'screen4' || screen === 'screen3') {
        // b) & c) From Main Hub (Screen 4) or Host Presentation (Screen 3), return to Player Selector (Screen 2)
        setCurrentScreen('screen2');
        window.history.pushState({ screen: 'screen2', modal: null }, '');
      } else if (screen === 'screen2') {
        // From Player Selector (Screen 2), return to Splash (Screen 1)
        setCurrentScreen('screen1');
        window.history.pushState({ screen: 'screen1', modal: null }, '');
      } else {
        // Already at Screen 1: re-push guard state so the app does not close
        window.history.pushState({ screen: 'screen1', modal: null }, '');
      }

      setTimeout(() => {
        isHandlingPopStateRef.current = false;
      }, 50);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [closeAllModals]);

  // Push history state whenever screen or modal changes via user UI actions
  useEffect(() => {
    if (isHandlingPopStateRef.current) return;
    window.history.pushState({ screen: currentScreen, modal: activeModalId }, '');
  }, [currentScreen, activeModalId]);


  // Audio toggles
  const handleToggleSound = () => {
    const nextVal = !soundEnabled;
    soundManager.setMuted(!nextVal);
    setSoundEnabled(nextVal);
  };

  const handleToggleBgm = () => {
    const nextVal = !bgmEnabled;
    soundManager.toggleForestAmbience(nextVal);
    setBgmEnabled(nextVal);
  };

  return (
    <LanguageProvider>
      <LocalizedSkipToContent />
      <div className="flex h-[100dvh] w-full items-start justify-center overflow-hidden bg-gradient-to-br from-slate-950 via-[#07241E] to-slate-950 p-0 select-none sm:h-auto sm:min-h-screen sm:items-center sm:p-4">
        {/* On mobile, the parent and the app share the same dynamic viewport height.
            Using min-h-screen (100vh) here would vertically center a 100dvh child
            against Chrome UI-inclusive space, causing a top gap and clipped bottom nav. */}
        <div className="relative w-full max-w-[440px] h-[100dvh] sm:h-[880px] sm:max-h-[94vh] sm:rounded-[38px] overflow-hidden shadow-[0_0_60px_rgba(12,110,90,0.4)] border-0 sm:border-4 sm:border-teal-700/60 bg-slate-950 flex flex-col">
          <OfflineIndicator />
          {saveError && <div role="alert" className="absolute top-2 inset-x-2 z-[100] rounded-xl bg-red-950 border border-red-400 p-3 text-xs text-white">
            {saveError}<button type="button" className="ml-2 underline min-h-11" onClick={clearSaveError}>Cerrar</button>
          </div>}
          {/* Render Active Screen */}
          <div className="relative flex-1 w-full h-full overflow-hidden">
          {/* PANTALLA 1: PORTADA */}
          {currentScreen === 'screen1' && (
            <Screen1Splash
              onStartAdventure={() => setCurrentScreen('screen2')}
              returningProfile={getReturningProfile(activeProfile, profiles)}
              onContinue={() => setCurrentScreen('screen4')}
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleSound}
            />
          )}

          {/* PANTALLA 2: SELECTOR DE JUGADOR Y FOTO COMPAÑERA */}
          {currentScreen === 'screen2' && (
            <Screen2PlayerSelector
              profiles={profiles}
              activeProfile={activeProfile}
              onSelectProfile={handleSelectProfile}
              onCreateProfile={handleCreateProfile}
              onDeleteProfile={handleDeleteProfile}
              onAdvanceToScreen3={() => setCurrentScreen('screen3')}
              onAdvanceToScreen4={() => setCurrentScreen('screen4')}
              onTakePhoto={() => setShowPhotoModal(true)}
              onBackToSplash={() => setCurrentScreen('screen1')}
              onOpenMiroAvatar={() => {
                setMiroModalInitialMode('yo_jugadores');
                setShowMiroModal(true);
              }}
            />
          )}

          {/* PANTALLA 3: PRESENTACIÓN DEL ANFITRIÓN */}
          {currentScreen === 'screen3' && (
            <Screen3HostPresentation
              activeProfile={activeProfile}
              onAdvanceToMainHub={() => setCurrentScreen('screen4')}
              onBack={() => setCurrentScreen('screen2')}
              onChangePlayer={() => setCurrentScreen('screen2')}
              onOpenMiroAvatar={() => {
                setMiroModalInitialMode('yo_jugadores');
                setShowMiroModal(true);
              }}
            />
          )}

          {/* PANTALLA 4: MENÚ PRINCIPAL */}
          {currentScreen === 'screen4' && (
            <Screen4MainHub
              playerProfile={activeProfile}
              missions={activeProfile.missions}
              hubSheet={hubSheet}
              onHubSheetChange={setHubSheet}
              onOpenOptions={() => setShowOptionsModal(true)}
              onOpenTips={() => setShowTipsModal(true)}
              onOpenMap={() => setShowMapModal(true)}
              onOpenShop={() => setShowShopModal(true)}
              onOpenBirds={() => {
                setBirdsInitialTab('catalog');
                setShowBirdsModal(true);
              }}
              onOpenSighting={() => setShowSightingModal(true)}
              onOpenCompanionPhoto={() => setShowPhotoModal(true)}
              onOpenJournal={() => {
                setBirdsInitialTab('journal');
                setShowBirdsModal(true);
              }}
              onOpenBadge={() => setShowLevelUpModal(true)}
              onOpenDrive={() => setShowDriveModal(true)}
              onOpenSquadsAndSeasons={() => setShowSquadsModal(true)}
              onOpenMiroAvatar={() => {
                setMiroModalInitialMode('yo_jugadores');
                setShowMiroModal(true);
              }}
              onChangePlayer={() => setCurrentScreen('screen2')}
              onBackToSplash={() => setCurrentScreen('screen1')}
            />
          )}
        </div>

        {/* PANTALLA 5: CONSEJOS Y REGLA DE NIVEL */}
        <Screen5TipsModal
          isOpen={showTipsModal}
          onClose={() => setShowTipsModal(false)}
          playerState={activeProfile}
          onOpenMap={() => {
            setShowMapModal(true);
          }}
          onOpenBirds={() => {
            setBirdsInitialTab('trivia');
            setShowBirdsModal(true);
          }}
        />

        {/* MODAL DE FOTO COMPAÑERA / CAMBIO DE AVE */}
        <PhotoCompanionModal
          isOpen={showPhotoModal}
          onClose={() => setShowPhotoModal(false)}
          currentBirdName={activeProfile.favoriteBird}
          onSelectCompanionBird={handleSelectCompanionBird}
          onSavePhoto={handleCompanionPhoto}
        />

        {/* MODAL DE AVISTAMIENTO XR Y FOTO PERFECTA (PASO 12) */}
        <SightingSimulationModal
          onMindARRegister={(targetIndex) => handleMindARAction('register', undefined, targetIndex)}
          onMindARComplete={(targetIndex) => handleMindARAction('complete', undefined, targetIndex)}
          onMindARRetrySave={handleMindARRetrySave}
          onMindARJournal={() => { setShowSightingModal(false); setBirdsInitialTab('journal'); setShowBirdsModal(true); }}
          isOpen={showSightingModal}
          onClose={() => setShowSightingModal(false)}
          playerProfile={activeProfile}
          onSightingSuccess={handleSightingSuccess}
          onOpenQuizConsignas={() => {
            setShowSightingModal(false);
            setShowQuizConsignasModal(true);
          }}
        />

        {/* MODAL DE LAS 5 CONSIGNAS DEL TUCÁN CON BIFURCACIÓN Y FEEDBACK AMABLE 8B */}
        <QuizConsignasModal
          isOpen={showQuizConsignasModal}
          onClose={() => setShowQuizConsignasModal(false)}
          playerProfile={activeProfile}
          onLevelUpSuccess={handleLevelUpSuccessFromQuiz}
          onOpenMap={() => setShowMapModal(true)}
          onOpenBirds={() => {
            setBirdsInitialTab('catalog');
            setShowBirdsModal(true);
          }}
        />

        {/* MODAL DE AVES, SILUETA MISTERIOSA, BIOACÚSTICA Y DIARIO DE CAMPO (PASO 3) */}
        <TriviaAndBirdGuideModal
          key={activeProfile.id}
          isOpen={showBirdsModal}
          onClose={() => setShowBirdsModal(false)}
          playerProfile={activeProfile}
          onUnlockSilhouette={handleUnlockSilhouette}
          onUnlockAcoustic={handleUnlockAcoustic}
          onAddJournalEntry={handleAddJournalEntry}
          questionsAnsweredCount={activeProfile.questionsAnswered}
          onQuestionsAnsweredUpdate={handleQuestionsAnsweredUpdate}
          initialTab={birdsInitialTab}
          onOpenDrive={() => {
            setShowBirdsModal(false);
            setShowDriveModal(true);
          }}
          onConsumeFreeHints={handleConsumeFreeHints}
        />

        {/* MODAL DE CELEBRACIÓN: INSIGNIA OBSERVADOR DE DETALLES (10 ENTRADAS) */}
        {showDetailCelebration && (
          <div ref={detailDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="detail-badge-title" className="ui-overlay z-50 flex items-center justify-center p-3 animate-fadeIn">
            <div className="ui-card pb-safe relative w-full max-w-sm overflow-y-auto max-h-[100dvh] text-center space-y-3 shadow-xl">
              <div className="pt-safe"><ModalHeader titleId="detail-badge-title" title="¡OBSERVADOR DE DETALLES!" subtitle="Parque Botánico Barón Schuel" onClose={() => {
                  soundManager.playClick();
                  setShowDetailCelebration(false);
                }} /></div>
              <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-amber-500 to-yellow-300 mx-auto flex items-center justify-center text-3xl shadow-lg ring-4 ring-amber-400/40">
                🏅
              </div>
              <div>
                <span className="text-[11px] font-black text-teal-300 uppercase tracking-widest block">
                  PARQUE BOTÁNICO BARÓN SCHUEL
                </span>
                <p className="text-base font-black text-amber-300 mt-0.5">
                  ¡OBSERVADOR DE DETALLES!
                </p>
              </div>
              <p className="text-xs text-slate-200 leading-snug">
                ¡Felicitaciones, <strong>{activeProfile.name}</strong>! Has completado 10 registros científicos con los 4 toques en tu Diario de Campo.
              </p>
              <div className="p-2.5 rounded-xl bg-amber-950/70 border border-amber-600/50 text-[11px] font-bold text-amber-200">
                +100 XP y Medalla Dorada de Detalle concedida
              </div>
              <button type="button"
                onClick={() => {
                  soundManager.playClick();
                  setShowDetailCelebration(false);
                }}
                className="min-h-11 w-full py-2.5 rounded-xl game-btn-orange text-white text-xs font-black"
              >
                ¡CONTINUAR EXPLORANDO!
              </button>
            </div>
          </div>
        )}

        {/* MODAL DE MAPA DE SENDEROS Y 8 ESTACIONES DIGITALES */}
        <TrailMapModal
          isOpen={showMapModal}
          onClose={() => setShowMapModal(false)}
          playerProfile={activeProfile}
          onCompleteStation={handleCompleteStation}
          initialStationToken={initialStationToken}
          onConsumeInitialToken={consumeInitialStationToken}
          onOpenXRVision={() => setShowSightingModal(true)}
          onOpenBirdsCatalog={() => {
            setBirdsInitialTab('catalog');
            setShowBirdsModal(true);
          }}
          onOpenSquadsAndSeasons={() => setShowSquadsModal(true)}
        />

        {/* MODAL DE TIENDA (PRENDAS Y SOBRES DE SILUETAS) */}
        <ShopModal
          isOpen={showShopModal}
          onClose={() => setShowShopModal(false)}
          playerState={activeProfile}
          onEquipItem={handleEquipItem}
          onBuySilhouettePack={handleBuySilhouettePack}
          onOpenBirdsCatalog={() => {
            setBirdsInitialTab('catalog');
            setShowBirdsModal(true);
          }}
        />

        {/* MODAL: CUADRILLAS ESCOLARES, TEMPORADAS DE AVES MIGRANTES Y RANKING AMIGABLE */}
        <SquadsAndSeasonsModal
          isOpen={showSquadsModal}
          onClose={() => setShowSquadsModal(false)}
          activeProfile={activeProfile}
          allProfiles={profiles}
          onRegisterMigrantBird={handleRegisterMigrantBird}
          onUnlockSpecialEvent={handleUnlockSpecialEvent}
          onClaimSquadGoalReward={handleClaimSquadGoalReward}
        />

        {/* MODAL OFICIAL DEL TABLERO DE MIRO: PERFIL "YO / JUGADORES", ESTUDIO 3D Y FLUJO DE PANTALLAS */}
        <MiroFlowAndAvatarModal
          isOpen={showMiroModal}
          initialMode={miroModalInitialMode}
          onClose={() => setShowMiroModal(false)}
          activeProfile={activeProfile}
          profiles={profiles}
          onSelectProfile={handleSelectProfile}
          onSelectCompanionBird={handleSelectCompanionBird}
          onUpdateAvatar={handleUpdateAvatar}
          onNavigateToScreen={(scr) => setCurrentScreen(scr)}
          onOpenMap={() => setShowMapModal(true)}
          onOpenSighting={() => setShowSightingModal(true)}
          onOpenBirds={() => {
            setBirdsInitialTab('catalog');
            setShowBirdsModal(true);
          }}
          onOpenShop={() => setShowShopModal(true)}
          onOpenSquads={() => setShowSquadsModal(true)}
          onOpenQuiz={() => setShowQuizConsignasModal(true)}
        />

        {/* MODAL DE CELEBRACIÓN DE NIVEL */}
        <LevelUpCelebrationModal
          isOpen={showLevelUpModal}
          onClose={() => setShowLevelUpModal(false)}
          level={activeProfile.level}
        />

        {/* MODAL DE OPCIONES DEL JUEGO */}
        <OptionsModal
          activeProfile={activeProfile}
          onRestoreProfileData={handleRestoreLocalBackup}
          isOpen={showOptionsModal}
          onClose={() => setShowOptionsModal(false)}
          soundEnabled={soundEnabled}
          bgmEnabled={bgmEnabled}
          onToggleSound={handleToggleSound}
          onToggleBgm={handleToggleBgm}
          onResetProgress={handleResetProgress}
          onChangePlayer={() => setCurrentScreen('screen2')}
          onChangeCompanionOrPhoto={() => setShowPhotoModal(true)}
          onBackToSplash={() => setCurrentScreen('screen1')}
          onOpenDrive={() => setShowDriveModal(true)}
        />

          {/* MODAL DE GOOGLE DRIVE: SINCRONIZACIÓN, EXPORTACIÓN Y ARCHIVOS */}
          <GoogleDriveModal
            isOpen={showDriveModal}
            onClose={() => setShowDriveModal(false)}
            activeProfile={activeProfile}
            onRestoreProfileData={handleRestoreProfileData}
          />
        </div>
      </div>
    </LanguageProvider>
  );
}
