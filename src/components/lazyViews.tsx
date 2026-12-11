import { lazy, Suspense, type ComponentType } from 'react';
import { useModalEscape } from './ui/useModalEscape';

function LoadingDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useModalEscape(true, onClose);
  return <div ref={dialogRef} tabIndex={-1} className="ui-overlay z-50 grid place-content-center gap-3 text-center" role="dialog" aria-modal="true" aria-label="Cargando">
    <p role="status">Cargando…</p>
    <button type="button" onClick={onClose}>Cancelar</button>
  </div>;
}

function onDemand<Props extends { isOpen: boolean; onClose: () => void }>(
  load: () => Promise<{ default: ComponentType<Props> }>
) {
  const View = lazy(load);
  return function OnDemandView(props: Props) {
    if (!props.isOpen) return null;
    return <Suspense fallback={<LoadingDialog onClose={props.onClose} />}>
      <View {...props} />
    </Suspense>;
  };
}

export const GoogleDriveModal = onDemand(async () => ({ default: (await import('./GoogleDriveModal')).GoogleDriveModal }));
export const SightingSimulationModal = onDemand(async () => ({ default: (await import('./SightingSimulationModal')).SightingSimulationModal }));
export const TriviaAndBirdGuideModal = onDemand(async () => ({ default: (await import('./TriviaAndBirdGuideModal')).TriviaAndBirdGuideModal }));
