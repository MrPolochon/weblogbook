'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bot, Save, Slash } from 'lucide-react';
import { slugifyChannelLabel, ticketChannelName } from '@/lib/support/channel-naming';
import { DEFAULT_INSTRUCTOR_MOTIFS, SUPPORT_MOTIFS, SUPPORT_STATUSES, type SupportStatus } from '@/lib/support/motifs';

type Config = {
  guild_id: string | null;
  panel_channel_id: string | null;
  logs_channel_id: string | null;
  staff_role_id: string | null;
  admin_role_ids: string[];
  instructor_role_id: string | null;
  instructor_motifs: string[];
  panel_message_id: string | null;
  category_ids: Record<string, string>;
};

type DiscordChannel = {
  id: string;
  name: string;
  type: number;
  parent_id: string | null;
  position: number;
};

type DiscordRole = {
  id: string;
  name: string;
  position: number;
  managed: boolean;
};

const TEXT_TYPES = new Set([0, 5]);

function ChannelSelect({
  label,
  value,
  channels,
  onChange,
  optional,
}: {
  label: string;
  value: string;
  channels: DiscordChannel[];
  onChange: (id: string) => void;
  optional?: boolean;
}) {
  const groups = useMemo(() => {
    const cats = channels.filter((c) => c.type === 4).sort((a, b) => a.position - b.position);
    const texts = channels.filter((c) => TEXT_TYPES.has(c.type));
    const byParent = new Map<string, DiscordChannel[]>();
    const root: DiscordChannel[] = [];
    for (const ch of texts) {
      if (ch.parent_id) {
        const list = byParent.get(ch.parent_id) || [];
        list.push(ch);
        byParent.set(ch.parent_id, list);
      } else {
        root.push(ch);
      }
    }
    for (const list of byParent.values()) list.sort((a, b) => a.position - b.position);
    root.sort((a, b) => a.position - b.position);
    return { cats, byParent, root };
  }, [channels]);

  return (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{optional ? 'Aucun' : 'Choisir un salon…'}</option>
        {groups.root.map((ch) => (
          <option key={ch.id} value={ch.id}>
            #{ch.name}
          </option>
        ))}
        {groups.cats.map((cat) => {
          const children = groups.byParent.get(cat.id) || [];
          if (!children.length) return null;
          return (
            <optgroup key={cat.id} label={cat.name}>
              {children.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
    </div>
  );
}

function RoleSelect({
  label,
  value,
  roles,
  onChange,
  optional,
}: {
  label: string;
  value: string;
  roles: DiscordRole[];
  onChange: (id: string) => void;
  optional?: boolean;
}) {
  const human = roles.filter((r) => !r.managed);
  const bots = roles.filter((r) => r.managed);
  return (
    <div>
      <label className="label">{label}</label>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{optional ? 'Aucun' : 'Choisir un rôle…'}</option>
        {human.length > 0 && (
          <optgroup label="Rôles">
            {human.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </optgroup>
        )}
        {bots.length > 0 && (
          <optgroup label="Rôles gérés">
            {bots.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </div>
  );
}

export default function SupportBotAdminClient() {
  const [cfg, setCfg] = useState<Config>({
    guild_id: '',
    panel_channel_id: '',
    logs_channel_id: '',
    staff_role_id: '',
    admin_role_ids: [],
    instructor_role_id: '',
    instructor_motifs: [...DEFAULT_INSTRUCTOR_MOTIFS],
    panel_message_id: null,
    category_ids: {},
  });
  const [guildName, setGuildName] = useState<string | null>(null);
  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [roles, setRoles] = useState<DiscordRole[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [ticketState, setTicketState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [tickets, setTickets] = useState<Array<{
    id: string;
    discord_username: string | null;
    reason_text: string;
    statut: SupportStatus;
    short_id: string;
    motif: string;
    closed_at: string | null;
    transcript: string | null;
    transcript_token?: string | null;
    created_at: string;
  }>>([]);
  const [loading, setLoading] = useState(false);
  const [tokenMismatch, setTokenMismatch] = useState(false);
  const [updateReset, setUpdateReset] = useState<{
    status: string; total?: number; completed?: number; dm_unavailable?: number; retrying?: number;
  } | null>(null);

  const visibleTickets = useMemo(() => {
    const query = slugifyChannelLabel(search);
    return tickets.filter(ticket => {
      if (filter === 'open' && ticket.closed_at) return false;
      if (filter === 'closed' && !ticket.closed_at) return false;
      if (filter === 'staff' && (ticket.closed_at || ticket.statut !== 'staff_needed')) return false;
      return !query || ticketChannelName(ticket.discord_username, ticket.short_id).toUpperCase().includes(query)
        || ticket.discord_username?.toUpperCase().includes(search.trim().toUpperCase());
    });
  }, [tickets, filter, search]);

  async function refreshTickets() {
    setTicketState('loading');
    try {
      const response = await fetch('/api/support/tickets', { credentials: 'include' });
      if (!response.ok) throw new Error('Chargement impossible');
      const data = await response.json();
      setTickets(data.tickets || []);
      setTicketState('ready');
      setUpdateReset(data.update_reset || null);
    } catch {
      setTicketState('error');
      setUpdateReset({ status: 'unavailable' });
    }
  }

  useEffect(() => {
    fetch('/api/support/config', { credentials: 'include' })
      .then((r) => r.json())
      .then((d) => {
        setTokenMismatch(Boolean(d.bot_identity?.token_mismatch));
        if (d.config) {
          const motifs = Array.isArray(d.config.instructor_motifs) && d.config.instructor_motifs.length
            ? d.config.instructor_motifs
            : [...DEFAULT_INSTRUCTOR_MOTIFS];
          setCfg({
            guild_id: d.config.guild_id || d.env_guild_id || '',
            panel_channel_id: d.config.panel_channel_id || '',
            logs_channel_id: d.config.logs_channel_id || '',
            staff_role_id: d.config.staff_role_id || '',
            admin_role_ids: d.config.admin_role_ids || [],
            instructor_role_id: d.config.instructor_role_id || '',
            instructor_motifs: motifs,
            panel_message_id: d.config.panel_message_id,
            category_ids: d.config.category_ids || {},
          });
        }
      })
      .catch(() => setErr('Chargement impossible'));
    fetch('/api/support/discord-options', { credentials: 'include' })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          setErr(d.error || 'Impossible de lister les salons / rôles Discord.');
          return;
        }
        setGuildName(d.guild?.name || null);
        setChannels(d.channels || []);
        setRoles(d.roles || []);
      })
      .catch(() => setErr('Impossible de lister Discord.'));
    void refreshTickets();
  }, []);

  function toggleMotif(id: string) {
    setCfg((c) => {
      const has = c.instructor_motifs.includes(id);
      return {
        ...c,
        instructor_motifs: has
          ? c.instructor_motifs.filter((m) => m !== id)
          : [...c.instructor_motifs, id],
      };
    });
  }

  async function save(provision: boolean) {
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch('/api/support/config', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...cfg, provision }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(d.error || 'Erreur');
        return;
      }
      if (d.config) {
        setCfg((c) => ({
          ...c,
          ...d.config,
          instructor_motifs: Array.isArray(d.config.instructor_motifs)
            ? d.config.instructor_motifs
            : c.instructor_motifs,
          category_ids: d.config.category_ids || c.category_ids,
        }));
      }
      setMsg(provision ? 'Panel + 11 sections Discord créés / mis à jour.' : 'Configuration enregistrée.');
    } finally {
      setLoading(false);
    }
  }

  async function repairSlash() {
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch('/api/support/config', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repair_slash: true }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(d.error || 'Erreur');
        return;
      }
      setMsg(d.message || '/register rouvert pour les membres.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(24rem,1fr)]">
    <section className="card min-w-0 space-y-4" aria-label="Tickets Discord">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Demandes d’assistance</h2>
          <p className="text-xs text-slate-400">Les 100 tickets les plus récents</p>
        </div>
        <button type="button" className="btn-secondary" disabled={ticketState === 'loading'} onClick={() => void refreshTickets()}>Actualiser</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <input type="search" aria-label="Pseudo ou code du ticket" placeholder="Pseudo ou code, ex. FORVR" value={search}
          onChange={event => setSearch(event.target.value)} className="input min-w-0 flex-1 basis-48" />
        <select className="input w-auto" aria-label="État du ticket" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="all">Tous</option><option value="open">Ouverts</option>
          <option value="staff">Staff requis</option><option value="closed">Fermés</option>
        </select>
      </div>
      <p role="status" className="text-xs text-slate-400">
        {ticketState === 'loading' ? 'Chargement…' : ticketState === 'error' ? 'Actualisation impossible. Réessaie dans un instant.'
          : visibleTickets.length ? `${visibleTickets.length} sur ${tickets.length}` : 'Aucun ticket correspondant.'}
      </p>
      <div className="max-h-[68dvh] divide-y divide-slate-700/60 overflow-y-auto">
        {visibleTickets.map(t => (
          <details key={t.id} className="group py-3 text-sm">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-lg p-2 hover:bg-slate-800/70">
              <span className="min-w-0">
                <strong className="break-words text-slate-100">{t.discord_username || 'Membre'}</strong>
                <span className="ml-2 rounded bg-indigo-400/15 px-2 py-1 font-mono text-xs text-indigo-200">{t.short_id}</span>
                <span className="mt-2 block text-xs text-slate-400">{SUPPORT_MOTIFS.find(m => m.id === t.motif)?.label || t.motif} · {new Date(t.created_at).toLocaleString('fr-FR')}</span>
              </span>
              <span className={t.closed_at ? 'text-slate-400' : t.statut === 'staff_needed' ? 'text-amber-300' : 'text-emerald-300'}>
                {t.closed_at ? 'Fermé' : SUPPORT_STATUSES[t.statut]?.label || 'Ouvert'} <span aria-hidden="true" className="inline-block group-open:rotate-180">⌄</span>
              </span>
            </summary>
            <p className="mt-2 break-words text-slate-200">{t.reason_text}</p>
            {t.transcript_token && <a href={`/support/transcript/${t.transcript_token}`} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sky-400 hover:underline">Ouvrir la conversation</a>}
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-slate-400">{t.transcript || 'Conversation non archivée'}</pre>
          </details>
        ))}
      </div>
    </section>
    <div className="card min-w-0 space-y-4">
      <h2 className="text-lg font-bold">Configuration Discord</h2>
      <p className="text-sm text-slate-400">
        Le serveur vient de <code className="text-xs">DISCORD_GUILD_ID</code> (Vercel). Choisis les salons et rôles ci-dessous.
        L’instructeur a accès et est pingé seulement sur les motifs cochés (CAT, instruction…).
      </p>
      {tokenMismatch && (
        <p className="text-sm text-red-200 bg-red-950/50 border border-red-700/60 rounded-md px-3 py-2">
          <strong className="text-red-100">Tokens Discord différents.</strong> Le bot Railway n’est pas le même
          que <code className="text-xs">SUPPORT_BOT_TOKEN</code> sur Vercel. Les tickets s’ouvrent pour le mauvais
          bot et l’IA reste muette. Même token des deux côtés, Interactions URL avec www, intent Message Content.
        </p>
      )}
      <div className="text-xs text-slate-400 bg-slate-900/50 border border-slate-700/60 rounded-md px-3 py-2 space-y-1">
        <p className="text-slate-300 font-medium">Inactivité d’un ticket (délais comptés sur le dernier message humain)</p>
        <ul className="list-disc list-inside space-y-0.5">
          <li><strong className="text-slate-300">3 h</strong> sans réponse : le bot ping l’auteur du ticket.</li>
          <li><strong className="text-slate-300">24 h</strong> : second rappel, avec l’échéance de 72 h.</li>
          <li>
            <strong className="text-slate-300">72 h</strong> : si personne n’a jamais répondu après l’accueil, le
            ticket est fermé et le salon supprimé (transcript conservé). Si le membre avait engagé la discussion,
            le ticket passe en 🔴 et le staff est appelé pour terminer la demande.
          </li>
          <li>Après cette remise au staff, fermeture seulement si rien ne bouge pendant 72 h de plus.</li>
        </ul>
        <p>Les messages du bot ne remettent jamais le compteur à zéro ; un message du membre ou d’un staff, si.</p>
      </div>
      <p className="text-xs text-amber-200/90 bg-amber-950/40 border border-amber-800/50 rounded-md px-3 py-2">
        <strong className="text-amber-100">/register invisible pour les membres ?</strong> Dans un ticket, Discord
        masque les slash commands si le salon n’a pas « Utiliser les commandes d’application ». Le bouton ci-dessous
        recollera ce droit sur tous les tickets ouverts. Pour <strong>ATC ROBOT</strong> (bot ATIS), ouvre aussi
        Paramètres du serveur → Intégrations → ATC ROBOT → commande /register → autoriser @everyone (sinon elle
        reste admin-only).
      </p>
      <p className="text-xs text-slate-400 bg-slate-900/50 border border-slate-700/60 rounded-md px-3 py-2">
        URL d’interactions Discord (avec www)&nbsp;:{' '}
        <code className="text-[11px] break-all">https://www.mixouairlinesptfsweblogbook.com/api/support/discord/interactions</code>
        . Public Key hex → <code className="text-[11px]">DISCORD_PUBLIC_KEY</code> sur Vercel.
      </p>
      <div>
        <label className="label">Serveur Discord</label>
        <p className="input bg-slate-900/50 text-slate-200 cursor-default">
          {guildName || cfg.guild_id || 'DISCORD_GUILD_ID non lu'}
        </p>
      </div>
      <ChannelSelect
        label="Salon du panel"
        value={cfg.panel_channel_id || ''}
        channels={channels}
        onChange={(id) => setCfg({ ...cfg, panel_channel_id: id })}
      />
      <ChannelSelect
        label="Salon des transcripts"
        value={cfg.logs_channel_id || ''}
        channels={channels}
        onChange={(id) => setCfg({ ...cfg, logs_channel_id: id })}
        optional
      />
      <RoleSelect
        label="Rôle staff"
        value={cfg.staff_role_id || ''}
        roles={roles}
        onChange={(id) => setCfg({ ...cfg, staff_role_id: id })}
      />
      <RoleSelect
        label="Rôle instructeur (optionnel)"
        value={cfg.instructor_role_id || ''}
        roles={roles}
        onChange={(id) => setCfg({ ...cfg, instructor_role_id: id })}
        optional
      />
      <div>
        <label className="label">Rôles administrateurs reconnus dans les tickets</label>
        <p className="text-sm text-slate-400 mb-2">Sélectionnez les rôles qui peuvent prendre la main et gérer les tickets.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {roles.filter((role) => role.id !== cfg.guild_id && !role.managed).map((role) => (
            <label key={role.id} className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={cfg.admin_role_ids.includes(role.id)}
                onChange={(event) => setCfg({ ...cfg, admin_role_ids: event.target.checked
                  ? [...cfg.admin_role_ids, role.id] : cfg.admin_role_ids.filter((id) => id !== role.id) })} />
              {role.name}
            </label>
          ))}
        </div>
      </div>
      {cfg.instructor_role_id ? (
        <div>
          <label className="label">Motifs qui appellent l’instructeur</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1">
            {SUPPORT_MOTIFS.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  className="rounded"
                  checked={cfg.instructor_motifs.includes(m.id)}
                  onChange={() => toggleMotif(m.id)}
                />
                {m.label}
              </label>
            ))}
          </div>
        </div>
      ) : null}
      {Object.keys(cfg.category_ids || {}).length > 0 && (
        <p className="text-xs text-emerald-400">
          {Object.keys(cfg.category_ids).length} section(s) déjà liées.
        </p>
      )}
      {err && <p className="text-sm text-red-400">{err}</p>}
      {msg && <p className="text-sm text-emerald-400">{msg}</p>}
      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn-secondary" disabled={loading} onClick={() => save(false)}>
          <Save className="h-4 w-4 inline mr-1" />
          Enregistrer
        </button>
        <button type="button" className="btn-primary" disabled={loading} onClick={() => save(true)}>
          <Bot className="h-4 w-4 inline mr-1" />
          {loading ? 'Discord…' : 'Créer panel + sections'}
        </button>
        <button type="button" className="btn-secondary" disabled={loading} onClick={() => repairSlash()}>
          <Slash className="h-4 w-4 inline mr-1" />
          Réparer /register (tickets)
        </button>
      </div>
      {updateReset && (
        <div className="space-y-2 pt-4 border-t border-slate-700/50 text-sm text-slate-300" aria-live="polite">
          <h3 className="font-semibold">Réinitialisation des anciens tickets</h3>
          {updateReset.status === 'ready' ? (
            <>
              <p>{updateReset.completed} / {updateReset.total} tickets traités. Les nouveaux tickets sont conservés.</p>
              {!!updateReset.retrying && <p className="text-amber-300">{updateReset.retrying} ticket(s) en attente d’une nouvelle tentative.</p>}
              {!!updateReset.dm_unavailable && <p className="text-amber-300">{updateReset.dm_unavailable} demandeur(s) n’ont pas pu recevoir de message privé. Leurs tickets ont été supprimés ; ils doivent en rouvrir un.</p>}
            </>
          ) : (
            <p className="text-amber-300">{updateReset.status === 'migration_required'
              ? 'La réinitialisation attend la mise à jour de la base de données.'
              : 'Le suivi est momentanément indisponible.'}</p>
          )}
          <button type="button" className="btn-secondary" onClick={() => void refreshTickets()}>Actualiser le suivi</button>
        </div>
      )}
    </div>
    </div>
  );
}
