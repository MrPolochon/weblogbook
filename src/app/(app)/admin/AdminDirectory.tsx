'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Search } from 'lucide-react';

type Group = { title: string; links: { href: string; label: string; desc?: string; count?: number }[] };

function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

export default function AdminDirectory({ groups }: { groups: Group[] }) {
  const [query, setQuery] = useState('');
  const words = normalize(query).split(/\s+/);
  const matches = groups.flatMap(group => group.links.filter(link => {
    const text = normalize([group.title, link.label, link.desc, link.href].join(' '));
    return words.every(word => text.includes(word));
  }));
  return (
    <section className="space-y-3" aria-label="Répertoire des outils">
      <label className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 px-4 focus-within:border-violet-300">
        <Search size={18} aria-hidden className="text-violet-300" />
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          aria-label="Rechercher un outil d’administration" placeholder="Rechercher un outil, par exemple tickets ou vols"
          className="min-w-0 flex-1 bg-transparent py-3 text-sm text-white placeholder:text-slate-400" />
      </label>
      {query.trim() ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {!matches.length && <p role="status" className="text-sm text-slate-300">Aucun outil trouvé.</p>}
          {matches.map(link => (
            <Link key={link.href} href={link.href} className="flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-900 p-4 hover:border-violet-300">
              <span className="text-sm font-semibold">{link.label}{!!link.count && <b className="ml-2 text-amber-300">{link.count}</b>}
                <span className="block text-xs font-normal text-slate-400">{link.desc}</span>
              </span>
              <ArrowUpRight aria-hidden size={17} className="ml-auto shrink-0 text-violet-300" />
            </Link>
          ))}
        </div>
      ) : (
        <nav aria-label="Rubriques administratives" className="workspace-tools">
          {groups.map((group, index) => {
            const total = group.links.reduce((sum, link) => sum + (link.count || 0), 0);
            return <a key={group.title} href={`#outils-${index}`}>{group.title}{total > 0 && <b>{total}</b>}</a>;
          })}
        </nav>
      )}
    </section>
  );
}
