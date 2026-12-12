import React, { useState } from 'react';
import { ModalHeader } from './ui';
import { useModalEscape } from './ui/useModalEscape';
import {
  ShoppingBag,
  X,
  Check,
  Lock,
  Sparkles,
  PackageOpen,
  Eye,
  Award,
  ShieldCheck
} from 'lucide-react';
import { soundManager } from '../utils/audio';
import { SHOP_ITEMS, PACK_EXTRA_BIRDS_DATA } from '../data/birdsData';
import { PlayerProfile, CatalogBird } from '../types/game';
import { AvatarIcon } from './AvatarIcon';
import { SaveResult } from '../utils/profileActions';

interface ShopModalProps {
  isOpen: boolean;
  onClose: () => void;
  playerState: PlayerProfile;
  onEquipItem: (itemId: string, cost: number) => SaveResult | void;
  onBuySilhouettePack: (mode: 'hints' | 'silhouettes', cost: number) => (SaveResult & { birds?: CatalogBird[] }) | CatalogBird[];
  onOpenBirdsCatalog?: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({
  isOpen,
  onClose,
  playerState,
  onEquipItem,
  onBuySilhouettePack,
  onOpenBirdsCatalog
}) => {
  const [activeSection, setActiveSection] = useState<'gear' | 'souvenirs' | 'packs'>('gear');
  const [reservedSouvenirs, setReservedSouvenirs] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(`senal_nativa_souvenirs_${playerState.id}`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [packRevealResult, setPackRevealResult] = useState<{
    mode: 'hints' | 'silhouettes';
    birds: CatalogBird[];
  } | null>(null);

  const dialogRef = useModalEscape(isOpen, () => {
    if (activeSection === 'packs' && packRevealResult) setPackRevealResult(null);
    else onClose();
  });

  if (!isOpen) return null;

  const SOUVENIR_ITEMS = [
    { id: 'peluche-tucan', name: 'Peluches Aves Yungas', cost: 100, icon: '🦜' },
    { id: 'gorra-parque', name: 'Gorras Bordadas Schuel', cost: 100, icon: '🧢' },
    { id: 'agenda-campo', name: 'Agendas de Campo', cost: 200, icon: '📓' },
    { id: 'camiseta-aves', name: 'Camisetas Aves en Acción', cost: 100, icon: '👕' },
    { id: 'boligrafo-eco', name: 'Bolígrafos Ecológicos', cost: 50, icon: '🖊️' },
    { id: 'llavero-tucan', name: 'Llaveros Artesanales', cost: 80, icon: '🔑' },
    { id: 'taza-botanico', name: 'Tazas del Parque Botánico', cost: 100, icon: '☕' },
    { id: 'vaso-termico', name: 'Vasos Reutilizables', cost: 120, icon: '🥤' },
    { id: 'alimento-aves', name: 'Alimento Néctar / Semillas', cost: 150, icon: '🌻' }
  ];

  const handleReserveSouvenir = (itemId: string, cost: number) => {
    if (reservedSouvenirs.includes(itemId) || playerState.xp < cost) return;
    const result = onEquipItem(itemId, cost);
    if (result && (!result.saved || result.status === 'insufficient-xp')) return;
    soundManager.playSuccess();
    const updated = [...reservedSouvenirs, itemId];
    setReservedSouvenirs(updated);
    try {
      localStorage.setItem(`senal_nativa_souvenirs_${playerState.id}`, JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }
  };

  const purchasedList = playerState.purchasedGear || ['visera-oficial'];
  const equippedList = playerState.equippedItems || ['visera-oficial'];
  const addedPackIds = playerState.addedPackBirdIds || [];
  const freeHintsCount = playerState.freeSilhouetteHints || 0;
  const remainingPackBirds = PACK_EXTRA_BIRDS_DATA.filter(b => !addedPackIds.includes(b.id));
  const canAffordPack = playerState.xp >= 100;

  const handleOpenPack = (mode: 'hints' | 'silhouettes') => {
    if (!canAffordPack) return;
    const result = onBuySilhouettePack(mode, 100);
    if (!Array.isArray(result) && (!result.saved || result.status === 'insufficient-xp')) return;
    const unlockedBirds = Array.isArray(result) ? result : result.birds || [];
    soundManager.playSuccess();
    setPackRevealResult({
      mode,
      birds: unlockedBirds
    });
  };

  return (
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="shop-title" className="ui-overlay z-50 flex items-center justify-center sm:p-3 animate-fadeIn">
      <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-surface-900 text-ink sm:max-h-[94dvh] sm:max-w-md sm:rounded-3xl sm:border sm:border-white/20 shadow-xl">
        {/* Header */}
        <div className="px-4 py-3 bg-surface-950 border-b border-teal-900/60 shrink-0">
          <div className="pt-safe shrink-0 bg-forest-950"><ModalHeader titleId="shop-title" title="TIENDA BOTÁNICA SCHUEL" subtitle="Ropa de Avatar, Kiosco de Souvenirs y Sobres" icon={<ShoppingBag aria-hidden="true" className="h-5 w-5" />} onClose={() => {
                soundManager.playClick();
                onClose();
              }} /></div>

          {/* Player Avatar Preview + Active XP Balance */}
          <div className="mt-2 p-2 rounded-2xl bg-gradient-to-r from-teal-950 via-slate-900 to-teal-950 border border-teal-700/60 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-teal-900/90 border border-amber-400/70 flex items-center justify-center text-lg shrink-0 shadow overflow-hidden">
                <AvatarIcon icon={playerState.avatarIcon} className="w-8 h-8" alt={playerState.name} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-white truncate">
                  {playerState.name}
                </div>
                <div className="flex items-center gap-1 flex-wrap mt-0.5">
                  {SHOP_ITEMS.filter(item => equippedList.includes(item.id)).map(eq => (
                    <span
                      key={eq.id}
                      className="text-[11px] px-1.5 py-0.2 rounded bg-surface-950 border border-teal-500/50 text-teal-200 font-bold"
                      title={eq.name}
                    >
                      {eq.icon}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0 bg-amber-500/20 border border-amber-400/70 px-3 py-1 rounded-xl">
              <span className="text-[11px] font-black text-amber-200 block uppercase">
                SALDO DISPONIBLE
              </span>
              <span className="text-sm font-black text-amber-300">
                {playerState.xp} XP
              </span>
            </div>
          </div>

          {/* Section Switcher: Tienda de Ropa | Tienda de Souvenirs | Sobres de Siluetas */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-surface-900 rounded-xl border border-teal-900/80 mt-2 text-[11px] font-black">
            <button type="button"
              onClick={() => {
                soundManager.playClick();
                setActiveSection('gear');
              }}
              className={`min-h-11 min-w-11 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1 ${
                activeSection === 'gear'
                  ? 'bg-teal-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>🧢 Ropa y Equipo</span>
            </button>
            <button type="button"
              onClick={() => {
                soundManager.playClick();
                setActiveSection('souvenirs');
              }}
              className={`min-h-11 min-w-11 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1 ${
                activeSection === 'souvenirs'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>🎁 Souvenirs</span>
            </button>
            <button type="button"
              onClick={() => {
                soundManager.playClick();
                setActiveSection('packs');
              }}
              className={`min-h-11 min-w-11 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1 ${
                activeSection === 'packs'
                  ? 'bg-amber-600 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <PackageOpen aria-hidden="true" className="w-3 h-3" />
              <span>Sobres</span>
            </button>
          </div>
        </div>

        {/* ============================================================== */}
        {/* SECCIÓN A: TIENDA DE ROPA Y EQUIPO PARA EL AVATAR */}
        {/* ============================================================== */}
        {activeSection === 'gear' && (
          <div className="pb-safe min-h-0 p-3.5 space-y-2.5 flex-1 overflow-y-auto">
            {/* Lámina Oficial "TIENDA DE ROPA" de public/assets/aistudio/ */}
            <div className="ui-card relative rounded-2xl overflow-hidden border border-amber-400/70 bg-surface-950 shadow-lg">
              <img
                src="/assets/aistudio/Clothing_store_fc9dbebd.jpg"
                alt="Tienda de Ropa Oficial"
                className="w-full h-44 object-cover object-top"
              />
              <div className="p-2 bg-surface-950 border-t border-teal-800/70 flex items-center justify-between text-[11px]">
                <span className="font-black text-amber-300 uppercase">
                  "¡Aquí puedes comprar ropa y accesorios para tu aventura!"
                </span>
                <span className="text-teal-300 font-bold shrink-0 ml-1">
                  {purchasedList.length}/{SHOP_ITEMS.length}
                </span>
              </div>
            </div>

            {SHOP_ITEMS.map((item) => {
              const isPurchased = item.defaultEquipped || purchasedList.includes(item.id);
              const isEquipped = equippedList.includes(item.id);
              const canAfford = playerState.xp >= item.cost;

              return (
                <div
                  key={item.id}
                  className={`ui-card border rounded-2xl p-3 flex items-center justify-between gap-3 transition-all ${
                    isEquipped
                      ? 'bg-teal-950/70 border-teal-400 shadow-lg'
                      : 'bg-surface-950 border-teal-900/60'
                  }`}
                >
                  <div className="text-2xl w-12 h-12 rounded-2xl bg-surface-900 border border-teal-700/50 flex items-center justify-center shrink-0 shadow-inner">
                    {item.icon}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="text-xs font-black text-white leading-tight">
                        {item.name}
                      </h4>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
                      {item.description}
                    </p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] font-black">
                      {item.cost === 0 ? (
                        <span className="ui-chip text-emerald-400">Equipada por defecto</span>
                      ) : isPurchased ? (
                        <span className="ui-chip text-teal-300">✓ Adquirida ({item.cost} XP)</span>
                      ) : (
                        <span className="text-amber-400">Costo: {item.cost} XP</span>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {isPurchased ? (
                      <button type="button"
                        onClick={() => {
                          soundManager.playClick();
                          onEquipItem(item.id, 0);
                        }}
                        className={`min-h-11 min-w-11 px-2.5 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1 border transition-all cursor-pointer ${
                          isEquipped
                            ? 'bg-emerald-950 text-emerald-300 border-emerald-400 shadow'
                            : 'bg-slate-800 text-teal-200 border-teal-600 hover:bg-teal-900'
                        }`}
                      >
                        <Check aria-hidden="true" className="w-3.5 h-3.5" />
                        <span>{isEquipped ? 'Equipada' : 'Equipar'}</span>
                      </button>
                    ) : (
                      <button type="button"
                        disabled={!canAfford}
                        onClick={() => {
                          const result = onEquipItem(item.id, item.cost);
                          if (!result || (result.saved && result.status !== 'insufficient-xp')) soundManager.playSuccess();
                        }}
                        className={`min-h-11 min-w-11 px-3 py-1.5 rounded-xl text-[11px] font-black transition-all ${
                          canAfford
                            ? 'game-btn-orange text-white cursor-pointer shadow-lg'
                            : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed flex items-center gap-1'
                        }`}
                      >
                        {!canAfford && <Lock aria-hidden="true" className="w-3 h-3" />}
                        <span>{canAfford ? 'Comprar' : `${item.cost} XP`}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ============================================================== */}
        {/* SECCIÓN NUEVA: TIENDA DE SOUVENIRS DEL PARQUE BOTÁNICO */}
        {/* ============================================================== */}
        {activeSection === 'souvenirs' && (
          <div className="pb-safe min-h-0 p-3.5 space-y-2.5 flex-1 overflow-y-auto">
            {/* Lámina Oficial "TIENDA DE SOUVENIRS" de public/assets/aistudio/ */}
            <div className="ui-card relative rounded-2xl overflow-hidden border border-emerald-400/80 bg-surface-950 shadow-xl">
              <img
                src="/assets/aistudio/Change_bird_avatar_to_store_10abc5a2.jpg"
                alt="Tienda de Souvenirs Parque Botánico"
                className="w-full h-48 object-cover object-top"
              />
              <div className="p-2.5 bg-surface-950 border-t border-emerald-800 text-[11px] text-emerald-200 font-bold leading-snug">
                🦜 "¡Hola {playerState.name}! Puedes reservar cualquiera de los productos de la Tienda de Souvenirs para recogerlos a la salida del Parque Botánico."
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {SOUVENIR_ITEMS.map((souv) => {
                const isReserved = reservedSouvenirs.includes(souv.id);
                const canAfford = playerState.xp >= souv.cost;
                return (
                  <div
                    key={souv.id}
                    className={`ui-card p-2 rounded-2xl border flex flex-col items-center justify-between text-center transition-all ${
                      isReserved
                        ? 'bg-emerald-950/90 border-amber-400 shadow-md'
                        : 'bg-surface-950 border-teal-900/70'
                    }`}
                  >
                    <div className="text-2xl my-1">{souv.icon}</div>
                    <div className="text-[11px] font-black text-white leading-tight line-clamp-2">
                      {souv.name}
                    </div>
                    <div className="text-[11px] font-black text-amber-300 my-1">
                      ⭐ {souv.cost} XP
                    </div>
                    <button type="button"
                      disabled={isReserved || !canAfford}
                      onClick={() => handleReserveSouvenir(souv.id, souv.cost)}
                      className={`min-h-11 min-w-11 w-full py-1 rounded-lg text-[11px] font-black uppercase ${
                        isReserved
                          ? 'bg-emerald-700 text-white'
                          : canAfford
                          ? 'game-btn-orange text-white cursor-pointer'
                          : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      }`}
                    >
                      {isReserved ? '✓ Reservado' : 'Reservar'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================================================== */}
        {/* SECCIÓN B: SOBRES DE SILUETAS (SOBRE SELVA MONTANA - 100 XP) */}
        {/* ============================================================== */}
        {activeSection === 'packs' && (
          <div className="pb-safe min-h-0 p-3.5 space-y-3 flex-1 overflow-y-auto">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-black text-amber-300 uppercase tracking-wider">
                b) Sobres de Siluetas de la Guía
              </span>
              <span className="text-[11px] text-teal-300 font-bold">
                Pistas gratis: {freeHintsCount}
              </span>
            </div>

            {/* Featured Card: Sobre Selva Montana (100 XP) */}
            <div className="relative rounded-3xl overflow-hidden border border-amber-400 bg-gradient-to-b from-emerald-950 via-slate-950 to-slate-950 p-4 shadow-xl space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 flex items-center justify-center text-3xl shadow-lg shrink-0 border border-amber-200">
                  🃏
                </div>
                <div className="flex-1">
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/60 text-[11px] font-black text-amber-300 uppercase">
                    COLECCIÓN YUNGAS · 100 XP
                  </span>
                  <h4 className="text-sm font-black text-white uppercase mt-1">
                    Sobre Selva Montana
                  </h4>
                  <p className="text-[11px] text-teal-200 leading-snug mt-0.5">
                    Expande tu Guía de Aves del Parque Botánico o consigue pistas automáticas para descifrar siluetas difíciles.
                  </p>
                </div>
              </div>

              {/* Preview of the 6 Selva Montana Pack Species */}
              <div className="p-2.5 rounded-2xl bg-surface-900 border border-teal-800/70 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-black text-teal-300">
                  <span>Especies del Sobre Selva Montana:</span>
                  <span className="text-amber-300">
                    {addedPackIds.length}/{PACK_EXTRA_BIRDS_DATA.length} en catálogo
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  {PACK_EXTRA_BIRDS_DATA.map(b => {
                    const isAdded = addedPackIds.includes(b.id);
                    return (
                      <div
                        key={b.id}
                        className={`px-2 py-1 rounded-lg border flex items-center gap-1.5 truncate ${
                          isAdded
                            ? 'bg-emerald-950/80 border-emerald-500/60 text-emerald-200 font-bold'
                            : 'bg-surface-950 border-slate-800 text-slate-400'
                        }`}
                      >
                        <span>{b.silhouetteIcon}</span>
                        <span className="truncate">{b.commonName}</span>
                        {isAdded && <Check aria-hidden="true" className="w-3 h-3 text-emerald-400 shrink-0 ml-auto" />}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2 Redemption Options for Sobre Selva Montana (100 XP) */}
              <div className="space-y-2 pt-1">
                {/* Option 1: Add 3 new silhouettes to catalog */}
                <button type="button"
                  disabled={!canAffordPack || remainingPackBirds.length === 0}
                  onClick={() => handleOpenPack('silhouettes')}
                  className={`min-h-11 min-w-11 w-full py-3 px-3 rounded-2xl text-xs font-black uppercase tracking-wide flex items-center justify-between transition-all ${
                    canAffordPack && remainingPackBirds.length > 0
                      ? 'game-btn-orange text-white cursor-pointer shadow-lg'
                      : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-left">
                    <PackageOpen aria-hidden="true" className="w-4 h-4 shrink-0" />
                    <span>
                      {remainingPackBirds.length > 0
                        ? 'Abrir Sobre: +3 Nuevas Siluetas al Catálogo'
                        : '¡6/6 Siluetas del Sobre ya agregadas!'}
                    </span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-black/30 text-amber-200 text-[11px] shrink-0">
                    100 XP
                  </span>
                </button>

                {/* Option 2: Reveal 2 free hints in Silueta Misteriosa */}
                <button type="button"
                  disabled={!canAffordPack}
                  onClick={() => handleOpenPack('hints')}
                  className={`min-h-11 min-w-11 w-full py-2.5 px-3 rounded-2xl text-xs font-black uppercase tracking-wide flex items-center justify-between transition-all border ${
                    canAffordPack
                      ? ' game-btn-mint text-emerald-950 border-teal-300 cursor-pointer shadow'
                      : 'bg-slate-800 text-slate-500 border-slate-700 cursor-not-allowed'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-left">
                    <Sparkles aria-hidden="true" className="w-4 h-4 shrink-0" />
                    <span>Canjear Sobre: Revelar +2 Pistas Gratis</span>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-950/20 text-emerald-950 text-[11px] shrink-0 font-black">
                    100 XP
                  </span>
                </button>
              </div>

              {!canAffordPack && (
                <p className="text-[11px] text-amber-300/90 text-center">
                  Necesitas 100 XP para abrir un Sobre Selva Montana (tienes {playerState.xp} XP). ¡Suma XP en Avistamientos, Mapa o Diario!
                </p>
              )}
            </div>

            {/* Pack Opening Reveal Banner */}
            {packRevealResult && (
              <div className="p-3.5 rounded-2xl bg-emerald-950 border border-amber-400 text-white space-y-2 animate-fadeIn shadow-xl">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black text-amber-300 uppercase flex items-center gap-1.5">
                    <Award aria-hidden="true" className="w-4 h-4" />
                    ¡SOBRE SELVA MONTANA ABIERTO!
                  </span>
                  <button type="button"
                    onClick={() => setPackRevealResult(null)}
                    className="min-h-11 min-w-11 text-slate-400 hover:text-white text-xs"
                  >
                    ✕
                  </button>
                </div>

                {packRevealResult.mode === 'silhouettes' ? (
                  <>
                    <p className="text-[11px] text-emerald-200">
                      Se agregaron <strong>{packRevealResult.birds.length} nuevas siluetas</strong> a tu Catálogo de Aves (además de <strong>+2 pistas gratis</strong> para Silueta Misteriosa):
                    </p>
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      {packRevealResult.birds.map(b => (
                        <div
                          key={b.id}
                          className="p-2 rounded-xl bg-surface-900 border border-teal-500/60 text-center"
                        >
                          <div className="text-xl">{b.silhouetteIcon}</div>
                          <div className="text-[11px] font-black text-white leading-tight mt-1">
                            {b.commonName}
                          </div>
                          <div className="text-[11px] text-teal-300">#{b.catalogNumber}</div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-emerald-200">
                    ¡Has obtenido <strong>+2 Pistas Gratis</strong> automáticas! Cuando abras cualquier Silueta Misteriosa en la Guía, verás pistas adicionales reveladas sin perder bonificación de XP.
                  </p>
                )}

                {onOpenBirdsCatalog && (
                  <button type="button"
                    onClick={() => {
                      soundManager.playClick();
                      onClose();
                      onOpenBirdsCatalog();
                    }}
                    className="min-h-11 min-w-11 w-full py-2 rounded-xl game-btn-orange text-white text-[11px] font-black uppercase flex items-center justify-center gap-1.5 mt-1"
                  >
                    <Eye aria-hidden="true" className="w-3.5 h-3.5" />
                    <span>Ir al Catálogo de Aves Ahora</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
