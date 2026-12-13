import { randomInt } from 'node:crypto';
import { ticketChannelName, ticketOpenerName } from '@/lib/support/channel-naming';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSupportConfig } from '@/lib/support/bot-auth';
import { classifyMotifFromText, motifUsesInstructor, type SupportMotifId } from '@/lib/support/motifs';
import { discordCreateTextChannel, discordDeleteChannel, discordGetMe, discordSendMessage, DISCORD_TICKET_ALLOW } from '@/lib/support/discord-api';
import { extractFacts } from '@/lib/support/ticket-memory';

function shortId(): string {
  return Array.from({ length: 5 }, () => String.fromCharCode(65 + randomInt(26))).join('');
}

function ticketGreeting(discordUserId: string, code: string): string {
  return `Bonjour <@${discordUserId}> ! Bienvenue chez PTFR Assistance. Ta demande **${code}** est enregistrée. Peux-tu préciser ce que tu essayais de faire et ce qui s’est passé ?`;
}

export type OpenTicketOk = { ok: true; channel_id: string; motif: string; short_id: string };
export type OpenTicketErr = {
  ok: false;
  status: number;
  error: string;
  channel_id?: string;
  message?: string;
};
export type OpenTicketResult = OpenTicketOk | OpenTicketErr;

export async function openSupportTicket(args: {
  discordUserId: string;
  discordUsername: string;
  fallbackUsername?: string;
  reason: string;
}): Promise<OpenTicketResult> {
  const discordUserId = String(args.discordUserId || '');
  const discordUsername = ticketOpenerName(args.discordUsername, args.fallbackUsername);
  const reason = String(args.reason || '').trim();
  if (!/^\d{1,20}$/.test(discordUserId) || !reason) {
    return { ok: false, status: 400, error: 'discord_user_id et reason requis' };
  }

  const cfg = await getSupportConfig();
  if (!cfg?.guild_id || !cfg.staff_role_id) {
    return { ok: false, status: 400, error: 'Bot non configuré sur le site' };
  }

  const admin = createAdminClient();
  const findOpen = () => admin
    .from('support_tickets')
    .select('channel_id, short_id, motif')
    .eq('discord_user_id', discordUserId)
    .is('closed_at', null)
    .maybeSingle();
  const { data: existing, error: lookupError } = await findOpen();
  if (lookupError) return { ok: false, status: 503, error: 'Vérification des tickets indisponible.' };
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: 'already_open',
      channel_id: existing.channel_id,
      message: 'Vous avez déjà un ticket ouvert.',
    };
  }

  const motif = classifyMotifFromText(reason) as SupportMotifId;
  const categoryIds = (cfg.category_ids || {}) as Record<string, string>;
  const parentId = categoryIds[motif] || categoryIds.assistance;
  if (!parentId) {
    return { ok: false, status: 400, error: 'Sections Discord manquantes — re-provisionnez la config' };
  }

  const { data: link, error: linkError } = await admin
    .from('discord_links')
    .select('user_id')
    .eq('discord_user_id', discordUserId)
    .eq('status', 'active')
    .maybeSingle();
  if (linkError) return { ok: false, status: 503, error: 'Vérification du compte indisponible.' };
  const everyone = cfg.guild_id;
  let botId = '';
  try {
    const me = await discordGetMe();
    botId = String(me.id || '');
  } catch { /* ignore */ }
  const overwrites = [
    { id: everyone, type: 0, deny: '1024' },
    { id: discordUserId, type: 1, allow: DISCORD_TICKET_ALLOW },
    { id: cfg.staff_role_id, type: 0, allow: DISCORD_TICKET_ALLOW },
    ...(Array.isArray(cfg.admin_role_ids) ? cfg.admin_role_ids : [])
      .filter((id: string) => id !== cfg.staff_role_id && id !== cfg.instructor_role_id)
      .map((id: string) => ({ id, type: 0, allow: DISCORD_TICKET_ALLOW })),
    ...(cfg.instructor_role_id &&
    String(cfg.instructor_role_id) !== String(cfg.staff_role_id) &&
    motifUsesInstructor(motif, cfg.instructor_motifs as string[] | null)
      ? [{ id: String(cfg.instructor_role_id), type: 0, allow: DISCORD_TICKET_ALLOW }]
      : []),
    ...(botId ? [{ id: botId, type: 1, allow: DISCORD_TICKET_ALLOW }] : []),
  ];

  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const sid = shortId();
      const greeting = ticketGreeting(discordUserId, sid);
      const ch = await discordCreateTextChannel({
        guildId: cfg.guild_id,
        name: ticketChannelName(discordUsername, sid),
        parentId,
        topic: reason.slice(0, 200),
        overwrites,
      });
      const { error } = await admin.from('support_tickets').insert({
        short_id: sid,
        discord_user_id: discordUserId,
        discord_username: discordUsername,
        channel_id: ch.id,
        motif,
        statut: 'ia',
        reason_text: reason,
        user_id: link?.user_id ?? null,
        conversation: [
          { role: 'user', content: reason },
          { role: 'assistant', content: greeting },
        ],
        memory_notes: extractFacts(reason).join('\n') || null,
        last_human_at: new Date().toISOString(),
        inactivity_nudge: 0,
      });

      if (error) {
        // Une coupure réseau peut masquer une insertion réussie. Ne jamais
        // supprimer le salon dans ce cas, ni celui d'un ticket concurrent.
        if (/^[A-Z0-9]{5}$/.test(error.code || '')) {
          await discordDeleteChannel(ch.id);
          if (error.code === '23505') {
            const { data: other, error: recheckError } = await findOpen();
            if (other) return { ok: false, status: 409, error: 'already_open', channel_id: other.channel_id };
            if (!recheckError && error.message.includes('idx_support_tickets_code')) continue;
          }
        }
        console.error('[support] Enregistrement du ticket impossible', error.code, ch.id);
        return { ok: false, status: 503, error: 'Impossible de confirmer le ticket. Réessaie dans un instant.' };
      }

      try {
        await discordSendMessage(ch.id, greeting);
      } catch {
        console.warn('[support] Accueil non envoyé', ch.id);
      }
      return { ok: true, channel_id: ch.id, motif, short_id: sid };
    }
    return { ok: false, status: 503, error: 'Code indisponible. Réessaie dans un instant.' };
  } catch (e) {
    return {
      ok: false,
      status: 502,
      error: e instanceof Error ? e.message : 'Création salon impossible',
    };
  }
}
