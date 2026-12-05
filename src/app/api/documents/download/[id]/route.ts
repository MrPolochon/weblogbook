export const dynamic = 'force-dynamic';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { NextResponse } from 'next/server';

const BUCKET = 'documents';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });

    const { data: file, error: e } = await supabase
      .from('document_files')
      .select('storage_path, nom_original')
      .eq('id', id)
      .single();

    if (e && e.code !== 'PGRST116') {
      console.error('Document metadata unavailable:', e);
      return NextResponse.json({ error: 'Documents temporairement indisponibles. Réessayez.' }, { status: 503 });
    }
    if (!file) return NextResponse.json({ error: 'Fichier introuvable' }, { status: 404 });

    const admin = createAdminClient();
    const { data: signed, error: signingError } = await admin.storage.from(BUCKET).createSignedUrl(file.storage_path, 900);
    if (signingError || !signed?.signedUrl) {
      console.error('Document signing failed:', signingError);
      return NextResponse.json({ error: 'Document temporairement inaccessible. Revenez à la liste et réessayez.' }, { status: 503 });
    }

    const response = NextResponse.redirect(signed.signedUrl);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch (err) {
    console.error('Document download error:', err);
    return NextResponse.json({ error: 'Erreur' }, { status: 500 });
  }
}
