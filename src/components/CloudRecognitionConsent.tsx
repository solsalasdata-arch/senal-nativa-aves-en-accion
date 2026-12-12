import type { Ref } from 'react';
import { useLanguage } from '../utils/i18n';
import { Button } from './ui';

const consentKey = 'senial_nativa_cloud_recognition_consent_v1';

export function hasCloudRecognitionConsent(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? window.sessionStorage).getItem(consentKey) === 'accepted';
  } catch {
    return false;
  }
}

export function rememberCloudRecognitionConsent(storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? window.sessionStorage).setItem(consentKey, 'accepted');
  } catch {}
}

export function CloudRecognitionConsent({ dialogRef, onAccept, onDecline }: {
  dialogRef: Ref<HTMLDivElement>;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const { tx } = useLanguage();
  return <div className="ui-overlay z-50 grid place-items-center overflow-y-auto p-4">
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="cloud-recognition-title" aria-describedby="cloud-recognition-description" className="ui-card w-full max-w-sm space-y-4">
      <h2 id="cloud-recognition-title" className="text-xl font-semibold">{tx('¿Usar reconocimiento en la nube?', 'Use cloud recognition?')}</h2>
      <p id="cloud-recognition-description" className="text-sm text-ink">
        {tx('El escáner MindAR analiza las señales en tu dispositivo, pero ahora no está disponible. Si aceptás, la app enviará imágenes de la cámara o de la foto que elijas a Gemini de Google por internet para identificar el ave. Evitá encuadrar personas. Tu elección se recuerda solo en esta sesión.', 'MindAR analyzes signs on your device, but it is unavailable right now. If you accept, the app will send images from your camera or chosen photo over the internet to Google Gemini to identify the bird. Avoid framing people. Your choice is remembered only for this session.')}
      </p>
      <Button fullWidth variant="secondary" onClick={onDecline}>{tx('Salir sin enviar imágenes', 'Exit without sending images')}</Button>
      <Button fullWidth onClick={onAccept}>{tx('Aceptar y usar reconocimiento en la nube', 'Accept and use cloud recognition')}</Button>
    </div>
  </div>;
}
