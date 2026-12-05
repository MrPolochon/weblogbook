import TribunalJournalLink from '@/components/TribunalJournalLink';
import { createClient } from '@/lib/supabase/server';
import { FolderOpen } from 'lucide-react';
import DocumentTree from '@/components/DocumentTree';
import DocumentsLoadError from '@/components/DocumentsLoadError';

export default async function SiaviDocumentsPage() {
  const supabase = await createClient();

  const { data: sections, error } = await supabase
    .from('document_sections')
    .select(`
      id, nom, ordre, parent_id,
      document_files(id, nom_original, taille_bytes, created_at)
    `)
    .order('ordre', { ascending: true });

  const totalFiles = (sections || []).reduce((sum, s) => sum + ((s.document_files as unknown[])?.length || 0), 0);

  return (
    <div className="space-y-6">
      <TribunalJournalLink />
      <div>
        <h1 className="text-2xl font-semibold text-red-900">Documents</h1>
        <p className="text-sm text-slate-500 mt-1">{error ? 'Liste temporairement indisponible' : `${totalFiles} document(s) disponible(s)`}</p>
      </div>

      {error ? <DocumentsLoadError retryHref="/siavi/documents" /> : !sections || sections.length === 0 ? (
        <div className="text-center py-16 border-2 border-dashed border-red-200 rounded-xl">
          <FolderOpen className="h-12 w-12 text-slate-400 mx-auto mb-3" />
          <p className="text-slate-500 font-medium">Aucun document disponible</p>
        </div>
      ) : (
        <DocumentTree sections={sections as any} theme="red" />
      )}
    </div>
  );
}
