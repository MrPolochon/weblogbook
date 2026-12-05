export default function DocumentsLoadError({ retryHref }: { retryHref: string }) {
  return <div role="alert" className="rounded-xl border border-amber-400 bg-amber-50 p-4 text-amber-950">
    <p className="font-semibold">Impossible de charger les documents pour le moment.</p>
    <p className="mt-1 text-sm">La liste est temporairement indisponible. Cela ne signifie pas que les fichiers ont été supprimés.</p>
    <a href={retryHref} className="mt-3 inline-block font-semibold underline">Réessayer</a>
  </div>;
}
