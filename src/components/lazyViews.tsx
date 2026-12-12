import { Component, lazy, Suspense, useState, type ComponentType, type ReactNode } from 'react';
import { useModalEscape } from './ui/useModalEscape';

function LoadingDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useModalEscape(true, onClose);
  return <div ref={dialogRef} tabIndex={-1} className="ui-overlay z-50 grid place-content-center gap-3 text-center" role="dialog" aria-modal="true" aria-labelledby="lazy-loading-title">
    <h2 id="lazy-loading-title"><span role="status">Cargando…</span></h2>
    <button type="button" onClick={onClose}>Cancelar</button>
  </div>;
}

function LoadErrorDialog({ onClose, onRetry }: { onClose: () => void; onRetry: () => void }) {
  const dialogRef = useModalEscape(true, onClose);
  return <div ref={dialogRef} tabIndex={-1} className="ui-overlay z-50 grid place-content-center gap-3 p-4 text-center" role="alertdialog" aria-modal="true" aria-labelledby="lazy-error-title" aria-describedby="lazy-error-description">
    <h2 id="lazy-error-title">No se pudo cargar esta sección</h2>
    <p id="lazy-error-description">Revisá la conexión e intentá de nuevo. Si el error continúa, volvé a cargar la página.</p>
    <button type="button" onClick={onClose}>Cerrar</button>
    <button type="button" onClick={onRetry}>Reintentar</button>
  </div>;
}

class ModalLoadBoundary extends Component<{
  children: ReactNode; isOpen: boolean; onClose: () => void; onRetry: () => void;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, isOpen, onClose, onRetry } = this.props;
    if (!this.state.failed) return children;
    return isOpen ? <LoadErrorDialog onClose={onClose} onRetry={onRetry} /> : null;
  }
}

function onDemand<Props extends { isOpen: boolean; onClose: () => void }>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  keepMounted = false
) {
  type AttemptProps = { viewProps: Props; onRetry: () => void };
  const createView = () => lazy<ComponentType<AttemptProps>>(async () => {
    try {
      const { default: View } = await load();
      return { default: ({ viewProps }) => <View {...viewProps} /> };
    } catch {
      return { default: ({ viewProps, onRetry }) => viewProps.isOpen
        ? <LoadErrorDialog onClose={viewProps.onClose} onRetry={onRetry} /> : null };
    }
  });
  const InitialView = createView();
  return function OnDemandView(props: Props) {
    const [opened, setOpened] = useState(false);
    const [attempt, setAttempt] = useState({ key: 0, View: InitialView });
    if (keepMounted && props.isOpen && !opened) setOpened(true);
    if (!props.isOpen && !opened) return null;
    const { View } = attempt;
    const retry = () => setAttempt(previous => ({ key: previous.key + 1, View: createView() }));
    return <ModalLoadBoundary key={attempt.key} isOpen={props.isOpen} onClose={props.onClose} onRetry={retry}>
      <Suspense fallback={props.isOpen ? <LoadingDialog onClose={props.onClose} /> : null}>
        <View viewProps={props} onRetry={retry} />
      </Suspense>
    </ModalLoadBoundary>;
  };
}

export const GoogleDriveModal = onDemand(async () => ({ default: (await import('./GoogleDriveModal')).GoogleDriveModal }));
export const SightingSimulationModal = onDemand(async () => ({ default: (await import('./SightingSimulationModal')).SightingSimulationModal }));
export const TriviaAndBirdGuideModal = onDemand(async () => ({ default: (await import('./TriviaAndBirdGuideModal')).TriviaAndBirdGuideModal }), true);
