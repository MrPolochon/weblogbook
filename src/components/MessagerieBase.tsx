'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import {
  Inbox, Send, CreditCard, Mail, Trash2, Loader2, X,
  CheckCheck, CheckSquare, Search, ArrowLeft, PenLine,
  Megaphone, User, Reply, Minimize2, Maximize2, MailOpen,
} from 'lucide-react';
import ChequeVisuel from '@/components/ChequeVisuel';
import ChequesAEncaisserBanner from '@/components/ChequesAEncaisserBanner';
import MessageContent from '@/components/MessageContent';
import UserAvatar from '@/components/UserAvatar';
import BroadcastAudienceSelector, { BroadcastAudience, audienceLabel } from '@/components/BroadcastAudienceSelector';
import { formatDateTimeUTC } from '@/lib/date-utils';
import { toast } from 'sonner';

interface Message {
  id: string;
  expediteur_id: string | null;
  destinataire_id: string;
  titre: string;
  contenu: string;
  lu: boolean;
  created_at: string;
  type_message: string;
  cheque_montant: number | null;
  cheque_encaisse: boolean;
  cheque_libelle: string | null;
  cheque_numero_vol: string | null;
  cheque_compagnie_nom: string | null;
  cheque_pour_compagnie: boolean;
  expediteur?: { identifiant: string } | { identifiant: string }[] | null;
  destinataire?: { identifiant: string } | { identifiant: string }[] | null;
}

interface Utilisateur { id: string; identifiant: string; }

export type ColorTheme = 'emerald' | 'blue' | 'orange' | 'violet';

interface ThemeConfig {
  composeBtn: string;
  navActiveBg: string;
  navActiveText: string;
  badge: string;
  unreadDot: string;
  unreadDate: string;
  rowSelected: string;
  msgBorderL: string;
  sendBtn: string;
  ringFocus: string;
  replyBtn: string;
}

const THEMES: Record<ColorTheme, ThemeConfig> = {
  emerald: {
    composeBtn: 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-900/30',
    navActiveBg: 'bg-emerald-500/15',
    navActiveText: 'text-emerald-300 font-semibold',
    badge: 'bg-emerald-500/20 text-emerald-300',
    unreadDot: 'bg-emerald-400',
    unreadDate: 'text-emerald-400',
    rowSelected: 'bg-emerald-500/10 border-l-emerald-500',
    msgBorderL: 'border-l-emerald-500',
    sendBtn: 'bg-emerald-600 hover:bg-emerald-500',
    ringFocus: 'focus-within:border-emerald-500/60',
    replyBtn: 'hover:text-emerald-300 hover:bg-emerald-500/10',
  },
  blue: {
    composeBtn: 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-900/30',
    navActiveBg: 'bg-blue-500/15',
    navActiveText: 'text-blue-300 font-semibold',
    badge: 'bg-blue-500/20 text-blue-300',
    unreadDot: 'bg-blue-400',
    unreadDate: 'text-blue-400',
    rowSelected: 'bg-blue-500/10 border-l-blue-500',
    msgBorderL: 'border-l-blue-500',
    sendBtn: 'bg-blue-600 hover:bg-blue-500',
    ringFocus: 'focus-within:border-blue-500/60',
    replyBtn: 'hover:text-blue-300 hover:bg-blue-500/10',
  },
  orange: {
    composeBtn: 'bg-orange-600 hover:bg-orange-500 text-white shadow-orange-900/30',
    navActiveBg: 'bg-orange-500/15',
    navActiveText: 'text-orange-300 font-semibold',
    badge: 'bg-orange-500/20 text-orange-300',
    unreadDot: 'bg-orange-400',
    unreadDate: 'text-orange-400',
    rowSelected: 'bg-orange-500/10 border-l-orange-500',
    msgBorderL: 'border-l-orange-500',
    sendBtn: 'bg-orange-600 hover:bg-orange-500',
    ringFocus: 'focus-within:border-orange-500/60',
    replyBtn: 'hover:text-orange-300 hover:bg-orange-500/10',
  },
  violet: {
    composeBtn: 'bg-violet-600 hover:bg-violet-500 text-white shadow-violet-900/30',
    navActiveBg: 'bg-violet-500/15',
    navActiveText: 'text-violet-300 font-semibold',
    badge: 'bg-violet-500/20 text-violet-300',
    unreadDot: 'bg-violet-400',
    unreadDate: 'text-violet-400',
    rowSelected: 'bg-violet-500/10 border-l-violet-500',
    msgBorderL: 'border-l-violet-500',
    sendBtn: 'bg-violet-600 hover:bg-violet-500',
    ringFocus: 'focus-within:border-violet-500/60',
    replyBtn: 'hover:text-violet-300 hover:bg-violet-500/10',
  },
};

export interface MessagerieBaseProps {
  messagesRecus: Message[];
  messagesEnvoyes: Message[];
  utilisateurs: Utilisateur[];
  currentUserIdentifiant: string;
  isAdmin?: boolean;
  colorTheme: ColorTheme;
  title: string;
  chequeTypes: string[];
  chequesHref?: string;
  photoByIdentifiant?: Record<string, string | null>;
}

function getIdentifiant(obj: { identifiant: string } | { identifiant: string }[] | null | undefined): string {
  if (!obj) return 'Système';
  if (Array.isArray(obj)) return obj[0]?.identifiant || 'Système';
  return obj.identifiant || 'Système';
}

function formatRelativeDate(dateStr: string): string {
  const now = new Date();
  const d = new Date(dateStr);
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  const diffH = Math.floor(diffMs / 3_600_000);
  const diffD = Math.floor(diffMs / 86_400_000);
  if (diffMin < 1) return "À l'instant";
  if (diffMin < 60) return `${diffMin} min`;
  if (diffH < 24) return `${diffH} h`;
  if (diffD === 1) return 'Hier';
  if (diffD < 7) return `${diffD} j`;
  const day = String(d.getUTCDate()).padStart(2, '0');
  const months = ['jan', 'fév', 'mar', 'avr', 'mai', 'jun', 'jul', 'aoû', 'sep', 'oct', 'nov', 'déc'];
  if (d.getUTCFullYear() === now.getUTCFullYear()) return `${day} ${months[d.getUTCMonth()]}`;
  return `${day}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

function truncate(text: string, max: number): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max)}…`;
}

type FolderId = 'inbox' | 'unread' | 'cheques' | 'sent';

export default function MessagerieBase({
  messagesRecus,
  messagesEnvoyes,
  utilisateurs,
  currentUserIdentifiant,
  isAdmin = false,
  colorTheme,
  title,
  chequeTypes,
  chequesHref = '/messagerie',
  photoByIdentifiant = {},
}: MessagerieBaseProps) {
  const th = THEMES[colorTheme];

  const [localRecus, setLocalRecus] = useState<Message[]>(messagesRecus);
  const [localEnvoyes, setLocalEnvoyes] = useState<Message[]>(messagesEnvoyes);
  const [activeFolder, setActiveFolder] = useState<FolderId>('inbox');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [loading, setLoading] = useState(false);
  const [mobileShowDetail, setMobileShowDetail] = useState(false);

  // Fenêtre flottante Nouveau message (style Gmail)
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeMinimized, setComposeMinimized] = useState(false);
  const [composeDestinataire, setComposeDestinataire] = useState('');
  const [composeTitre, setComposeTitre] = useState('');
  const [composeContenu, setComposeContenu] = useState('');
  const [composeSending, setComposeSending] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);
  const [destSearch, setDestSearch] = useState('');
  const [destDropdownOpen, setDestDropdownOpen] = useState(false);
  const [composeMode, setComposeMode] = useState<'individuel' | 'diffusion'>('individuel');
  const [broadcastAudience, setBroadcastAudience] = useState<BroadcastAudience | null>(null);
  const destRef = useRef<HTMLDivElement>(null);

  const [encaisserToutLoading, setEncaisserToutLoading] = useState(false);
  const [encaisserToutRecap, setEncaisserToutRecap] = useState<{
    nb_cheques: number; total: number; par_compte: { label: string; nb: number; total: number }[];
  } | null>(null);
  const [markAllLoading, setMarkAllLoading] = useState(false);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (destRef.current && !destRef.current.contains(e.target as Node)) setDestDropdownOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cheques = useMemo(() => localRecus.filter(m => chequeTypes.includes(m.type_message)), [localRecus, chequeTypes]);
  const messagesNormaux = useMemo(() => localRecus.filter(m => !chequeTypes.includes(m.type_message)), [localRecus, chequeTypes]);
  const totalUnread = useMemo(() => localRecus.filter(m => !m.lu).length, [localRecus]);
  const chequesAEncaisser = useMemo(() => cheques.filter(c => !c.cheque_encaisse).length, [cheques]);

  const folderMessages = useMemo((): Message[] => {
    let base: Message[] = [];
    switch (activeFolder) {
      case 'inbox':
        base = messagesNormaux;
        break;
      case 'unread':
        base = localRecus.filter(m => !m.lu);
        break;
      case 'cheques':
        base = cheques;
        break;
      case 'sent':
        base = localEnvoyes;
        break;
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(m => {
      const peer = activeFolder === 'sent' ? getIdentifiant(m.destinataire) : getIdentifiant(m.expediteur);
      return (
        peer.toLowerCase().includes(q) ||
        m.titre.toLowerCase().includes(q) ||
        m.contenu.toLowerCase().includes(q)
      );
    });
  }, [activeFolder, messagesNormaux, localRecus, cheques, localEnvoyes, searchQuery]);

  const currentUnreadCount = useMemo(() => {
    if (activeFolder === 'sent') return 0;
    return folderMessages.filter(m => !m.lu).length;
  }, [activeFolder, folderMessages]);

  const filteredUtilisateurs = useMemo(() => {
    if (!destSearch.trim()) return utilisateurs;
    const q = destSearch.toLowerCase();
    return utilisateurs.filter(u => u.identifiant.toLowerCase().includes(q));
  }, [utilisateurs, destSearch]);

  const selectedDestName = useMemo(() => {
    if (!composeDestinataire) return '';
    return utilisateurs.find(u => u.id === composeDestinataire)?.identifiant || '';
  }, [composeDestinataire, utilisateurs]);

  const patchLocal = useCallback((id: string, patch: Partial<Message>) => {
    setLocalRecus(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));
    setLocalEnvoyes(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));
    setSelectedMessage(prev => (prev?.id === id ? { ...prev, ...patch } : prev));
  }, []);

  const removeLocal = useCallback((id: string) => {
    setLocalRecus(prev => prev.filter(m => m.id !== id));
    setLocalEnvoyes(prev => prev.filter(m => m.id !== id));
    setSelectedMessage(prev => (prev?.id === id ? null : prev));
  }, []);

  async function handleMarkAsRead(id: string) {
    patchLocal(id, { lu: true });
    const res = await fetch(`/api/messages/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'marquer_lu' }),
    });
    if (!res.ok) {
      patchLocal(id, { lu: false });
      console.error('[MESSAGERIE] Erreur marquage lu:', await res.text());
    }
  }

  const handleMarkAllAsRead = useCallback(async () => {
    const unread = folderMessages.filter(m => !m.lu);
    if (unread.length === 0) return;
    setMarkAllLoading(true);
    unread.forEach(m => patchLocal(m.id, { lu: true }));
    try {
      const res = await fetch('/api/messages/marquer-tout-lu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: unread.map(m => m.id) }),
      });
      if (!res.ok) throw new Error(await res.text());
      toast.success(`${unread.length} message${unread.length > 1 ? 's' : ''} marqué${unread.length > 1 ? 's' : ''} comme lu${unread.length > 1 ? 's' : ''}`);
    } catch {
      unread.forEach(m => patchLocal(m.id, { lu: false }));
      toast.error('Erreur marquage lu');
    } finally {
      setMarkAllLoading(false);
    }
  }, [folderMessages, patchLocal]);

  async function handleDelete(id: string, e?: React.MouseEvent) {
    e?.stopPropagation();
    if (!confirm('Supprimer ce message ?')) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/messages/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      removeLocal(id);
      if (selectedMessage?.id === id) setMobileShowDetail(false);
      toast.success('Message supprimé');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setLoading(false);
    }
  }

  async function handleEncaisser(id: string) {
    try {
      const res = await fetch(`/api/messages/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'encaisser' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      patchLocal(id, { cheque_encaisse: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur encaissement');
      throw err;
    }
  }

  async function handleEncaisserTout() {
    setEncaisserToutLoading(true);
    try {
      const res = await fetch('/api/messages/encaisser-tout', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setEncaisserToutRecap(data);
      cheques.filter(c => !c.cheque_encaisse).forEach(c => patchLocal(c.id, { cheque_encaisse: true }));
      if (Array.isArray(data.erreurs_partielles) && data.erreurs_partielles.length > 0) {
        toast.warning(`${data.erreurs_partielles.length} chèque(s) non encaissé(s).`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setEncaisserToutLoading(false);
    }
  }

  function openNewCompose() {
    setComposeDestinataire('');
    setDestSearch('');
    setComposeTitre('');
    setComposeContenu('');
    setComposeError(null);
    setComposeMode('individuel');
    setBroadcastAudience(null);
    setComposeMinimized(false);
    setComposeOpen(true);
  }

  function handleReply(msg: Message, e?: React.MouseEvent) {
    e?.stopPropagation();
    if (!msg.expediteur_id) return;
    setComposeMode('individuel');
    setComposeDestinataire(msg.expediteur_id);
    setDestSearch(getIdentifiant(msg.expediteur));
    setComposeTitre(msg.titre.startsWith('RE: ') ? msg.titre : `RE: ${msg.titre}`);
    setComposeContenu('');
    setComposeError(null);
    setComposeMinimized(false);
    setComposeOpen(true);
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    setComposeError(null);
    if (!composeTitre.trim() || !composeContenu.trim()) { setComposeError('Objet et message requis'); return; }
    const isBroadcast = isAdmin && composeMode === 'diffusion';
    if (!isBroadcast && !composeDestinataire) { setComposeError('Destinataire requis'); return; }
    if (isBroadcast && !broadcastAudience) { setComposeError('Sélectionnez une audience'); return; }
    setComposeSending(true);
    try {
      const payload = isBroadcast
        ? { broadcast_audience: broadcastAudience, titre: composeTitre.trim(), contenu: composeContenu.trim() }
        : { destinataire_id: composeDestinataire, titre: composeTitre.trim(), contenu: composeContenu.trim() };
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const destName = isBroadcast ? audienceLabel(broadcastAudience!) : selectedDestName;
      if (data.message) setLocalEnvoyes(prev => [data.message, ...prev]);
      setComposeOpen(false);
      setComposeDestinataire(''); setComposeTitre(''); setComposeContenu(''); setDestSearch('');
      setBroadcastAudience(null); setComposeMode('individuel');
      if (isBroadcast && data.recipients_count != null) {
        toast.success(`Diffusion envoyée à ${data.recipients_count} destinataire${data.recipients_count > 1 ? 's' : ''} (${destName})`);
      } else {
        toast.success(`Message envoyé à ${destName}`);
      }
    } catch (err) {
      setComposeError(err instanceof Error ? err.message : 'Erreur');
    } finally {
      setComposeSending(false);
    }
  }

  function selectMessage(msg: Message) {
    setSelectedMessage(msg);
    setMobileShowDetail(true);
    if (!msg.lu && activeFolder !== 'sent' && msg.destinataire_id) {
      void handleMarkAsRead(msg.id);
    }
  }

  const folders: { id: FolderId; label: string; icon: React.ComponentType<{ className?: string }>; count: number }[] = [
    { id: 'inbox', label: 'Boîte de réception', icon: Inbox, count: messagesNormaux.filter(m => !m.lu).length },
    { id: 'unread', label: 'Non lus', icon: MailOpen, count: totalUnread },
    { id: 'cheques', label: 'Chèques', icon: CreditCard, count: chequesAEncaisser },
    { id: 'sent', label: 'Envoyés', icon: Send, count: 0 },
  ];

  function renderBadge(msg: Message) {
    if (chequeTypes.includes(msg.type_message)) {
      return (
        <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${msg.cheque_encaisse ? 'bg-slate-700/60 text-slate-400' : th.badge}`}>
          {msg.cheque_encaisse ? 'Encaissé' : `${msg.cheque_montant?.toLocaleString('fr-FR')} F$`}
        </span>
      );
    }
    if (msg.type_message === 'broadcast') {
      return (
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 inline-flex items-center gap-1">
          <Megaphone className="h-2.5 w-2.5" />Diffusion
        </span>
      );
    }
    return null;
  }

  function renderAvatar(name: string) {
    return <UserAvatar identifiant={name} photoUrl={photoByIdentifiant[name] ?? null} size="sm" />;
  }

  const isBroadcast = isAdmin && composeMode === 'diffusion';
  const canSend = composeTitre.trim() && composeContenu.trim() && (isBroadcast ? !!broadcastAudience : !!composeDestinataire);

  return (
    <div className="space-y-3">
      <ChequesAEncaisserBanner count={chequesAEncaisser} href={chequesHref} />

      {/* Conteneur principal style Gmail */}
      <div
        className="rounded-2xl border border-slate-800/80 bg-[#0b1220] shadow-2xl overflow-hidden flex flex-col"
        style={{ height: 'calc(100dvh - 11.5rem)', minHeight: '520px' }}
      >
        {/* Barre supérieure : Titre + Recherche Gmail + Actions */}
        <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 border-b border-slate-800/80 bg-slate-900/60 shrink-0">
          <div className="flex items-center gap-2.5 mr-2">
            <div className="p-2 rounded-xl bg-slate-800/80 border border-slate-700/60">
              <Mail className="h-4 w-4 text-slate-200" />
            </div>
            <span className="text-sm font-bold text-slate-100 hidden sm:inline">{title}</span>
          </div>

          {/* Barre de recherche façon Gmail */}
          <div className={`flex-1 min-w-[200px] max-w-xl flex items-center gap-2 rounded-full bg-slate-800/70 border border-slate-700/60 px-3.5 py-1.5 transition-colors ${th.ringFocus}`}>
            <Search className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Rechercher dans les messages…"
              className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')} className="text-slate-400 hover:text-slate-200">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            {currentUnreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                disabled={markAllLoading}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/70 bg-slate-800/60 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors disabled:opacity-50"
              >
                {markAllLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckSquare className="h-3.5 w-3.5" />}
                <span className="hidden md:inline">Tout marquer lu</span>
              </button>
            )}
            {activeFolder === 'cheques' && chequesAEncaisser >= 2 && (
              <button
                type="button"
                onClick={handleEncaisserTout}
                disabled={encaisserToutLoading}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 transition-colors disabled:opacity-50"
              >
                {encaisserToutLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}
                <span>Tout encaisser ({chequesAEncaisser})</span>
              </button>
            )}
            <button
              type="button"
              onClick={openNewCompose}
              className={`inline-flex lg:hidden items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-md transition-colors ${th.composeBtn}`}
            >
              <PenLine className="h-3.5 w-3.5" />
              Écrire
            </button>
          </div>
        </div>

        {/* Navigation mobile */}
        {!mobileShowDetail && (
          <div className="flex lg:hidden overflow-x-auto gap-1 px-3 py-2 border-b border-slate-800/70 bg-slate-900/30 shrink-0 scrollbar-hide">
            {folders.map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => { setActiveFolder(f.id); setSelectedMessage(null); }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs whitespace-nowrap transition-colors ${
                  activeFolder === f.id ? `${th.navActiveBg} ${th.navActiveText}` : 'text-slate-400 hover:bg-slate-800/50'
                }`}
              >
                <f.icon className="h-3.5 w-3.5" />
                <span>{f.label}</span>
                {f.count > 0 && <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${th.badge}`}>{f.count}</span>}
              </button>
            ))}
          </div>
        )}

        {/* Corps 3 colonnes (Sidebar Gmail | Liste | Lecture) */}
        <div className="flex flex-1 min-h-0">
          {/* Colonne 1 : Sidebar Gmail */}
          <aside className="hidden lg:flex flex-col w-56 border-r border-slate-800/70 bg-slate-950/40 p-3 shrink-0">
            <button
              type="button"
              onClick={openNewCompose}
              className={`flex items-center justify-center gap-2.5 w-full rounded-2xl px-4 py-3 text-sm font-semibold shadow-lg transition-all mb-4 ${th.composeBtn}`}
            >
              <PenLine className="h-4 w-4" />
              <span>Nouveau message</span>
            </button>

            <nav className="space-y-1">
              {folders.map(f => {
                const active = activeFolder === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => { setActiveFolder(f.id); setSelectedMessage(null); setMobileShowDetail(false); }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-full text-sm transition-colors ${
                      active ? `${th.navActiveBg} ${th.navActiveText}` : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                    }`}
                  >
                    <f.icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{f.label}</span>
                    {f.count > 0 && (
                      <span className={`ml-auto text-[11px] font-bold px-2 py-0.5 rounded-full ${active ? th.badge : 'text-slate-400'}`}>
                        {f.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Colonne 2 : Liste des messages */}
          <section className={`${mobileShowDetail ? 'hidden' : 'flex'} lg:flex flex-col flex-1 min-w-0 border-r border-slate-800/70 lg:max-w-[420px] xl:max-w-[460px]`}>
            {encaisserToutRecap && (
              <div className="m-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-300">
                    {encaisserToutRecap.nb_cheques} chèque{encaisserToutRecap.nb_cheques > 1 ? 's' : ''} encaissé{encaisserToutRecap.nb_cheques > 1 ? 's' : ''}
                  </span>
                  <button type="button" onClick={() => setEncaisserToutRecap(null)} className="text-slate-400 hover:text-slate-200">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {encaisserToutRecap.par_compte.map((c, i) => (
                  <div key={i} className="flex justify-between text-[11px]">
                    <span className="text-slate-300">{c.label}</span>
                    <span className="text-emerald-400 font-medium">+{c.total.toLocaleString('fr-FR')} F$</span>
                  </div>
                ))}
                <div className="pt-1 border-t border-emerald-500/20 flex justify-between text-xs font-semibold">
                  <span className="text-slate-100">Total crédité</span>
                  <span className="text-emerald-300">{encaisserToutRecap.total.toLocaleString('fr-FR')} F$</span>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/50">
              {folderMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-slate-500 p-6 text-center">
                  <Mail className="h-10 w-10 mb-2 opacity-25" />
                  <p className="text-sm font-medium text-slate-400">
                    {searchQuery ? 'Aucun résultat pour cette recherche' : 'Aucun message ici'}
                  </p>
                </div>
              ) : (
                folderMessages.map(msg => {
                  const isSent = activeFolder === 'sent';
                  const unread = !msg.lu && !isSent;
                  const sel = selectedMessage?.id === msg.id;
                  const name = isSent ? getIdentifiant(msg.destinataire) : getIdentifiant(msg.expediteur);
                  return (
                    <div
                      key={msg.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectMessage(msg)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') selectMessage(msg); }}
                      className={`group relative flex items-start gap-3 px-4 py-3 cursor-pointer border-l-2 transition-colors ${
                        sel
                          ? th.rowSelected
                          : unread
                            ? 'border-l-transparent bg-slate-800/35 hover:bg-slate-800/60'
                            : 'border-l-transparent hover:bg-slate-800/30'
                      }`}
                    >
                      <div className="pt-0.5 shrink-0">{renderAvatar(name)}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {unread && <span className={`w-2 h-2 rounded-full ${th.unreadDot} shrink-0`} />}
                            <span className={`text-sm truncate ${unread ? 'font-bold text-white' : 'font-medium text-slate-300'}`}>
                              {isSent ? `À : ${name}` : name}
                            </span>
                          </div>
                          <span className={`text-[11px] shrink-0 group-hover:hidden ${unread ? `${th.unreadDate} font-semibold` : 'text-slate-500'}`}>
                            {formatRelativeDate(msg.created_at)}
                          </span>
                          {/* Actions rapides au survol façon Gmail */}
                          <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                            {!isSent && msg.expediteur_id && (
                              <button
                                type="button"
                                onClick={e => handleReply(msg, e)}
                                className="p-1 rounded-md text-slate-400 hover:bg-slate-700 hover:text-white"
                                title="Répondre"
                              >
                                <Reply className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {!isSent && (
                              <button
                                type="button"
                                onClick={e => void handleDelete(msg.id, e)}
                                className="p-1 rounded-md text-slate-400 hover:bg-red-500/20 hover:text-red-400"
                                title="Supprimer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <span className={`text-xs truncate ${unread ? 'font-semibold text-slate-100' : 'text-slate-300'}`}>
                            {msg.titre}
                          </span>
                          <div className="shrink-0">{renderBadge(msg)}</div>
                        </div>

                        <p className="text-xs text-slate-500 truncate mt-0.5">{truncate(msg.contenu, 90)}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Colonne 3 : Panneau de lecture */}
          <section className={`${mobileShowDetail ? 'flex' : 'hidden'} lg:flex flex-col flex-1 min-w-0 bg-slate-950/20`}>
            {!selectedMessage ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 p-6 text-center">
                <Mail className="h-12 w-12 mb-3 opacity-20" />
                <p className="text-sm font-medium text-slate-400">Sélectionnez un message pour le lire</p>
              </div>
            ) : (
              <div className="h-full flex flex-col">
                <div className="flex items-center gap-1.5 px-4 py-2.5 border-b border-slate-800/70 shrink-0">
                  <button
                    type="button"
                    onClick={() => { setMobileShowDetail(false); setSelectedMessage(null); }}
                    className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 lg:hidden"
                    title="Retour à la liste"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  {activeFolder !== 'sent' && selectedMessage.expediteur_id && (
                    <button
                      type="button"
                      onClick={() => handleReply(selectedMessage)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 transition-colors ${th.replyBtn}`}
                    >
                      <Reply className="h-3.5 w-3.5" />
                      Répondre
                    </button>
                  )}
                  {activeFolder !== 'sent' && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(selectedMessage.id)}
                      disabled={loading}
                      className="p-2 rounded-lg hover:bg-red-500/15 text-slate-400 hover:text-red-400 disabled:opacity-50"
                      title="Supprimer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={() => { setSelectedMessage(null); setMobileShowDetail(false); }}
                    className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hidden lg:block"
                    title="Fermer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className={`px-6 py-4 border-b border-slate-800/60 border-l-4 ${selectedMessage.type_message === 'broadcast' ? 'border-l-amber-500' : th.msgBorderL} shrink-0`}>
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-lg font-bold text-slate-100 break-words">{selectedMessage.titre}</h2>
                    {renderBadge(selectedMessage)}
                  </div>
                  <div className="flex items-center gap-2.5 mt-3">
                    {renderAvatar(activeFolder === 'sent' ? getIdentifiant(selectedMessage.destinataire) : getIdentifiant(selectedMessage.expediteur))}
                    <div>
                      <p className="text-sm font-medium text-slate-200">
                        {activeFolder === 'sent'
                          ? `À : ${getIdentifiant(selectedMessage.destinataire)}`
                          : getIdentifiant(selectedMessage.expediteur)}
                      </p>
                      <p className="text-xs text-slate-500">{formatDateTimeUTC(selectedMessage.created_at)}</p>
                    </div>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto px-6 py-5">
                  {chequeTypes.includes(selectedMessage.type_message) && selectedMessage.cheque_montant != null ? (
                    <div className="space-y-5">
                      <MessageContent className="text-slate-200 leading-relaxed" content={selectedMessage.contenu} />
                      <ChequeVisuel
                        id={selectedMessage.id}
                        montant={selectedMessage.cheque_montant}
                        destinataire={currentUserIdentifiant}
                        compagnieNom={selectedMessage.cheque_compagnie_nom || undefined}
                        numeroVol={selectedMessage.cheque_numero_vol || undefined}
                        libelle={selectedMessage.cheque_libelle || undefined}
                        date={selectedMessage.created_at}
                        encaisse={selectedMessage.cheque_encaisse}
                        pourCompagnie={selectedMessage.cheque_pour_compagnie}
                        onEncaisser={selectedMessage.cheque_encaisse ? undefined : () => handleEncaisser(selectedMessage.id)}
                      />
                    </div>
                  ) : (
                    <MessageContent className="text-slate-200 leading-relaxed" content={selectedMessage.contenu} />
                  )}
                </div>

                {activeFolder !== 'sent' && selectedMessage.expediteur_id && (
                  <div className="px-6 py-3 border-t border-slate-800/60 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleReply(selectedMessage)}
                      className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900/70 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Reply className="h-3.5 w-3.5" />
                      Répondre à {getIdentifiant(selectedMessage.expediteur)}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Fenêtre flottante Nouveau message (style Gmail, bas droite) */}
      {composeOpen && (
        <div
          className={`fixed z-50 right-3 sm:right-6 bottom-0 w-[calc(100vw-1.5rem)] sm:w-[480px] rounded-t-2xl border border-slate-700/80 bg-[#0d1526] shadow-2xl flex flex-col overflow-hidden transition-all ${
            composeMinimized ? 'h-12' : 'max-h-[82dvh]'
          }`}
        >
          {/* En-tête de la fenêtre flottante */}
          <div
            onClick={() => setComposeMinimized(v => !v)}
            className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800 cursor-pointer select-none"
          >
            <span className="text-xs font-semibold text-slate-100 truncate">
              {composeTitre.trim() ? composeTitre : 'Nouveau message'}
            </span>
            <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setComposeMinimized(v => !v)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                title={composeMinimized ? 'Agrandir' : 'Réduire'}
              >
                {composeMinimized ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                title="Fermer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {!composeMinimized && (
            <form onSubmit={handleSendMessage} className="flex flex-col flex-1 min-h-0">
              {isAdmin && (
                <div className="flex items-center gap-1 px-4 py-2 border-b border-slate-800/70 bg-slate-900/40">
                  <button
                    type="button"
                    onClick={() => setComposeMode('individuel')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                      composeMode === 'individuel' ? `${th.sendBtn} text-white` : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <User className="h-3 w-3" />Individuel
                  </button>
                  <button
                    type="button"
                    onClick={() => setComposeMode('diffusion')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                      composeMode === 'diffusion' ? 'bg-amber-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Megaphone className="h-3 w-3" />Diffusion
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                {isBroadcast ? (
                  <div>
                    <BroadcastAudienceSelector value={broadcastAudience} onChange={setBroadcastAudience} />
                    {broadcastAudience && (
                      <p className="text-xs text-slate-400 mt-1.5">
                        Audience : <strong className="text-amber-300">{audienceLabel(broadcastAudience)}</strong>
                      </p>
                    )}
                  </div>
                ) : (
                  <div ref={destRef} className="relative border-b border-slate-800 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">À</span>
                      <input
                        type="text"
                        value={composeDestinataire ? selectedDestName : destSearch}
                        onChange={e => { setDestSearch(e.target.value); setComposeDestinataire(''); setDestDropdownOpen(true); }}
                        onFocus={() => setDestDropdownOpen(true)}
                        placeholder="Rechercher un destinataire…"
                        className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
                      />
                      {composeDestinataire && (
                        <button type="button" onClick={() => { setComposeDestinataire(''); setDestSearch(''); }} className="text-slate-500 hover:text-slate-300">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {destDropdownOpen && !composeDestinataire && (
                      <div className="absolute left-0 right-0 z-30 mt-2 max-h-44 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-xl">
                        {filteredUtilisateurs.length === 0 ? (
                          <p className="px-3 py-2 text-xs text-slate-500">Aucun résultat</p>
                        ) : (
                          filteredUtilisateurs.slice(0, 50).map(u => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => { setComposeDestinataire(u.id); setDestSearch(u.identifiant); setDestDropdownOpen(false); }}
                              className="w-full text-left px-3 py-2 text-sm text-slate-200 hover:bg-slate-800 flex items-center gap-2"
                            >
                              {renderAvatar(u.identifiant)}
                              <span>{u.identifiant}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                <input
                  type="text"
                  value={composeTitre}
                  onChange={e => setComposeTitre(e.target.value)}
                  placeholder="Objet"
                  required
                  maxLength={200}
                  className="w-full border-b border-slate-800 bg-transparent pb-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
                />

                <textarea
                  value={composeContenu}
                  onChange={e => setComposeContenu(e.target.value)}
                  rows={8}
                  placeholder="Rédigez votre message…"
                  required
                  maxLength={10000}
                  className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none resize-none"
                />

                {composeError && <p className="text-red-400 text-xs">{composeError}</p>}
              </div>

              <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800 bg-slate-900/50">
                <button
                  type="submit"
                  disabled={composeSending || !canSend}
                  className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-40 ${
                    isBroadcast ? 'bg-amber-600 hover:bg-amber-500' : th.sendBtn
                  }`}
                >
                  {composeSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : (isBroadcast ? <Megaphone className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />)}
                  {isBroadcast ? 'Diffuser' : 'Envoyer'}
                </button>
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-800 hover:text-slate-300"
                  title="Supprimer le brouillon"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
