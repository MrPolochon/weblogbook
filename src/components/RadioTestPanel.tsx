'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RadioCheck, RadioCheckState } from '@/lib/radio-check';
import { radioDesktop } from '@/lib/radio-desktop';

export default function RadioTestPanel({ inputId, outputId, volume, onBusy, onOutputFallback }: {
  inputId: string; outputId: string; volume: number;
  onBusy: (busy: boolean) => void;
  onOutputFallback: (id: string) => void;
}) {
  const check = useRef<RadioCheck | null>(null);
  const [state, setState] = useState<RadioCheckState>({ phase: 'idle', message: 'Parle cinq secondes, puis écoute le retour du serveur.' });
  const [notice, setNotice] = useState('');
  const busy = ['preparing', 'connecting', 'recording', 'returning'].includes(state.phase);
  useEffect(() => { onBusy(busy); }, [busy, onBusy]);
  useEffect(() => () => { check.current?.close(); onBusy(false); }, [onBusy]);
  useEffect(() => { check.current?.setVolume(volume); }, [volume]);
  useEffect(() => { void check.current?.selectOutput(outputId); }, [outputId]);
  const stop = useCallback(() => {
    check.current?.close(); check.current = null;
    setState({ phase: 'idle', message: 'Test arrêté, microphone coupé.' });
  }, []);
  useEffect(() => {
    const stopHidden = () => { if (document.hidden) stop(); };
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', stopHidden);
    return () => { window.removeEventListener('pagehide', stop); document.removeEventListener('visibilitychange', stopHidden); };
  }, [stop]);
  const start = () => {
    check.current?.close();
    setNotice('');
    const run = new RadioCheck(setState, (id, message) => {
      setNotice(message);
      if (message) onOutputFallback(id);
    });
    check.current = run;
    void run.start(inputId, outputId, volume, Boolean(radioDesktop()));
  };
  const button = 'rounded-lg border border-sky-700 px-3 py-2 text-sm hover:bg-sky-900 disabled:opacity-40';
  return <div className="mb-3 space-y-2 rounded-xl border border-emerald-700 bg-emerald-950/30 p-3">
    <p className="font-semibold text-emerald-200">Test radio privé</p>
    <p className="text-xs text-slate-300">Aucun pilote ni contrôleur ne t’entend ici. Le test utilise le micro et la sortie choisis ci-dessous. Le retour est effacé en quittant le test.</p>
    <p role="status" aria-live="polite" className={`text-sm ${state.phase === 'recording' ? 'font-bold text-red-300' : state.phase === 'error' || state.phase === 'silent' ? 'text-amber-200' : 'text-sky-200'}`}>{state.message}</p>
    {notice && <p role="status" className="text-xs text-amber-200">{notice}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy} onClick={start}>Parler 5 s et tester</button>
      {['ready', 'playing'].includes(state.phase) && <button type="button" className={button} onClick={() => void check.current?.replay()}>Écouter le retour</button>}
      {(busy || state.phase === 'playing') && <button type="button" className={button} onClick={stop}>Arrêter</button>}
    </div>
  </div>;
}
