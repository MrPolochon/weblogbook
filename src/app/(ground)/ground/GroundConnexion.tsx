'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Wrench, MapPin, Loader2 } from 'lucide-react';
import { AEROPORTS_VOL_CIVIL } from '@/lib/aeroports-ptfs';

interface Props {
  userId: string;
}

export default function GroundConnexion({ userId: _userId }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [aeroport, setAeroport] = useState('');
  const [search, setSearch] = useState('');
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const airports = AEROPORTS_VOL_CIVIL.filter(a => normalize(a.code + ' ' + a.nom).includes(normalize(search)));
  const selected = AEROPORTS_VOL_CIVIL.find(a => a.code === aeroport);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ground/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aeroport }),
      });
      const data = await res.json() as { error?: string };
      if (!res.ok) {
        setError(data.error ?? 'Erreur lors de la connexion');
        return;
      }
      startTransition(() => router.refresh());
    } catch {
      setError('Connexion impossible. Vérifiez votre réseau puis réessayez.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header className="workspace-hero">
        <div>
          <span className="workspace-kicker">Ground Crew · Assistance au sol</span>
          <h1>Choisissez votre escale</h1>
          <p>Recherchez un aéroport par nom ou par code, puis confirmez votre prise de service.</p>
        </div>
        <Wrench size={34} aria-hidden className="hidden text-amber-300 md:block" />
      </header>
      <form onSubmit={handleSubmit} className="grid items-start gap-5 lg:grid-cols-[1fr_19rem]">
        <section className="workspace-station rounded-2xl border border-slate-700 bg-slate-900/70 p-4 sm:p-5">
          <input type="search" aria-label="Rechercher un aéroport" className="input w-full"
            placeholder="Nom ou code de l’aéroport" value={search} disabled={loading}
            onChange={event => { setSearch(event.target.value); setAeroport(''); setError(null); }} />
          <fieldset disabled={loading}>
            <legend className="mb-3 text-sm font-semibold text-slate-300" aria-live="polite">
              {airports.length ? `Aéroports disponibles (${airports.length})` : 'Aucun résultat. Vérifiez le nom ou le code.'}
            </legend>
            <div className="grid max-h-[40dvh] gap-2 overflow-auto p-1 sm:grid-cols-2">
              {airports.map(a => (
                <label key={a.code}>
                  <input type="radio" name="aeroport" required checked={aeroport === a.code}
                    value={a.code} onChange={() => { setAeroport(a.code); setError(null); }} />
                  <span><strong className="font-mono">{a.code}</strong><span className="block text-xs text-slate-300">{a.nom}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </section>
        <aside className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="flex items-center gap-2 font-semibold"><MapPin size={18} className="text-amber-300" />Votre escale</h2>
          <p aria-live="polite" className="my-4 text-sm text-slate-300">
            {selected ? `${selected.code} · ${selected.nom}` : 'Sélectionnez un aéroport dans la liste.'}
          </p>
          {error && <p role="alert" className="mb-4 text-sm text-red-300">{error}</p>}
          <button type="submit" disabled={!selected || loading} className="workspace-action w-full">
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {loading ? 'Connexion…' : 'Se mettre en service'}
          </button>
        </aside>
      </form>
    </div>
  );
}
