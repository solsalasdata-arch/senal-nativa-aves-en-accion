import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../utils/i18n';
import { Button } from './ui';

type DownloadState =
  | { status: 'idle' | 'error' }
  | { status: 'progress' | 'complete'; completed: number; total: number };

export function FieldPackageDownload() {
  const { tx } = useLanguage();
  const [state, setState] = useState<DownloadState>({ status: 'idle' });
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  const download = async () => {
    if (cancel.current) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let channel: MessageChannel | undefined;
    const close = () => {
      disposed = true;
      clearTimeout(timer);
      channel?.port1.close();
      cancel.current = null;
    };
    const fail = () => {
      close();
      setState({ status: 'error' });
    };
    const waitForProgress = () => {
      clearTimeout(timer);
      timer = setTimeout(fail, 45_000);
    };
    cancel.current = close;
    setState({ status: 'progress', completed: 0, total: 0 });
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      if (disposed) return;
      if (!registration?.active) return fail();
      channel = new MessageChannel();
      channel.port1.onmessage = ({ data }: MessageEvent<DownloadState>) => {
        if (data.status === 'error') return fail();
        if (data.status === 'complete') close();
        else waitForProgress();
        setState(data);
      };
      waitForProgress();
      registration.active.postMessage({ type: 'DOWNLOAD_FIELD_PACKAGE' }, [channel.port2]);
    } catch {
      if (!disposed) fail();
    }
  };

  const message = state.status === 'progress'
    ? state.total
      ? tx(`Guardando recursos: ${state.completed} de ${state.total}.`, `Saving files: ${state.completed} of ${state.total}.`)
      : tx('Preparando descarga…', 'Preparing download…')
    : state.status === 'complete'
      ? tx('Paquete de campo listo en este dispositivo.', 'Field package ready on this device.')
      : state.status === 'error'
        ? tx('No se pudo completar la descarga. Revisá la conexión y el espacio libre, recargá si hace falta y volvé a intentar.', 'Download incomplete. Check your connection and free space, reload if needed, and try again.')
        : '';

  return <div className="rounded-xl border border-white/15 bg-surface-950 p-3">
    <p className="mb-2 text-xs text-ink-muted">{tx('Guardá fotos y cantos antes de entrar al parque (aprox. 85 MB). Usá Wi‑Fi si podés.', 'Save bird photos and calls before entering the park (about 85 MB). Use Wi‑Fi if you can.')}</p>
    <Button fullWidth variant="secondary" disabled={state.status === 'progress'} onClick={download}>
      {tx('Descargar paquete de campo (offline)', 'Download field package (offline)')}
    </Button>
    <p role="status" className="text-xs text-ink-muted empty:sr-only">{message}</p>
  </div>;
}
