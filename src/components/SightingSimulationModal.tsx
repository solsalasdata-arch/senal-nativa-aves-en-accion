import React, { useState, useRef, useEffect } from 'react';
import {
  Binoculars,
  X,
  Battery,
  ShieldCheck,
  Sparkles,
  Star,
  CheckCircle2,
  Volume2,
  Camera,
  RefreshCw,
  HelpCircle,
  Eye,
  Pause,
  ScanSearch,
  LoaderCircle
} from 'lucide-react';
import { soundManager } from '../utils/audio';
import { requestMobileCameraStream, switchToOtherCamera, countVideoInputs, isMindARTargetAvailable } from '../utils/camera';
import { findCatalogBird } from '../data/birdsData';
import { CatalogBird, PlayerProfile } from '../types/game';
import type { IdentifyBirdResult } from '../../api/identify-bird';
import { ToucanMindARViewer } from './ToucanMindARViewer';
import { CloudRecognitionConsent, hasCloudRecognitionConsent, rememberCloudRecognitionConsent } from './CloudRecognitionConsent';
import type { MindARActionResult } from '../utils/mindarProgress';
import { Button, ModalHeader } from './ui';
import { useModalEscape } from './ui/useModalEscape';
import { useLanguage } from '../utils/i18n';
import { SAVE_ERROR, SaveResult, SightingCapture, saveResultMessage } from '../utils/profileActions';

interface SightingSimulationModalProps {
  onMindARRegister: (targetIndex: number) => MindARActionResult;
  onMindARComplete: (targetIndex: number) => MindARActionResult;
  onMindARRetrySave: () => boolean;
  onMindARJournal: () => void;
  isOpen: boolean;
  onClose: () => void;
  playerProfile: PlayerProfile;
  onSightingSuccess: (capture: SightingCapture) => Promise<SaveResult> | void;
  onOpenQuizConsignas: () => void;
}

const XR_TUTORIAL_SEEN_KEY = 'senial_nativa_xr_tutorial_seen_v1';
const XR_MAX_SCAN_ATTEMPTS = 4;
const XR_SCAN_EXAMPLES = [
  { name: 'Chingolo', src: '/assets/aves/1-Chingolo.jpg', cue: 'Encuadre amplio' },
  { name: 'Benteveo', src: '/assets/aves/7-Benteveo.jpg', cue: 'Ave visible y enfocada' },
  { name: 'Hornero', src: '/assets/aves/14-Hornero.jpg', cue: 'Buena luz, poco fondo' }
];

type ScanState = 'scanning' | 'detected' | 'other_bird' | 'no_bird' | 'error' | 'no_camera';

const SCAN_LABELS: Record<ScanState, string> = {
  scanning: 'Buscando aves…',
  detected: '¡Especie detectada!',
  other_bird: 'Ave en proceso de carga',
  no_bird: 'No veo un ave',
  error: 'No se pudo identificar',
  no_camera: 'Activa la cámara'
};

const SCAN_HINTS: Record<ScanState, string> = {
  scanning: 'Apunta hacia un ave y espera…',
  detected: '',
  other_bird: 'Esta ave todavía no está en el catálogo',
  no_bird: 'No veo un ave. Apunta a una y busca de nuevo',
  error: 'No se pudo identificar ahora. Busca de nuevo',
  no_camera: 'Activa la cámara para identificar aves'
};


// The park's emblem bird is identified too, although it has no catalog card (number 000 in the API)
const XR_TUCAN: CatalogBird = {
  id: 'tucan-grande',
  catalogNumber: '',
  commonName: 'Tucán Grande',
  scientificName: 'Ramphastos toco',
  size: '55 - 63 cm',
  weight: '500 - 860 g',
  family: 'RAMPHASTIDAE',
  habitat: 'Selva Montana y Bosque de Transición de las Yungas',
  stratum: 'Dosel',
  conservationStatus: 'NA',
  presence: 'R',
  observationPossibility: 'M',
  beakDescription: 'Pico amarillo-anaranjado de 20 cm con punta negra',
  songDescription: 'Croar grave y resonante "grrr-ock"',
  plumageDescription: 'Cuerpo negro y babero blanco',
  cp: 2800,
  hp: '140 / 140 HP',
  hints: {
    size: '55 - 63 cm',
    habitat: 'Dosel',
    morphology: 'Pico enorme',
    loreOrFact: 'Ave insignia del Parque'
  },
  soundType: 'toucan',
  image: '/assets/aistudio/Toucan_perched_on_branch_8ab41bfc_230157f9.jpg',
  audioUrl: '/assets/aves/tucan-grande.mp3',
  silhouetteIcon: '🦜'
};

const birdLabel = (bird: CatalogBird) =>
  bird.catalogNumber ? `#${bird.catalogNumber} ${bird.commonName}` : bird.commonName;

export const SightingSimulationModal: React.FC<SightingSimulationModalProps> = ({
  isOpen,
  playerProfile,
  onMindARRegister,
  onMindARComplete,
  onMindARRetrySave,
  onMindARJournal,
  onClose,
  onSightingSuccess,
  onOpenQuizConsignas
}) => {
  // The XR viewer identifies the species from the camera image: null until a catalog bird is recognised
  const [arMode, setArMode] = useState<'checking' | 'ar' | 'consent' | 'legacy'>('checking');
  const cloudAllowed = useRef(false);
  const [detectedBird, setDetectedBird] = useState<CatalogBird | null>(null);
  const [scanState, setScanState] = useState<ScanState>('scanning');
  const [scanErrorDetail, setScanErrorDetail] = useState<string | null>(null);
  const [otherBirdName, setOtherBirdName] = useState('');
  const [isSongPlaying, setIsSongPlaying] = useState(false);
  const [canFlipCamera, setCanFlipCamera] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [useRealCamera, setUseRealCamera] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [nativePhotoUrl, setNativePhotoUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [focusSlider, setFocusSlider] = useState(85);
  const [isPhotoCapturing, setIsPhotoCapturing] = useState(false);
  const [showBirdInfoSheet, setShowBirdInfoSheet] = useState(false);
  const [cleanViewMode, setCleanViewMode] = useState(false);
  const [photoResult, setPhotoResult] = useState<{
    entryId: string;
    birdId: string;
    birdName: string;
    photoUrl: string;
  } | null>(null);
  const [selfChecks, setSelfChecks] = useState<string[]>([]);
  const [captureSave, setCaptureSave] = useState<SaveResult | null>(null);
  const [savingCapture, setSavingCapture] = useState(false);
  const captureLock = useRef(false);
  const captureSaveLock = useRef(false);
  const saveCapture = async () => {
    if (!photoResult || captureSaveLock.current || captureSave?.saved) return;
    captureSaveLock.current = true;
    setSavingCapture(true);
    try {
      const result = await onSightingSuccess({ entryId: photoResult.entryId, birdId: photoResult.birdId,
        photoUrl: photoResult.photoUrl, checks: selfChecks });
      setCaptureSave(result || { saved: false, status: 'unavailable', error: SAVE_ERROR });
      if (result && result.saved) soundManager.playSuccess();
    } catch { setCaptureSave({ saved: false, status: 'error', error: SAVE_ERROR }); }
    finally { captureSaveLock.current = false; setSavingCapture(false); }
  };

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanIdRef = useRef(0);
  const scanAbortRef = useRef<AbortController | null>(null);
  const scanRequestInFlightRef = useRef(false);
  const pendingScanIdRef = useRef<number | null>(null);
  const cameraStartingRef = useRef(false);
  const nativePhotoRef = useRef<string | null>(null);

  useEffect(() => {
    nativePhotoRef.current = nativePhotoUrl;
  }, [nativePhotoUrl]);

  const stopSong = () => {
    soundManager.stopCurrentAudio();
    setIsSongPlaying(false);
  };

  // Also invalidates an identification request that is still in flight
  const clearScanTimer = () => {
    scanIdRef.current += 1;
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  };

  // Current camera frame (or the photo taken with the phone camera) as a small JPEG
  const captureFrameForIdentification = async (): Promise<string | null> => {
    const video = videoRef.current;
    let source: HTMLVideoElement | HTMLImageElement | null = null;
    let sourceW = 0;
    let sourceH = 0;
    if (streamRef.current && video && video.readyState >= 2 && video.videoWidth > 0) {
      source = video;
      sourceW = video.videoWidth;
      sourceH = video.videoHeight;
    } else if (nativePhotoRef.current) {
      const photo = new Image();
      photo.src = nativePhotoRef.current;
      try {
        await photo.decode();
        source = photo;
        sourceW = photo.naturalWidth;
        sourceH = photo.naturalHeight;
      } catch {
        // unreadable photo
      }
    }
    if (!source || !sourceW || !sourceH) return null;

    const scale = Math.min(1, 640 / Math.max(sourceW, sourceH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(sourceW * scale);
    canvas.height = Math.round(sourceH * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  };

  const runScanAttempt = (scanId: number, attempt: number, missingFrames: number) => {
    if (!cloudAllowed.current) return;
    const delay = missingFrames > 0 ? 500 : attempt === 1 ? 900 : 2500;
    scanTimerRef.current = window.setTimeout(async () => {
      scanTimerRef.current = null;
      const frame = await captureFrameForIdentification();
      if (!cloudAllowed.current || scanIdRef.current !== scanId) return;
      if (!frame) {
        // Nothing to look at yet: wait while the camera is opening, otherwise ask for it
        if (missingFrames < (cameraStartingRef.current ? 12 : 2)) runScanAttempt(scanId, attempt, missingFrames + 1);
        else setScanState('no_camera');
        return;
      }

      if (scanRequestInFlightRef.current) {
        pendingScanIdRef.current = scanId;
        return;
      }

      let result: IdentifyBirdResult | null = null;
      let requestErrorDetail: string | null = null;
      const controller = new AbortController();
      scanAbortRef.current = controller;
      let timedOut = false;
      scanRequestInFlightRef.current = true;
      const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 25000);
      try {
        const res = await fetch('/api/identify-bird', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: frame }),
          signal: controller.signal
        });
        if (res.ok) result = (await res.json()) as IdentifyBirdResult;
        else if (res.status === 429) requestErrorDetail = 'Hay muchas consultas. Esperá un minuto y volvé a intentar.';
        else if (res.status === 413) requestErrorDetail = 'La imagen es demasiado grande. Elegí una más pequeña.';
        else if (res.status === 415) requestErrorDetail = 'El formato de la imagen no es válido. Usá JPEG, PNG o WebP.';
        else requestErrorDetail = res.status >= 500
          ? 'El servicio está ocupado. Esperá un momento y probá de nuevo.'
          : 'No se pudo procesar la imagen. Elegí otra foto o volvé a intentar.';
      } catch {
        requestErrorDetail = timedOut
          ? 'El reconocimiento tardó demasiado. Revisá la conexión e intentá de nuevo.'
          : !navigator.onLine
            ? 'No hay conexión. El reconocimiento necesita internet; probá cuando tengas señal.'
            : 'No se pudo conectar con el servicio. Revisá la conexión e intentá de nuevo.';
      } finally {
        window.clearTimeout(timeout);
        scanRequestInFlightRef.current = false;
        if (scanAbortRef.current === controller) scanAbortRef.current = null;
        const pendingId = pendingScanIdRef.current;
        pendingScanIdRef.current = null;
        if (pendingId !== null && pendingId === scanIdRef.current) runScanAttempt(pendingId, 1, 0);
      }
      if (scanIdRef.current !== scanId) return;

      if (!result) {
        setScanErrorDetail(requestErrorDetail ?? 'No llegó una respuesta del servicio. Revisá la conexión e intentá de nuevo.');
        setScanState('error');
        return;
      }
      setScanErrorDetail(null);
      if (result.kind === 'catalog') {
        const catalogNumber = result.catalogNumber;
        const bird =
          catalogNumber === '000' ? XR_TUCAN : findCatalogBird(catalogNumber);
        if (bird) {
          setDetectedBird(bird);
          setScanState('detected');
          soundManager.playSuccess();
          return;
        }
      }
      if (result.kind === 'catalog' || result.kind === 'other_bird') {
        setOtherBirdName(result.kind === 'other_bird' ? result.name : '');
        setScanState('other_bird');
        soundManager.playSuccess();
        return;
      }
      // No bird in view: look again a few times before asking the player to retry
      if (attempt < XR_MAX_SCAN_ATTEMPTS) runScanAttempt(scanId, attempt + 1, 0);
      else setScanState('no_bird');
    }, delay);
  };

  const startScan = () => {
    if (!cloudAllowed.current) return;
    clearScanTimer();
    setScanErrorDetail(null);
    stopSong();
    setDetectedBird(null);
    setShowBirdInfoSheet(false);
    setScanState('scanning');
    runScanAttempt(scanIdRef.current, 1, 0);
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setUseRealCamera(false);
  };

  const startCamera = async (mode: 'environment' | 'user' = facingMode, avoidDeviceId?: string) => {
    cameraStartingRef.current = true;
    try {
      setCameraError(null);
      setFacingMode(mode);

      let stream = await requestMobileCameraStream(mode, streamRef.current, videoRef.current);
      // Some phones ignore facingMode: if we got the same lens again, force the other one
      if (avoidDeviceId) {
        stream = await switchToOtherCamera(stream, avoidDeviceId, mode);
      }

      streamRef.current = stream;
      const actualFacing = stream.getVideoTracks()[0]?.getSettings?.().facingMode;
      if (actualFacing === 'user' || actualFacing === 'environment') {
        setFacingMode(actualFacing);
      }
      // Hide the flip button only when the device is known to have a single camera
      countVideoInputs().then((n) => setCanFlipCamera(n !== 1));
      setNativePhotoUrl(null);
      setUseRealCamera(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute('playsinline', 'true');
        videoRef.current.setAttribute('webkit-playsinline', 'true');
        videoRef.current.muted = true;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError('No se pudo abrir la cámara. Revisa el permiso del navegador o usa la cámara del teléfono.');
      setUseRealCamera(false);
    } finally {
      cameraStartingRef.current = false;
    }
  };

  const openCloudScanner = () => {
    cloudAllowed.current = true;
    let tutorialSeen = false;
    try {
      tutorialSeen = window.localStorage.getItem(XR_TUTORIAL_SEEN_KEY) === '1';
    } catch {}
    setArMode('legacy');
    setShowTutorial(!tutorialSeen);
    startCamera('environment');
    if (tutorialSeen) startScan();
  };

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    let readinessTimeout: number | undefined;
    if (isOpen) {
      setArMode('checking');
      readinessTimeout = window.setTimeout(() => controller.abort(), 6000);
      // Only MindAR or the legacy Gemini camera can own getUserMedia, never both.
      isMindARTargetAvailable(controller.signal).then((assetsReady) => {
        window.clearTimeout(readinessTimeout);
        if (cancelled) return;
        if (assetsReady) {
          clearScanTimer();
          stopCamera();
          setShowTutorial(false);
          setArMode('ar');
        } else if (hasCloudRecognitionConsent()) {
          openCloudScanner();
        } else setArMode('consent');
      });
    } else {
      setArMode('checking');
      stopCamera();
      clearScanTimer();
      stopSong();
      setDetectedBird(null);
      setShowTutorial(false);
      setPhotoResult(null);
      setNativePhotoUrl(null);
      setShowBirdInfoSheet(false);
      setCleanViewMode(false);
    }
    return () => {
      cancelled = true;
      cloudAllowed.current = false;
      window.clearTimeout(readinessTimeout);
      controller.abort();
      clearScanTimer();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleFlipCamera = () => {
    soundManager.playClick();
    const nextMode: 'environment' | 'user' = facingMode === 'environment' ? 'user' : 'environment';
    const currentDeviceId = streamRef.current?.getVideoTracks()[0]?.getSettings?.().deviceId;
    startCamera(nextMode, currentDeviceId);
    startScan();
  };

  const closeTutorial = () => {
    soundManager.playClick();
    try {
      window.localStorage.setItem(XR_TUTORIAL_SEEN_KEY, '1');
    } catch {
      // ignore
    }
    setShowTutorial(false);
    if (scanState !== 'detected') startScan();
  };

  const handleNativeFileCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        stopCamera();
        setCameraError(null);
        setNativePhotoUrl(reader.result);
        nativePhotoRef.current = reader.result;
        startScan();
      }
    };
    reader.readAsDataURL(file);
  };

  const { tx } = useLanguage();
  const checkingRef = useModalEscape(isOpen && arMode === 'checking', onClose);
  const consentRef = useModalEscape(isOpen && arMode === 'consent', onClose);
  const dialogRef = useModalEscape(isOpen && arMode === 'legacy', () => {
    if (photoResult) setPhotoResult(null);
    else if (showTutorial) closeTutorial();
    else if (showBirdInfoSheet && !cleanViewMode && detectedBird) setShowBirdInfoSheet(false);
    else onClose();
  });

  if (!isOpen) return null;
  if (arMode === 'checking') return (
    <div ref={checkingRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="scanner-loading-title" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-forest-950 p-6 text-sm text-ink">
      <h2 id="scanner-loading-title" className="sr-only">{tx('Escáner de aves', 'Bird scanner')}</h2>
      <LoaderCircle aria-hidden="true" className="h-8 w-8 animate-spin text-action-turquoise" />
      <p role="status">{tx('Preparando escáner…', 'Preparing scanner…')}</p>
      <Button variant="ghost" onClick={onClose}>{tx('Salir', 'Exit')}</Button>
    </div>
  );
  if (arMode === 'ar') return <ToucanMindARViewer onClose={onClose} profile={playerProfile} onRegister={onMindARRegister} onComplete={onMindARComplete} onRetrySave={onMindARRetrySave} onJournal={onMindARJournal} />;
  if (arMode === 'consent') return <CloudRecognitionConsent dialogRef={consentRef} onDecline={onClose} onAccept={() => {
    rememberCloudRecognitionConsent();
    openCloudScanner();
  }} />;

  const toggleBirdSong = () => {
    if (!detectedBird) return;
    if (isSongPlaying) {
      soundManager.pauseCurrentAudio();
      setIsSongPlaying(false);
      return;
    }
    setIsSongPlaying(true);
    if (!soundManager.resumeCurrentAudio()) {
      soundManager.playBirdSound(detectedBird.audioUrl || detectedBird.id, () => setIsSongPlaying(false));
    }
  };

  const loadImage = (src: string): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src.includes('%') || src.startsWith('data:') ? src : encodeURI(src);
    });

  // Handle Foto Perfecta Capture (draws live <video> frame + bird AR overlay onto <canvas>)
  const handleShutterCapture = async () => {
    if (!detectedBird || captureLock.current) return;
    captureLock.current = true;
    const activeBirdData = detectedBird;
    stopSong();
    soundManager.playShutter();
    setIsPhotoCapturing(true);

    let finalPhotoUrl = '';

    try {
      const canvas = canvasRef.current || document.createElement('canvas');
      const width = 540;
      const height = 720;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        let drewBase = false;
        if (useRealCamera && videoRef.current && videoRef.current.readyState >= 2) {
          const vid = videoRef.current;
          const vw = vid.videoWidth || width;
          const vh = vid.videoHeight || height;
          const scale = Math.max(width / vw, height / vh);
          const sw = width / scale;
          const sh = height / scale;
          const sx = (vw - sw) / 2;
          const sy = (vh - sh) / 2;

          ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, width, height);
          drewBase = true;
        } else if (nativePhotoUrl) {
          const nativeImg = await loadImage(nativePhotoUrl);
          if (nativeImg) {
            ctx.drawImage(nativeImg, 0, 0, width, height);
            drewBase = true;
          }
        }

        if (!drewBase) {
          const grad = ctx.createLinearGradient(0, 0, 0, height);
          grad.addColorStop(0, '#073B32');
          grad.addColorStop(1, '#0F172A');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, width, height);
        }

        const birdImg = await loadImage(activeBirdData.image);
        if (birdImg) {
          const boxSize = 230;
          const bx = (width - boxSize) / 2;
          const by = (height - boxSize) / 2;
          const pad = 12;

          // Rounded card container without circular clipping so the full bird is visible
          ctx.save();
          ctx.fillStyle = 'rgba(12, 35, 30, 0.78)';
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 4;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(bx, by, boxSize, boxSize, 22);
          } else {
            ctx.rect(bx, by, boxSize, boxSize);
          }
          ctx.fill();
          ctx.stroke();

          // Draw bird with object-fit: contain inside padded box
          const availW = boxSize - pad * 2;
          const availH = boxSize - pad * 2;
          const imgW = birdImg.naturalWidth || birdImg.width || boxSize;
          const imgH = birdImg.naturalHeight || birdImg.height || boxSize;
          const containScale = Math.min(availW / imgW, availH / imgH);
          const drawW = imgW * containScale;
          const drawH = imgH * containScale;
          const dx = bx + (boxSize - drawW) / 2;
          const dy = by + (boxSize - drawH) / 2;

          ctx.drawImage(birdImg, dx, dy, drawW, drawH);
          ctx.restore();
        }

        ctx.fillStyle = 'rgba(2, 6, 23, 0.8)';
        ctx.fillRect(0, height - 90, width, 90);
        ctx.fillStyle = '#FDE047';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          birdLabel(activeBirdData),
          width / 2,
          height - 50
        );
        ctx.fillStyle = '#5EEAD4';
        ctx.font = '13px sans-serif';
        ctx.fillText(
          `${activeBirdData.scientificName} · Parque Botánico Barón Schuel`,
          width / 2,
          height - 24
        );

        finalPhotoUrl = canvas.toDataURL('image/jpeg', 0.92);
      }
      if (!finalPhotoUrl) throw new Error('No se pudo crear la composición');
      setSelfChecks([]);
      setCaptureSave(null);
      setPhotoResult({
        entryId: crypto.randomUUID(),
        birdId: activeBirdData.id,
        birdName: activeBirdData.commonName,
        photoUrl: finalPhotoUrl
      });

    } catch {
      setCameraError('No se pudo crear la composición. Reintentá la captura.');
    } finally {
      setIsPhotoCapturing(false);
      captureLock.current = false;
    }
  };

  return (
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="xr-sighting-title" className="ui-overlay z-50 flex items-center justify-center sm:p-3 animate-fadeIn">
      {/* Hidden Canvas & Native Mobile Camera Input Fallback */}
      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleNativeFileCapture}
        className="hidden"
      />

      <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-surface-900 text-ink sm:max-h-[94dvh] sm:max-w-md sm:rounded-3xl sm:border sm:border-white/20 shadow-xl">
        <div className="pt-safe shrink-0 bg-forest-950"><ModalHeader titleId="xr-sighting-title" title={`XR AVISTAMIENTO${detectedBird?.catalogNumber ? ` · #${detectedBird.catalogNumber}` : ''}`} subtitle="Flash: OFF · Cuidá la fauna" icon={<Binoculars aria-hidden="true" className="h-5 w-5" />} onClose={() => {
                soundManager.playClick();
                stopCamera();
                clearScanTimer();
                stopSong();
                onClose();
              }} /></div>

        {/* Dedicated Non-Overlapping Camera Controls Bar (Flex with gap-2, no conflicting absolute positions) */}
        <div className="relative z-30 px-3 py-1.5 bg-surface-900 border-b border-teal-900/60 flex items-center justify-between gap-2">
          {canFlipCamera ? (
            <button
              type="button"
              onClick={handleFlipCamera}
              className="min-h-11 min-w-11 px-2.5 py-1 rounded-full bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-[11px] border border-slate-900 shadow flex items-center gap-1 active:scale-95 transition-all cursor-pointer shrink-0"
              title="Cambiar entre cámara trasera y delantera"
            >
              <RefreshCw aria-hidden="true" className="w-3 h-3 stroke-[2.5]" />
              <span>Girar ({facingMode === 'environment' ? 'Trasera' : 'Delantera'})</span>
            </button>
          ) : (
            <span className="text-[11px] font-bold text-teal-300/80 truncate">
              {useRealCamera ? 'Cámara activa' : 'Cámara apagada'}
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              soundManager.playClick();
              setShowTutorial(true);
            }}
            className="min-h-11 min-w-11 ml-auto px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-amber-300 font-black text-[11px] border border-amber-400/60 shadow flex items-center gap-1 active:scale-95 transition-all cursor-pointer shrink-0"
            title="Ver cómo se usa el avistamiento"
          >
            <HelpCircle aria-hidden="true" className="w-3 h-3" />
            <span>Ayuda</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!useRealCamera) {
                startCamera(facingMode);
                startScan();
              }
              else fileInputRef.current?.click();
            }}
            className="min-h-11 min-w-11 px-2.5 py-1 rounded-full bg-teal-600 hover:bg-teal-500 text-white font-black text-[11px] border border-teal-300 shadow flex items-center gap-1 active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <Camera aria-hidden="true" className="w-3 h-3" />
            <span>{useRealCamera ? 'Cámara Nativa' : 'Activar Cámara'}</span>
          </button>
        </div>

        {/* Clean Unobstructed Camera Viewport (>80% free area) */}
        <div className="relative flex-1 bg-black overflow-hidden flex items-center justify-center">
          {/* Live Video Feed with Mandatory Mobile Attributes OR Native Photo OR Illustrated Backdrop */}
          {useRealCamera ? (
            <video
              ref={(el) => {
                videoRef.current = el;
                if (el && streamRef.current && el.srcObject !== streamRef.current) {
                  el.srcObject = streamRef.current;
                  el.setAttribute('playsinline', 'true');
                  el.setAttribute('webkit-playsinline', 'true');
                  el.muted = true;
                  el.play().catch(() => {});
                }
              }}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : nativePhotoUrl ? (
            <img
              src={nativePhotoUrl}
              alt="Captura de cámara del teléfono"
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <img
              src="/assets/aistudio/Botanical_park_start_screen_logo_546dfb3b_47fb3d00.jpg"
              alt="Fondo XR Yungas"
              className={`absolute inset-0 w-full h-full object-cover transition-all duration-300 ${
                focusSlider >= 65 && focusSlider <= 95 ? 'blur-none' : 'blur-[2px]'
              }`}
            />
          )}

          {/* Binocular view: everything outside the two overlapping lenses is blacked out */}
          <svg
            className="absolute inset-0 w-full h-full z-10 pointer-events-none"
            viewBox="0 0 200 150"
            preserveAspectRatio="xMidYMid meet"
            aria-hidden="true"
          >
            <defs>
              <mask id="xrBinocularMask" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="4200" height="4200">
                <rect x="-2000" y="-2000" width="4200" height="4200" fill="white" />
                <circle cx="75" cy="75" r="72" fill="black" />
                <circle cx="125" cy="75" r="72" fill="black" />
              </mask>
              <radialGradient id="xrLensShade">
                <stop offset="72%" stopColor="#000" stopOpacity="0" />
                <stop offset="93%" stopColor="#000" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#000" stopOpacity="0.95" />
              </radialGradient>
              <clipPath id="xrLeftHalf">
                <rect x="-2000" y="-2000" width="2100" height="4200" />
              </clipPath>
              <clipPath id="xrRightHalf">
                <rect x="100" y="-2000" width="2100" height="4200" />
              </clipPath>
            </defs>
            <circle cx="75" cy="75" r="72" fill="url(#xrLensShade)" clipPath="url(#xrLeftHalf)" />
            <circle cx="125" cy="75" r="72" fill="url(#xrLensShade)" clipPath="url(#xrRightHalf)" />
            <rect x="-2000" y="-2000" width="4200" height="4200" fill="#000" mask="url(#xrBinocularMask)" />
          </svg>

          {cameraError && !useRealCamera && !cleanViewMode && (
            <div className="absolute top-2.5 inset-x-3 z-30 bg-surface-950 border border-amber-500/60 rounded-xl p-2 flex items-center justify-between gap-2 text-[11px] text-amber-200 pointer-events-auto">
              <span role="alert" className="leading-tight">{cameraError}</span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-11 min-w-11 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 font-black shrink-0"
              >
                📷 Usar Teléfono
              </button>
            </div>
          )}

          {/* Flash Shutter Animation */}
          {isPhotoCapturing && (
            <div className="absolute inset-0 bg-white z-40  opacity-90" />
          )}

          {/* HUD CORNERS (Hidden in Clean View Mode) */}
          {!cleanViewMode && (
            <div className="absolute inset-3 pointer-events-none z-20 flex flex-col justify-between">
              <div className="flex justify-between">
                <div className="w-5 h-5 border-t-2 border-l-2 border-teal-300/60 rounded-tl-md" />
                <div className="w-5 h-5 border-t-2 border-r-2 border-teal-300/60 rounded-tr-md" />
              </div>
              <div className="flex justify-between">
                <div className="w-5 h-5 border-b-2 border-l-2 border-teal-300/60 rounded-bl-md" />
                <div className="w-5 h-5 border-b-2 border-r-2 border-teal-300/60 rounded-br-md" />
              </div>
            </div>
          )}

          {/* CENTER OF VIEWPORT: Subtle & Transparent Reticle with Moderate-Sized Perched Bird */}
          <div className="relative z-20 flex flex-col items-center justify-center pointer-events-none">
            <div className="relative w-28 h-28 flex items-center justify-center">
              {/* Subtle transparent crosshair reticle */}
              <div className="absolute inset-0 rounded-full border border-sky-300/45 border-dashed" />
              <div className="absolute w-full h-[1px] bg-sky-300/25" />
              <div className="absolute h-full w-[1px] bg-sky-300/25" />

              {detectedBird ? (
                <div
                  className="w-22 h-22 rounded-2xl border border-sky-300/70 shadow-lg flex items-center justify-center overflow-visible animate-fadeIn"
                  style={{ backgroundColor: 'rgba(12, 35, 30, 0.55)', padding: '5px' }}
                >
                  <img
                    src={encodeURI(detectedBird.image)}
                    alt={detectedBird.commonName}
                    style={{ objectPosition: detectedBird.imageFocus || 'center' }}
                    className="w-full h-full object-cover rounded-xl drop-shadow-[0_4px_10px_rgba(0,0,0,0.8)]"
                  />
                </div>
              ) : scanState === 'scanning' ? (
                <div className="absolute inset-2 rounded-full border border-amber-300/80 " />
              ) : null}
            </div>
            <span
              className={`mt-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wide border shadow ${
                detectedBird
                  ? 'bg-emerald-400 text-slate-950 border-slate-900'
                  : 'bg-surface-950 text-amber-300 border-amber-400/60'
              }`}
            >
              {SCAN_LABELS[scanState]}
            </span>
          </div>

          {/* COLLAPSIBLE TECHNICAL / RPG SHEET (Only visible when player taps "ℹ️ Ver Ficha") */}
          {showBirdInfoSheet && !cleanViewMode && detectedBird && (
            <div className="absolute bottom-13 inset-x-3 z-30 bg-surface-950  rounded-2xl p-3 border border-sky-400 shadow-2xl text-[11px] text-slate-200 space-y-1.5 animate-fadeIn pointer-events-auto">
              <div className="flex items-center justify-between border-b border-sky-800 pb-1 gap-2">
                <div className="min-w-0">
                  <span className="font-black text-xs text-white block truncate">
                    {birdLabel(detectedBird)}
                  </span>
                  <span className="text-[11px] italic text-teal-300 block truncate">
                    {detectedBird.scientificName}
                  </span>
                  <p className="text-[11px] text-amber-200">Identificación sugerida por IA (Gemini) · puede contener errores</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/50 font-extrabold text-amber-300 text-[11px]">
                    PC {detectedBird.cp} · {detectedBird.hp}
                  </span>
                  <button aria-label="Cerrar"
                    type="button"
                    onClick={() => setShowBirdInfoSheet(false)}
                    className="min-h-11 min-w-11 w-6 h-6 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-600 cursor-pointer"
                  >
                    <X aria-hidden="true" className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded-md bg-teal-950 border border-teal-600/50 text-teal-200 font-bold">
                  Estrato: {detectedBird.stratum}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-surface-900 border border-slate-700 text-emerald-300 font-bold">
                  Peso: {detectedBird.weight} · Tamaño: {detectedBird.size}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-surface-900 border border-slate-700 text-amber-300 font-bold">
                  Familia: {detectedBird.family}
                </span>
              </div>

              <div className="text-[11px] text-teal-200">
                <span className="text-slate-400 font-semibold">Hábitat:</span> {detectedBird.habitat}
              </div>

              <div className="text-[11px] text-slate-300 pt-1 border-t border-slate-800 leading-snug space-y-0.5">
                <div>• {detectedBird.beakDescription}</div>
                <div>• {detectedBird.songDescription}</div>
                <div>• {detectedBird.plumageDescription}</div>
              </div>
            </div>
          )}

          {/* BOTTOM EDGE OF VIEWPORT: Compact Pill with Focused Bird Name + "ℹ️ Ver Ficha" + "👁️ Limpiar Pantalla" */}
          {detectedBird && <p className="absolute bottom-16 inset-x-3 z-30 rounded-xl bg-surface-950 p-2 text-[11px] text-amber-200">Identificación sugerida por IA (Gemini) · puede contener errores</p>}
          {scanState === 'error' && scanErrorDetail && !showTutorial && <p role="alert" className="absolute top-12 inset-x-3 z-30 rounded-xl border border-rose-400/60 bg-surface-950 p-2 text-center text-[11px] text-rose-100">{scanErrorDetail}</p>}
          <div className="absolute bottom-2 inset-x-2.5 z-30 flex items-center justify-between gap-1.5 pointer-events-auto">
            {!cleanViewMode ? (
              <div className="flex-1 min-w-0 px-2.5 py-1.5 rounded-full bg-surface-950  border border-teal-500/60 shadow-lg flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      detectedBird ? 'bg-emerald-400' : 'bg-amber-400 '
                    }`}
                  />
                  <span className="text-[11px] font-black text-white truncate">
                    {detectedBird
                      ? birdLabel(detectedBird)
                      : SCAN_HINTS[scanState]}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!detectedBird}
                    onClick={() => {
                      soundManager.playClick();
                      setShowBirdInfoSheet((prev) => !prev);
                    }}
                    className={`min-h-11 min-w-11 px-2 py-0.5 disabled:opacity-40 disabled:cursor-default rounded-full text-[11px] font-black border transition-all cursor-pointer ${
                      showBirdInfoSheet
                        ? 'bg-sky-400 text-slate-950 border-white'
                        : 'bg-sky-950/90 text-sky-200 border-sky-400/60 hover:bg-sky-900'
                    }`}
                  >
                    ℹ️ {showBirdInfoSheet ? 'Ocultar Ficha' : 'Ver Ficha'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundManager.playClick();
                      setCleanViewMode(true);
                      setShowBirdInfoSheet(false);
                    }}
                    className="min-h-11 min-w-11 px-2 py-0.5 rounded-full bg-slate-800/90 hover:bg-slate-700 text-teal-200 text-[11px] font-black border border-teal-500/40 cursor-pointer"
                    title="Limpiar Pantalla / Modo Visor Limpio"
                  >
                    👁️ Limpiar
                  </button>
                </div>
              </div>
            ) : (
              <div className="ml-auto">
                <button
                  type="button"
                  onClick={() => {
                    soundManager.playClick();
                    setCleanViewMode(false);
                  }}
                  className="min-h-11 min-w-11 px-3 py-1 rounded-full bg-surface-950 hover:bg-surface-900 text-amber-300 text-[11px] font-black border border-amber-400/60 shadow-lg cursor-pointer"
                >
                  👁️ Mostrar HUD
                </button>
              </div>
            )}
          </div>

          {/* A real bird that is not one of the loaded species */}
          {scanState === 'other_bird' && !photoResult && !showTutorial && (
            <div className="pb-safe min-h-0 absolute inset-0 z-40 bg-surface-950 backdrop-blur-sm flex items-center justify-center p-3 animate-fadeIn pointer-events-auto overflow-y-auto">
              <div className="w-full max-w-xs bg-surface-900 border border-amber-400 rounded-3xl p-4 shadow-2xl text-center text-slate-100 my-auto">
                <div className="w-12 h-12 mx-auto rounded-full bg-amber-400 text-slate-950 flex items-center justify-center border border-slate-900">
                  <Sparkles aria-hidden="true" className="w-6 h-6" />
                </div>
                <h4 className="mt-2 text-sm font-black text-amber-300 uppercase tracking-wide">
                  ¡Felicitaciones, explorador!
                </h4>
                <p className="mt-1.5 text-xs text-slate-100 leading-snug">
                  {otherBirdName ? `Viste un ave (${otherBirdName}) que` : 'Viste un ave que'} todavía no está en
                  nuestro catálogo: hay aves en proceso de carga.
                </p>
                <p className="mt-1.5 text-[11px] text-teal-200 leading-snug">
                  Gracias por seguir aportando al catálogo de aves del Parque Botánico.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    soundManager.playClick();
                    startScan();
                  }}
                  className="min-h-11 min-w-11 w-full mt-3 py-2.5 rounded-xl game-btn-orange text-white text-xs font-black cursor-pointer"
                >
                  SEGUIR BUSCANDO
                </button>
              </div>
            </div>
          )}

          {/* TUTORIAL: 3 short steps, shown the first time and from "¿Cómo se usa?" */}
          {showTutorial && !photoResult && (
            <div className="pb-safe min-h-0 absolute inset-0 z-40 bg-surface-950 backdrop-blur-sm flex items-center justify-center p-3 animate-fadeIn pointer-events-auto overflow-y-auto">
              <div className="w-full max-w-xs bg-surface-900 border border-teal-400 rounded-3xl p-3.5 shadow-2xl text-slate-100 my-auto">
                <h4 className="text-sm font-black text-white text-center uppercase tracking-wide">
                  ¿Cómo avistar un ave?
                </h4>
                <p className="mt-1 text-center text-[11px] text-slate-300">Para ayudar a la IA: acercá el encuadre sin invadir al ave, buscá buena luz y evitá ramas que la tapen.</p>
                <div className="mt-2 grid grid-cols-3 gap-1.5" aria-label="Referencias visuales de aves bien encuadradas">
                  {XR_SCAN_EXAMPLES.map((example) => (
                    <figure key={example.name} className="min-w-0 rounded-xl border border-teal-800/60 bg-slate-800 p-1">
                      <img src={example.src} alt={`Referencia de encuadre: ${example.name}`} className="h-16 w-full rounded-lg object-cover" loading="lazy" />
                      <figcaption className="mt-1 text-center text-[9px] leading-tight text-teal-100">{example.name}<br />{example.cue}</figcaption>
                    </figure>
                  ))}
                </div>
                <ol className="mt-2.5 space-y-2">
                  {[
                    {
                      icon: <Binoculars aria-hidden="true" className="w-4 h-4" />,
                      title: 'Apunta',
                      text: 'Mira por los binoculares hacia los árboles.'
                    },
                    {
                      icon: <ScanSearch aria-hidden="true" className="w-4 h-4" />,
                      title: 'Espera',
                      text: 'El visor detecta el ave y te dice qué especie es.'
                    },
                    {
                      icon: <Camera aria-hidden="true" className="w-4 h-4" />,
                      title: 'Toma la foto',
                      text: 'Toca el botón blanco y queda guardada en tu catálogo.'
                    }
                  ].map((step, idx) => (
                    <li
                      key={step.title}
                      className="flex items-center gap-2.5 p-2 rounded-2xl bg-teal-950/60 border border-teal-800/50"
                    >
                      <span className="w-8 h-8 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 border border-slate-900">
                        {step.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-black text-amber-300">
                          {idx + 1}. {step.title}
                        </div>
                        <div className="text-[11px] text-slate-200 leading-snug">{step.text}</div>
                      </div>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  onClick={closeTutorial}
                  className="min-h-11 min-w-11 w-full mt-3 py-2.5 rounded-xl game-btn-orange text-white text-xs font-black cursor-pointer"
                >
                  ¡ENTENDIDO!
                </button>
              </div>
            </div>
          )}

          {/* POPUP DE RESULTADO DE "FOTO PERFECTA" */}
          {photoResult && (
            <div className="absolute inset-0 z-50 bg-surface-950 overflow-y-auto flex flex-col items-center p-4 text-center animate-fadeIn">
              <div
                className="w-27 h-36 rounded-2xl border border-amber-400 mb-2 shadow-xl flex items-center justify-center overflow-hidden"
                style={{ backgroundColor: 'rgba(12, 35, 30, 0.85)' }}
              >
                <img
                  src={photoResult.photoUrl}
                  alt={photoResult.birdName}
                  className="w-full h-full object-cover"
                />
              </div>

              <h4 className="text-base font-black text-white uppercase tracking-wide">
                FOTO PERFECTA · AUTOEVALUACIÓN
              </h4>
              <p className="text-xs text-amber-300 font-bold mb-2">{photoResult.birdName}</p>

              {/* Star Rating Display */}
              <div className="flex items-center justify-center gap-1.5 mb-3">
                {[1, 2, 3].map((starIdx) => (
                  <Star aria-hidden="true"
                    key={starIdx}
                    className={`w-7 h-7 ${
                      starIdx <= Math.max(1, selfChecks.length)
                        ? 'text-amber-400 fill-amber-400 filter drop-shadow-[0_0_8px_rgba(251,191,36,0.8)]'
                        : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>

              <div className="w-full max-w-xs bg-surface-900 border border-teal-700/60 rounded-2xl p-3 text-left text-xs space-y-1.5 mb-4">
                <div className="text-[11px] font-bold text-teal-300 uppercase">Autoevaluación educativa</div>
                <p>Autoevaluación declarada · la app no analiza la calidad de la foto</p>
                {['Mantuve distancia respetuosa', 'No usé flash', 'El ave quedó centrada en el encuadre'].map(check => (
                  <label key={check} className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" checked={selfChecks.includes(check)} disabled={savingCapture || captureSave?.saved}
                      onChange={e => setSelfChecks(prev => e.target.checked ? [...prev, check] : prev.filter(c => c !== check))} />
                    {check}
                  </label>
                ))}
                <p className="text-amber-200">Fotografía interactiva · composición ilustrativa — no es evidencia de que el ave estuvo frente a la cámara</p>
                <p>Identificación sugerida por IA (Gemini) · puede contener errores</p>
              </div>
              <button type="button" disabled={savingCapture || captureSave?.saved} onClick={saveCapture}
                className="min-h-11 w-full rounded-xl game-btn-orange text-white text-xs font-bold">
                {savingCapture ? 'Guardando…' : captureSave?.saved ? 'Guardado' : 'Guardar fotografía y registro'}
              </button>
              {captureSave && <p role={captureSave.saved ? 'status' : 'alert'} className="text-xs text-white my-2">{saveResultMessage(captureSave)}</p>}

              <div className="w-full flex gap-2">
                <button type="button"
                  disabled={savingCapture}
                  onClick={() => {
                    soundManager.playClick();
                    setPhotoResult(null);
                    startScan();
                  }}
                  className="min-h-11 min-w-11 flex-1 py-3 rounded-2xl bg-slate-800 text-slate-200 text-xs font-bold hover:bg-slate-700"
                >
                  Seguir en XR
                </button>
                <button type="button"
                  disabled={savingCapture}
                  onClick={() => {
                    soundManager.playClick();
                    setPhotoResult(null);
                    onOpenQuizConsignas();
                  }}
                  className="min-h-11 min-w-11 flex-1 py-3 rounded-2xl game-btn-orange text-white text-xs font-black"
                >
                  Ir a las 5 Consignas
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Controls Bar: search another bird, shutter, bird song play/pause and 5 Consignas Button */}
        {!photoResult && (
          <div className="pb-safe p-2.5 bg-surface-950 border-t border-teal-900/80 space-y-2">
            {/* Top row of bottom controls: search another bird and camera switch */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  soundManager.playClick();
                  startScan();
                }}
                className="min-h-11 min-w-11 flex items-center gap-1 text-[11px] font-bold text-slate-950 px-2.5 py-1 rounded-xl bg-sky-400 hover:bg-sky-300 border border-slate-900 shadow-md cursor-pointer active:scale-95 transition-all"
                title="Volver a buscar un ave con el visor"
              >
                <ScanSearch aria-hidden="true" className="w-3.5 h-3.5" />
                <span>
                  {detectedBird ? 'Buscar otra ave' : scanState === 'scanning' ? 'Buscando…' : 'Buscar de nuevo'}
                </span>
              </button>

              {/* Camera mode toggle */}
              <button type="button"
                onClick={() => {
                  soundManager.playClick();
                  if (useRealCamera) stopCamera();
                  else startCamera();
                  startScan();
                }}
                className="min-h-11 min-w-11 flex items-center gap-1 text-[11px] text-teal-300 px-2.5 py-1 rounded-xl bg-surface-900 border border-teal-800/60 hover:text-white cursor-pointer"
              >
                <RefreshCw aria-hidden="true" className="w-3 h-3 text-teal-400" />
                <span>{useRealCamera ? 'Modo Selva XR' : 'Activar Cámara'}</span>
              </button>
            </div>

            {/* Shutter Section (Botón circular blanco de obturador abajo al centro) */}
            <div className="flex items-center justify-between pt-0.5">
              <div className="text-[11px] text-teal-300 font-semibold flex items-center gap-1">
                <Eye aria-hidden="true" className="w-3.5 h-3.5 text-amber-400" />
                <span>Efecto visual:</span>
                <input
                  type="range"
                  min="30"
                  max="100"
                  value={focusSlider}
                  onChange={(e) => setFocusSlider(Number(e.target.value))}
                  className="w-20 accent-amber-400 cursor-pointer"
                />
              </div>

              {/* WHITE CIRCULAR SHUTTER BUTTON */}
              <button type="button" aria-label="Tomar Foto Perfecta"
                onClick={handleShutterCapture}
                disabled={!detectedBird || isPhotoCapturing}
                className="min-h-11 min-w-11 w-14 h-14 rounded-full bg-white p-1 border-4 border-slate-900 shadow-[0_0_20px_rgba(255,255,255,0.4)] flex items-center justify-center hover:scale-105 active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-default disabled:hover:scale-100"
                title="Tomar Foto Perfecta"
              >
                <div className="w-10 h-10 rounded-full border border-slate-400 bg-slate-100 flex items-center justify-center">
                  <div className="w-7 h-7 rounded-full bg-white shadow-inner" />
                </div>
              </button>

              {/* Bird song: one button to play and to pause it */}
              <button
                type="button"
                onClick={toggleBirdSong}
                disabled={!detectedBird}
                className={`min-h-11 min-w-11 flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-xl border cursor-pointer disabled:opacity-40 disabled:cursor-default ${
                  isSongPlaying
                    ? 'bg-amber-400 text-slate-950 border-slate-900 font-black'
                    : 'bg-surface-900 text-teal-300 border-teal-800/60 hover:border-teal-400'
                }`}
                title={isSongPlaying ? 'Pausar el canto' : 'Escuchar el canto del ave detectada'}
              >
                {isSongPlaying ? (
                  <Pause aria-hidden="true" className="w-3.5 h-3.5" />
                ) : (
                  <Volume2 aria-hidden="true" className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>{isSongPlaying ? 'Pausar' : 'Canto'}</span>
              </button>
            </div>

            {/* Button: "Responder las 5 Consignas del Tucán" */}
            <button type="button"
              onClick={() => {
                soundManager.playClick();
                onOpenQuizConsignas();
              }}
              className="min-h-11 min-w-11 w-full py-2 rounded-2xl game-btn-orange text-white font-black text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer"
            >
              <HelpCircle aria-hidden="true" className="w-4 h-4 text-amber-200" />
              <span>RESPONDER LAS 5 CONSIGNAS DEL TUCÁN</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
