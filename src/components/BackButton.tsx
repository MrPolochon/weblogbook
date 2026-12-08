'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function BackButton({
  fallback = '/atc',
  label = 'Retour',
  className,
}: {
  fallback?: string;
  label?: string;
  className?: string;
}) {
  const router = useRouter();

  function handleBack() {
    // Si la page a été ouverte depuis le site, vrai retour en arrière
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
      return;
    }
    // Sinon (nouvel onglet / accès direct), fallback propre
    router.push(fallback);
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors',
        'border-slate-700 bg-slate-900/60 text-slate-200 hover:bg-slate-800 hover:text-white',
        className,
      )}
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      <span>{label}</span>
    </button>
  );
}
