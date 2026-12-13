export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { waitUntil } from '@vercel/functions';
import { getSupportConfig } from '@/lib/support/bot-auth';
import { closeSupportTicket } from '@/lib/support/close-ticket';
import { escalateTicketToStaff } from '@/lib/support/escalate';
import {
  discordCreateInteractionFollowup,
  discordEditOriginalInteraction,
  getDiscordApplicationId,
  getDiscordPublicKey,
  verifyDiscordSignature,
} from '@/lib/support/discord-verify';
import { openSupportTicket } from '@/lib/support/open-ticket';
import { resumeIaOnTicket } from '@/lib/support/resume-ia';
import { discordSendMessage } from '@/lib/support/discord-api';
import { IA_RESUMED_NOTICE } from '@/lib/support/staff-takeover';
import { createSiteAccountFromDiscord } from '@/lib/auth/create-discord-account';
import { OFFICIAL_SITE_URL } from '@/lib/site-url';
import {
  calendarAnnouncePickText,
  calendarAnnounceScheduledText,
  calendarCreatedChoiceText,
  calendarCreatedPlainText,
} from '@/lib/calendrier/announce';
import { attachCalendarAnnounceFromDiscord, createCalendarEventFromDiscord, loadCalendarEventFromDiscord } from '@/lib/calendrier/create';
import { WEBSTAFF_HINT } from '@/lib/calendrier/types';

const PING = 1;
const APPLICATION_COMMAND = 2;
const MESSAGE_COMPONENT = 3;
const MODAL_SUBMIT = 5;
const PONG = 1;
const DEFERRED_CHANNEL_MESSAGE = 5;
const DEFERRED_UPDATE = 6;
const MODAL = 9;
const EPHEMERAL = 64;
const TICKETDEL_COMMAND = 'ticketdel';
const TICKETIA_COMMAND = 'ticketia';
const REGISTER_COMMAND = 'register';
const REGISTER_MODAL = 'support_register';
const REGISTER_IDENTIFIANT = 'register_identifiant';
const REGISTER_PASSWORD = 'register_password';
const CALENDRIER_COMMAND = 'calendrier';
const CALENDRIER_MODAL = 'calendrier_create';
const CAL_TITLE = 'cal_title';
const CAL_DESC = 'cal_desc';
const CAL_START = 'cal_start';
const CAL_END = 'cal_end';
const CAL_LOCATION = 'cal_location';
const CAL_PICK_CHANNEL = 'cal_ch:';
const CAL_PICK_ROLE = 'cal_role:';
const CAL_WANT = 'cal_want:';
const CAL_SKIP = 'cal_skip:';
const CHANNEL_SELECT = 8;
const ROLE_SELECT = 6;
const BUTTON = 2;

const OPEN_TICKET_BUTTON = 'support_open_ticket';
const REASON_MODAL = 'support_ticket_reason';
const REASON_INPUT = 'reason';

type DiscordUser = { id?: string; username?: string; global_name?: string; discriminator?: string };
type DiscordMember = { nick?: string | null; user?: DiscordUser; roles?: string[]; permissions?: string };
type DiscordInteraction = {
  type: number;
  token: string;
  application_id?: string;
  channel_id?: string;
  guild_id?: string;
  user?: DiscordUser;
  member?: DiscordMember;
  data?: {
    name?: string;
    custom_id?: string;
    component_type?: number;
    values?: string[];
    components?: Array<{ components?: Array<{ custom_id?: string; value?: string }> }>;
  };
};

function invalidSignature() {
  return new NextResponse('invalid request signature', { status: 401 });
}

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

function interactionUser(interaction: DiscordInteraction): DiscordUser | undefined {
  return interaction.member?.user || interaction.user;
}

function modalValue(interaction: DiscordInteraction, fieldId: string): string {
  const rows = interaction.data?.components || [];
  for (const row of rows) {
    for (const c of row.components || []) {
      if (c.custom_id === fieldId) return String(c.value || '').trim();
    }
  }
  for (const row of rows) {
    const first = row.components?.[0];
    if (first?.value) return String(first.value).trim();
  }
  return '';
}

function memberIsStaff(member: DiscordMember | undefined, staffRoleIds: string[]): boolean {
  if (!member) return false;
  const roles = (member.roles || []).map(String);
  if (staffRoleIds.some((id) => id && roles.includes(String(id)))) return true;
  try {
    const perms = BigInt(member.permissions || '0');
    const manageChannels = BigInt(16);
    const administrator = BigInt(8);
    return (perms & manageChannels) === manageChannels || (perms & administrator) === administrator;
  } catch {
    return false;
  }
}

function usernameOf(user: DiscordUser | undefined): string {
  if (!user) return '';
  if (user.global_name) return String(user.global_name);
  const disc = user.discriminator && user.discriminator !== '0' ? `#${user.discriminator}` : '';
  return `${user.username || user.id || ''}${disc}`;
}

function registerModal() {
  return {
    type: MODAL,
    data: {
      custom_id: REGISTER_MODAL,
      title: 'Créer un compte site',
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: REGISTER_IDENTIFIANT,
              label: 'Identifiant (2-30, lettres / chiffres / _)',
              style: 1,
              required: true,
              min_length: 2,
              max_length: 30,
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: REGISTER_PASSWORD,
              label: 'Mot de passe (8 caractères minimum)',
              style: 1,
              required: true,
              min_length: 8,
              max_length: 72,
            },
          ],
        },
      ],
    },
  };
}

function calendarModal() {
  return {
    type: MODAL,
    data: {
      custom_id: CALENDRIER_MODAL,
      title: 'Nouvel événement',
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: CAL_TITLE,
              label: 'Titre',
              style: 1,
              required: true,
              min_length: 1,
              max_length: 120,
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: CAL_DESC,
              label: 'Description',
              style: 2,
              required: false,
              max_length: 1000,
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: CAL_START,
              label: 'Début UTC',
              style: 1,
              required: true,
              min_length: 2,
              max_length: 32,
              placeholder: '22/09/2026 19h',
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: CAL_END,
              label: 'Fin UTC (optionnel)',
              style: 1,
              required: false,
              max_length: 32,
              placeholder: '22/09/2026 21h',
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: CAL_LOCATION,
              label: 'Lieu',
              style: 1,
              required: false,
              max_length: 120,
              placeholder: 'Tour de contrôle, LFPG…',
            },
          ],
        },
      ],
    },
  };
}

function reasonModal() {
  return {
    type: MODAL,
    data: {
      custom_id: REASON_MODAL,
      title: 'Ouvrir un ticket',
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: REASON_INPUT,
              label: 'Quelle est la raison de votre ticket ?',
              style: 2,
              required: true,
              max_length: 1000,
            },
          ],
        },
      ],
    },
  };
}

async function patchOriginalPayload(interaction: DiscordInteraction, payload: Record<string, unknown>) {
  const appId = await getDiscordApplicationId(interaction.application_id);
  if (!appId) throw new Error('application id manquant');
  await discordEditOriginalInteraction(appId, interaction.token, payload);
}

async function patchOriginal(interaction: DiscordInteraction, content: string) {
  await patchOriginalPayload(interaction, { content });
}

function calendarAnnounceSelects(eventId: string) {
  return [
    {
      type: 1,
      components: [
        {
          type: CHANNEL_SELECT,
          custom_id: `${CAL_PICK_CHANNEL}${eventId}`,
          placeholder: 'Salon d’annonce (au début, pas maintenant)',
          min_values: 1,
          max_values: 1,
          channel_types: [0, 5],
        },
      ],
    },
    {
      type: 1,
      components: [
        {
          type: ROLE_SELECT,
          custom_id: `${CAL_PICK_ROLE}${eventId}`,
          placeholder: 'Rôle à ping (optionnel)',
          min_values: 0,
          max_values: 1,
        },
      ],
    },
  ];
}

function calendarAnnounceChoiceButtons(eventId: string) {
  return [
    {
      type: 1,
      components: [
        {
          type: BUTTON,
          style: 1,
          custom_id: `${CAL_WANT}${eventId}`,
          label: 'Annoncer au début',
        },
        {
          type: BUTTON,
          style: 2,
          custom_id: `${CAL_SKIP}${eventId}`,
          label: 'Sans annonce',
        },
      ],
    },
  ];
}

async function followupEphemeral(interaction: DiscordInteraction, content: string) {
  const appId = await getDiscordApplicationId(interaction.application_id);
  if (!appId) throw new Error('application id manquant');
  await discordCreateInteractionFollowup(appId, interaction.token, { content, flags: EPHEMERAL });
}

async function finishOpenTicket(interaction: DiscordInteraction) {
  try {
    const user = interactionUser(interaction);
    const reason = modalValue(interaction, REASON_INPUT);
    if (!user?.id || !reason) {
      await patchOriginal(interaction, 'Raison manquante — réessaie le bouton du panel.');
      return;
    }
    const result = await openSupportTicket({
      discordUserId: String(user.id),
      discordUsername: interaction.member?.nick || usernameOf(user),
      fallbackUsername: user?.username,
      reason,
    });
    if (result.ok) {
      await patchOriginal(interaction, `Ticket **${result.short_id}** créé · <#${result.channel_id}>`);
      return;
    }
    if (result.status === 409) {
      await patchOriginal(
        interaction,
        result.channel_id
          ? `Tu as déjà un ticket ouvert : <#${result.channel_id}>`
          : result.message || 'Ticket déjà ouvert.'
      );
      return;
    }
    await patchOriginal(interaction, result.error || "Impossible d'ouvrir le ticket.");
  } catch (e) {
    console.error('[support-interactions] open ticket', e);
    try {
      await patchOriginal(interaction, "Impossible d'ouvrir le ticket (erreur serveur).");
    } catch { /* ignore */ }
  }
}

async function finishRegister(interaction: DiscordInteraction) {
  try {
    const user = interactionUser(interaction);
    if (!user?.id) {
      await patchOriginal(interaction, 'Identité Discord introuvable.');
      return;
    }
    const result = await createSiteAccountFromDiscord({
      identifiant: modalValue(interaction, REGISTER_IDENTIFIANT),
      password: modalValue(interaction, REGISTER_PASSWORD),
      discordId: String(user.id),
      discordUsername: usernameOf(user),
    });
    if (!result.ok) {
      const extra = result.extra?.message ? String(result.extra.message) : result.error;
      await patchOriginal(interaction, extra);
      return;
    }
    await patchOriginal(
      interaction,
      `${result.message}\nSite : ${OFFICIAL_SITE_URL}`
    );
  } catch (e) {
    console.error('[support-interactions] register', e);
    try {
      await patchOriginal(interaction, 'Impossible de créer le compte (erreur serveur).');
    } catch { /* ignore */ }
  }
}

async function finishCalendrierCreate(interaction: DiscordInteraction) {
  try {
    const user = interactionUser(interaction);
    if (!user?.id) {
      await patchOriginal(interaction, 'Identité Discord introuvable.');
      return;
    }
    const result = await createCalendarEventFromDiscord({
      discordId: String(user.id),
      title: modalValue(interaction, CAL_TITLE),
      description: modalValue(interaction, CAL_DESC),
      startRaw: modalValue(interaction, CAL_START),
      endRaw: modalValue(interaction, CAL_END),
      location: modalValue(interaction, CAL_LOCATION),
    });
    if (!result.ok) {
      await patchOriginal(interaction, result.status === 403 ? WEBSTAFF_HINT : result.error);
      return;
    }
    await patchOriginalPayload(interaction, {
      content: calendarCreatedChoiceText(result.event),
      components: calendarAnnounceChoiceButtons(result.event.id),
    });
  } catch (e) {
    console.error('[support-interactions] calendrier', e);
    try {
      await patchOriginal(interaction, 'Impossible de créer l’événement (erreur serveur).');
    } catch { /* ignore */ }
  }
}

async function finishTicketDel(interaction: DiscordInteraction) {
  try {
    const channelId = String(interaction.channel_id || '');
    const user = interactionUser(interaction);
    const cfg = await getSupportConfig();
    const staffIds = [cfg?.staff_role_id, cfg?.instructor_role_id, ...(cfg?.admin_role_ids || [])].filter(Boolean).map(String);
    if (!memberIsStaff(interaction.member, staffIds)) {
      await patchOriginal(interaction, 'Staff uniquement.');
      return;
    }
    if (!channelId) {
      await patchOriginal(interaction, 'Salon introuvable.');
      return;
    }
    const result = await closeSupportTicket({
      channelId,
      closedBy: `staff:${user?.id || 'unknown'}`,
    });
    if (!result.ok) {
      await patchOriginal(interaction, 'Cette commande ne fonctionne que dans un salon ticket.');
      return;
    }
    await patchOriginal(interaction, result.already ? 'Ticket déjà fermé.' : 'Ticket fermé.');
  } catch (e) {
    console.error('[support-interactions] ticketdel', e);
    try {
      await patchOriginal(interaction, 'Impossible de fermer le ticket (erreur serveur).');
    } catch { /* ignore */ }
  }
}

async function finishCalendrierChoice(interaction: DiscordInteraction, customId: string) {
  try {
    const user = interactionUser(interaction);
    if (!user?.id) {
      await followupEphemeral(interaction, 'Identité Discord introuvable.');
      return;
    }
    const want = customId.startsWith(CAL_WANT);
    const eventId = customId.slice(want ? CAL_WANT.length : CAL_SKIP.length);
    const result = await loadCalendarEventFromDiscord({
      discordId: String(user.id),
      eventId,
    });
    if (!result.ok) {
      await followupEphemeral(interaction, result.status === 403 ? WEBSTAFF_HINT : result.error);
      return;
    }
    if (!want) {
      await patchOriginalPayload(interaction, {
        content: calendarCreatedPlainText(result.event),
        components: [],
      });
      return;
    }
    try {
      await patchOriginalPayload(interaction, {
        content: calendarAnnouncePickText(result.event),
        components: calendarAnnounceSelects(result.event.id),
      });
    } catch (selectErr) {
      console.error('[support-interactions] calendrier selects', selectErr);
      await patchOriginalPayload(interaction, {
        content: calendarAnnouncePickText(result.event),
        components: calendarAnnounceSelects(result.event.id).slice(0, 1),
      });
    }
  } catch (e) {
    console.error('[support-interactions] calendrier choice', e);
    try {
      await followupEphemeral(interaction, 'Impossible d’enregistrer le choix (erreur serveur).');
    } catch { /* ignore */ }
  }
}

async function finishCalendrierTargetPick(interaction: DiscordInteraction, customId: string) {
  try {
    const user = interactionUser(interaction);
    if (!user?.id) {
      await followupEphemeral(interaction, 'Identité Discord introuvable.');
      return;
    }
    const isChannel = customId.startsWith(CAL_PICK_CHANNEL);
    const eventId = customId.slice(isChannel ? CAL_PICK_CHANNEL.length : CAL_PICK_ROLE.length);
    const value = String(interaction.data?.values?.[0] || '').trim();
    if (isChannel && !value) {
      await followupEphemeral(interaction, 'Choisis un salon Discord pour l’annonce.');
      return;
    }
    const result = await attachCalendarAnnounceFromDiscord({
      discordId: String(user.id),
      eventId,
      channelId: isChannel ? value : null,
      roleId: isChannel ? undefined : value || null,
    });
    if (!result.ok) {
      await followupEphemeral(interaction, result.status === 403 ? WEBSTAFF_HINT : result.error);
      return;
    }
    if (isChannel) {
      await patchOriginalPayload(interaction, {
        content: calendarAnnounceScheduledText(result.event),
        components: calendarAnnounceSelects(eventId).slice(1),
      });
      return;
    }
    if (result.event.announce_sent_at) {
      await followupEphemeral(interaction, 'Rôle enregistré. L’annonce a déjà été envoyée.');
      return;
    }
    if (result.event.announce_channel_id) {
      await followupEphemeral(interaction, 'Rôle enregistré. L’annonce partira au début de l’événement, pas maintenant.');
      return;
    }
    await followupEphemeral(interaction, 'Rôle enregistré. Choisis encore un salon pour l’annonce au début.');
  } catch (e) {
    console.error('[support-interactions] calendrier target', e);
    try {
      await followupEphemeral(interaction, 'Impossible d’enregistrer le salon (erreur serveur).');
    } catch { /* ignore */ }
  }
}

/** `/ticketia` : le staff rend la main à l'IA après un relais. */
async function finishTicketIa(interaction: DiscordInteraction) {
  try {
    const channelId = String(interaction.channel_id || '');
    const cfg = await getSupportConfig();
    const staffIds = [cfg?.staff_role_id, cfg?.instructor_role_id, ...(cfg?.admin_role_ids || [])].filter(Boolean).map(String);
    if (!memberIsStaff(interaction.member, staffIds)) {
      await patchOriginal(interaction, 'Staff uniquement.');
      return;
    }
    if (!channelId) {
      await patchOriginal(interaction, 'Salon introuvable.');
      return;
    }
    const result = await resumeIaOnTicket(channelId);
    if (!result.ok) {
      await patchOriginal(interaction, 'Cette commande ne fonctionne que dans un salon ticket.');
      return;
    }
    if (result.already) {
      await patchOriginal(interaction, "L'IA était déjà active sur ce ticket.");
      return;
    }
    await patchOriginal(interaction, "L'IA reprend la main sur ce ticket.");
    try {
      await discordSendMessage(channelId, IA_RESUMED_NOTICE);
    } catch { /* ignore */ }
  } catch (e) {
    console.error('[support-interactions] ticketia', e);
    try {
      await patchOriginal(interaction, "Impossible de rendre la main à l'IA (erreur serveur).");
    } catch { /* ignore */ }
  }
}

async function finishTicketAction(interaction: DiscordInteraction, customId: string) {
  try {
    const channelId = String(interaction.channel_id || '');
    const user = interactionUser(interaction);
    if (!channelId) {
      await followupEphemeral(interaction, 'Salon introuvable.');
      return;
    }
    if (customId === 'support_resolved' || customId === 'support_need_staff') {
      const cfg = await getSupportConfig();
      const staffIds = [cfg?.staff_role_id, cfg?.instructor_role_id, ...(cfg?.admin_role_ids || [])].filter(Boolean).map(String);
      const { data: ticket } = await createAdminClient().from('support_tickets')
        .select('discord_user_id').eq('channel_id', channelId).is('closed_at', null).maybeSingle();
      if (!ticket || !user?.id || (String(ticket.discord_user_id) !== String(user.id) && !memberIsStaff(interaction.member, staffIds))) {
        await followupEphemeral(interaction, 'Action réservée au demandeur du ticket et au staff.');
        return;
      }
    }
    if (customId === 'support_resolved') {
      const result = await closeSupportTicket({
        channelId,
        closedBy: `user:${user?.id || 'unknown'}`,
      });
      await followupEphemeral(interaction, result.ok ? 'Ticket fermé. Merci !' : 'Ticket introuvable.');
      return;
    }
    if (customId === 'support_need_staff') {
      await escalateTicketToStaff(channelId, "L'utilisateur indique que ce n'est pas résolu.");
      await followupEphemeral(interaction, 'Un staff a été appelé.');
      return;
    }
    if (customId === 'support_staff_close') {
      const cfg = await getSupportConfig();
      const staffIds = [cfg?.staff_role_id, cfg?.instructor_role_id, ...(cfg?.admin_role_ids || [])].filter(Boolean).map(String);
      if (!memberIsStaff(interaction.member, staffIds)) {
        await followupEphemeral(interaction, 'Staff uniquement.');
        return;
      }
      const result = await closeSupportTicket({
        channelId,
        closedBy: `staff:${user?.id || 'unknown'}`,
      });
      await followupEphemeral(interaction, result.ok ? 'Ticket fermé.' : 'Ticket introuvable.');
    }
  } catch (e) {
    console.error('[support-interactions] ticket action', customId, e);
    try {
      await followupEphemeral(interaction, 'Action impossible (erreur serveur).');
    } catch { /* ignore */ }
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'discord-interactions',
    configured: Boolean(getDiscordPublicKey()),
  });
}

export async function POST(req: Request) {
  const signature = req.headers.get('x-signature-ed25519') || '';
  const timestamp = req.headers.get('x-signature-timestamp') || '';
  const rawBody = await req.text();

  const publicKey = getDiscordPublicKey();
  if (!publicKey) {
    console.error(
      '[support-interactions] DISCORD_PUBLIC_KEY manquant ou invalide. Collez la Public Key hex (General Information), pas le token bot.'
    );
    return invalidSignature();
  }
  if (!signature || !timestamp || !verifyDiscordSignature(publicKey, signature, timestamp, rawBody)) {
    return invalidSignature();
  }

  let interaction: DiscordInteraction;
  try {
    interaction = JSON.parse(rawBody) as DiscordInteraction;
  } catch {
    return invalidSignature();
  }

  if (interaction.type === PING) {
    return json({ type: PONG });
  }

  const customId = String(interaction.data?.custom_id || '');
  const commandName = String(interaction.data?.name || '');

  if (interaction.type === APPLICATION_COMMAND && commandName === TICKETDEL_COMMAND) {
    waitUntil(finishTicketDel(interaction));
    return json({ type: DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
  }

  if (interaction.type === APPLICATION_COMMAND && commandName === TICKETIA_COMMAND) {
    waitUntil(finishTicketIa(interaction));
    return json({ type: DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
  }

  if (interaction.type === APPLICATION_COMMAND && commandName === REGISTER_COMMAND) {
    return json(registerModal());
  }

  if (interaction.type === APPLICATION_COMMAND && commandName === CALENDRIER_COMMAND) {
    // ACK immédiat (type 9) comme /register. Le check admin se fait au submit :
    // un await Supabase ici dépasse souvent les 3 s Discord (cold start).
    return json(calendarModal());
  }

  if (interaction.type === MESSAGE_COMPONENT && customId === OPEN_TICKET_BUTTON) {
    return json(reasonModal());
  }

  if (interaction.type === MODAL_SUBMIT && customId === REGISTER_MODAL) {
    waitUntil(finishRegister(interaction));
    return json({ type: DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
  }

  if (interaction.type === MODAL_SUBMIT && customId === REASON_MODAL) {
    waitUntil(finishOpenTicket(interaction));
    return json({ type: DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
  }

  if (interaction.type === MODAL_SUBMIT && customId === CALENDRIER_MODAL) {
    waitUntil(finishCalendrierCreate(interaction));
    return json({ type: DEFERRED_CHANNEL_MESSAGE, data: { flags: EPHEMERAL } });
  }

  if (
    interaction.type === MESSAGE_COMPONENT &&
    (customId.startsWith(CAL_WANT) || customId.startsWith(CAL_SKIP))
  ) {
    waitUntil(finishCalendrierChoice(interaction, customId));
    return json({ type: DEFERRED_UPDATE });
  }

  if (
    interaction.type === MESSAGE_COMPONENT &&
    (customId.startsWith(CAL_PICK_CHANNEL) || customId.startsWith(CAL_PICK_ROLE))
  ) {
    waitUntil(finishCalendrierTargetPick(interaction, customId));
    return json({ type: DEFERRED_UPDATE });
  }

  if (
    interaction.type === MESSAGE_COMPONENT &&
    (customId === 'support_resolved' || customId === 'support_need_staff' || customId === 'support_staff_close')
  ) {
    waitUntil(finishTicketAction(interaction, customId));
    // Type 6 = ACK du bouton (< 3 s) sans toucher au message. Follow-up éphémère ensuite.
    // Si l’Interactions Endpoint URL est configuré, Discord envoie ces clics ici ;
    // sinon le View Python persistant (TicketActions) les gère sur le gateway.
    return json({ type: DEFERRED_UPDATE });
  }

  return json({
    type: 4,
    data: { content: 'Action non reconnue.', flags: EPHEMERAL },
  });
}
