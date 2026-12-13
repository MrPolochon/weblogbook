import Link from 'next/link';
import { ArrowRight, Flame, Radio, HeartPulse, Check } from 'lucide-react';
import { SIAVI_WORKSPACES } from '@/lib/siavi/workspaces';
const cards = [
 {key:'pompier' as const,icon:Flame,color:'amber',title:'Pompier aéroportuaire',subtitle:'Intervenir au sol',tasks:['Prendre votre service sur un aéroport','Répondre aux appels et coordonner les secours','Suivre votre rémunération de service'],pay:'100 000 F$ / heure',action:'Rejoindre le service pompier',tone:'border-amber-500/35 bg-amber-950/20 text-amber-100',button:'bg-amber-400 text-slate-950 hover:bg-amber-300'},
 {key:'afis' as const,icon:Radio,color:'cyan',title:'Pompier AFIS',subtitle:'Informer et surveiller les vols',tasks:['Prendre un poste AFIS disponible','Suivre les vols de votre aérodrome','Coordonner les transferts et les appels'],pay:'200 000 F$ / heure',action:'Rejoindre le service AFIS',tone:'border-cyan-500/35 bg-cyan-950/20 text-cyan-100',button:'bg-cyan-400 text-slate-950 hover:bg-cyan-300'},
 {key:'medevac' as const,icon:HeartPulse,color:'rose',title:'Équipage MEDEVAC',subtitle:'Préparer et effectuer une mission',tasks:['Choisir l’avion et préparer les étapes','Piloter avec votre console et le transpondeur','Terminer la mission et remplir le rapport'],pay:'Rémunération par mission',action:'Ouvrir mes missions MEDEVAC',tone:'border-rose-500/35 bg-rose-950/20 text-rose-100',button:'bg-rose-500 text-white hover:bg-rose-400'},
];
export default function SiaviHome() {
  return (
    <div className="siavi-enter space-y-6">
      <header className="workspace-hero">
        <div>
          <span className="workspace-kicker">Centre opérationnel SIAVI</span>
          <h1>Choisissez votre activité</h1>
          <p>Quittez votre service Pompier ou AFIS avant de démarrer un vol MEDEVAC.</p>
        </div>
        <Link href="/siavi/rapports" className="btn-secondary">Consulter les rapports</Link>
      </header>
      <div className="grid gap-4 lg:grid-cols-3">
        {cards.map(({ key, icon: Icon, title, subtitle, tasks, pay, action, tone, button }) => (
          <section key={key} className="flex flex-col overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900/80">
            <div className={`flex items-center gap-4 border-b p-5 ${tone}`}>
              <Icon size={32} aria-hidden className="shrink-0" />
              <div>
                <h2 className="text-lg font-bold">{title}</h2>
                <p className="mt-1 text-sm text-slate-300">{subtitle}</p>
              </div>
            </div>
            <ul className="flex-1 space-y-4 p-5 text-sm leading-relaxed text-slate-200">
              {tasks.map(task => (
                <li key={task} className="flex gap-3">
                  <Check size={16} aria-hidden className="mt-1 shrink-0 text-slate-400" />{task}
                </li>
              ))}
            </ul>
            <div className="space-y-4 border-t border-slate-700/70 p-5">
              <p className="text-sm font-semibold tabular-nums">{pay}</p>
              <Link href={SIAVI_WORKSPACES[key].href} className={`flex min-h-12 items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-bold ${button}`}>
                {action}<ArrowRight size={17} aria-hidden className="shrink-0" />
              </Link>
            </div>
          </section>
        ))}
      </div>
      <nav aria-label="Outils du service" className="workspace-tools">
        <Link href="/siavi/calendrier">Calendrier</Link>
        <Link href="/siavi/documents">Documents</Link>
        <Link href="/siavi/flotte">Flotte MEDEVAC</Link>
      </nav>
    </div>
  );
}
