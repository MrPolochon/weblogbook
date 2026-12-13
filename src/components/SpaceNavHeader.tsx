'use client';

import { useId, useRef, useState, type ComponentProps } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function SpaceNavHeader({ className, ...props }: ComponentProps<'header'>) {
  return <header {...props} className={cn('space-nav-header sticky top-0 z-50 border-b backdrop-blur-xl', className)} />;
}

export const SPACE_NAV_BUTTON = 'inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400';

type Destination = { href: string; label: string; group?: string; badge?: number };

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// La liste est construite par chaque barre de navigation avec les droits courants.
export function SpaceSearch({ items, pathname }: { items: Destination[]; pathname: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const [query, setQuery] = useState('');
  const terms = normalize(query).split(/\s+/);
  const matches = items.filter(item => {
    const text = normalize([item.label, item.group, item.href].join(' '));
    return terms.every(term => text.includes(term));
  });

  return <>
    <button className="space-find" type="button" aria-label="Rechercher une page" title="Rechercher une page"
      aria-haspopup="dialog" onClick={() => {
        dialog.current?.showModal();
        field.current?.focus();
      }}>
      <Search aria-hidden size={17} />
    </button>
    <dialog ref={dialog} className="space-search" aria-labelledby={id} onClose={() => setQuery('')}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="space-search-panel">
        <div className="flex items-center justify-between">
          <h2 id={id} className="text-base font-bold">Accès rapide</h2>
          <button type="button" aria-label="Fermer la recherche" onClick={() => dialog.current?.close()} className="rounded-lg p-2 hover:bg-slate-800"><X size={18}/></button>
        </div>
        <input type="search" ref={field} placeholder="Rechercher une page…" aria-label="Nom de la page"
          value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              dialog.current?.close();
              return;
            }
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && matches.length) {
              event.preventDefault();
              dialog.current?.querySelector('a')?.click();
            }
          }}/>
        <div className="space-results">
          {matches.map(item => <Link key={item.href} href={item.href} prefetch={false}
            aria-current={pathname === item.href ? 'page' : undefined} onClick={() => dialog.current?.close()}>
            <span>{item.label}{!!item.badge && <b className="ml-2 text-amber-300">{item.badge}</b>}</span>
            <small className="ml-auto text-slate-400">{item.group}</small>
            <ArrowUpRight size={15} aria-hidden />
          </Link>)}
          {!matches.length && <p role="status" className="py-6 text-center text-sm text-slate-400">Aucune page trouvée. Essaie un autre mot.</p>}
        </div>
      </div>
    </dialog>
  </>;
}
