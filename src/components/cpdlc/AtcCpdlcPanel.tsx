'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, BellRing, Check, ChevronRight, MessageSquare, PhoneOff, Plane, Radio, RefreshCw, Send, Trash2, Volume2, X } from 'lucide-react';
import { useCpdlc } from '@/hooks/useCpdlc';
import { useCpdlcAlarm } from './useCpdlcAlarm';
import type { CpdlcCommand, CpdlcMessage, CpdlcStation } from '@/lib/cpdlc/types';
import { useAtcTheme } from '@/contexts/AtcThemeContext';
import { ATC_NAV_BTN, atcNavIdle, atcNavOpen } from '@/lib/atc-ui';
import { clearanceText, normalizeSelcal, oceanicClearanceText, routeStation } from '@/lib/cpdlc/policy';
import type { OceanicClearance } from '@/lib/cpdlc/policy';
import { playSelcalChime } from '@/lib/cpdlc/selcal';
import { cn } from '@/lib/utils';

type Clearance = NonNullable<Extract<CpdlcCommand, { action: 'respond' }>['clearance']>;
type EnrouteDirective =
  | 'CLEARED CLIMB TO'
  | 'CLEARED DESCEND TO'
  | 'MAINTAIN'
  | 'CLEARED DIRECT TO'
  | 'MAINTAIN SPEED'
  | 'FLY HEADING'
  | 'CONTACT'
  | 'SQUAWK'
  | 'UNABLE'
  | 'STANDBY';

type EnrouteClearance = {
  directive: EnrouteDirective;
  value: string;
  restriction: string;
  text: string;
};

type Editor =
  | 'choice'
  | 'clearance'
  | 'preview'
  | 'oceanic'
  | 'oceanic_preview'
  | 'enroute'
  | 'enroute_preview'
  | 'aircraft_clearance'
  | 'aircraft_clearance_preview'
  | 'aircraft_selcal'
  | 'aircraft_handover'
  | 'aircraft_terminate'
  | 'text'
  | 'transfer'
  | 'compose'
  | null;

const upper = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const todayTmi = () => {
  const now = new Date();
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const day = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - start) / 86_400_000);
  return String(day).padStart(3, '0');
};
const emptyClearance: Clearance = { destination: '', departure: '', altitude: '', squawk: '', frequency: '', text: '' };
const emptyOceanic: OceanicClearance = { flight_no: '', track_route: '', tmi: todayTmi(), entry_point: '', eta: '', level: '', mach: '', slop: '0 NM', restriction: '', text: '' };
const emptyEnroute: EnrouteClearance = { directive: 'CLEARED CLIMB TO', value: '', restriction: '', text: '' };
const time = (value: string) => new Date(value).toISOString().slice(11, 16) + 'Z';

const isLogonMessage = (message: CpdlcMessage) => upper(message.body).startsWith('LOGON REQUEST');
const isOceanicRequest = (message: CpdlcMessage) => upper(message.body).startsWith('OCEANIC CLEARANCE REQUEST');
const isEnrouteRequest = (message: CpdlcMessage) => upper(message.body).startsWith('ATC REQUEST');
const isPositionReport = (message: CpdlcMessage) => upper(message.body).startsWith('POSITION REPORT');
const isHandoverNotice = (message: CpdlcMessage) => upper(message.body).startsWith('HANDOVER INCOMING');

const POSITION_FLOW = [
  'Delivery',
  'Clairance',
  'Ground',
  'Tower',
  'DEP',
  'APP',
  'Center',
  'Oceanic 1',
  'Oceanic 2',
  'Oceanic 3',
  'Oceanic 4',
  'Oceanic 5',
];
const STALE_SESSION_MS = 90 * 60 * 1000;

const kindLabel = (message: CpdlcMessage) => {
  if (typeof message.payload.request_type === 'string') return message.payload.request_type + ' REQUEST';
  if (isLogonMessage(message)) return 'LOGON REQUEST';
  if (isOceanicRequest(message)) return 'OCEANIC REQ';
  if (isHandoverNotice(message)) return 'SECTOR HANDOVER';
  if (isEnrouteRequest(message)) return 'ATC REQUEST';
  if (isPositionReport(message)) return 'POSITION REPORT';
  return message.kind.replace('_', ' ');
};

const stationLabel = (station: { code: string; position: string }) => {
  const code = upper(station.code).trim();
  const pos = upper(station.position).trim().replace(/\s+/g, '');
  return code.includes('_') ? code : `${code}_${pos}`;
};

export function clearancePreview(clearance: Clearance): string {
  return clearanceText(clearance);
}

export function enroutePreview(enroute: EnrouteClearance): string {
  const main = ['UNABLE', 'STANDBY'].includes(enroute.directive)
    ? enroute.directive
    : `${enroute.directive} ${upper(enroute.value).trim()}`.trim();
  const lines = [main];
  if (enroute.restriction.trim()) lines.push(upper(enroute.restriction).trim());
  if (enroute.text.trim()) lines.push(upper(enroute.text).trim());
  return lines.join('\n');
}

export default function AtcCpdlcPanel() {
  const { theme } = useAtcTheme();
  const dark = theme === 'dark';
  const { data, error, loading, busy, refresh, act } = useCpdlc();
  const messages = useMemo(() => data?.messages ?? [], [data?.messages]);
  const unread = useMemo(() => messages.filter(message => message.incoming && !message.acknowledged), [messages]);
  const alarm = useCpdlcAlarm(unread.length > 0);
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedAircraft, setSelectedAircraft] = useState<string | null>(null);
  const [dismissedAt, setDismissedAt] = useState<Record<string, number>>({});
  const [editor, setEditor] = useState<Editor>(null);
  const [clearance, setClearance] = useState<Clearance>(emptyClearance);
  const [oceanic, setOceanic] = useState<OceanicClearance>(emptyOceanic);
  const [enroute, setEnroute] = useState<EnrouteClearance>(emptyEnroute);
  const [selcalInput, setSelcalInput] = useState('');
  const [selcalCheck, setSelcalCheck] = useState(true);
  const [replyText, setReplyText] = useState('');
  const [recipient, setRecipient] = useState('');
  const [transferSession, setTransferSession] = useState('');
  const [handoverSessionId, setHandoverSessionId] = useState('');
  const [voiceFrequency, setVoiceFrequency] = useState('');
  const [terminateReason, setTerminateReason] = useState('END OF ATC SERVICE');
  const [actionError, setActionError] = useState('');
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const rightPane = useRef<HTMLDivElement>(null);
  const draftMessageId = useRef<string | null>(null);
  const requestId = useRef<string | null>(null);
  const requestContent = useRef<string | null>(null);

  const selected = messages.find(message => message.id === selectedId);
  const selectedRequestPending = Boolean(selected && ['SENT', 'STANDBY', 'TIMED_OUT'].includes(selected.status));
  const selectedRequestAnswered = selected?.kind === 'CLEARANCE' && !selectedRequestPending;
  const selectedCoverageAirport = selected
    ? (typeof selected.payload.airport === 'string' && selected.payload.airport ? selected.payload.airport : selected.to_station)
    : '';
  const transferStations = selected
    ? (data?.stations ?? []).filter(station => station.user_id !== data?.user_id && routeStation([station], selectedCoverageAirport, selected.kind === 'CLEARANCE'))
    : [];
  const onlineControllers = useMemo(
    () => (data?.stations ?? []).filter(station => station.user_id !== data?.user_id),
    [data?.stations, data?.user_id],
  );
  const myStation = useMemo(
    () => (data?.stations ?? []).find(station => station.user_id === data?.user_id),
    [data?.stations, data?.user_id],
  );
  const isIzocController = upper(myStation?.code ?? data?.station ?? '').startsWith('IZOC');
  const visibleMessages = (filter === 'unread' ? unread : messages).slice().sort((a, b) => b.created_at.localeCompare(a.created_at));

  const shell = dark ? 'bg-[#070d19] text-slate-100 border-slate-700/80' : 'bg-slate-50 text-slate-900 border-slate-300';
  const sidebarBg = dark ? 'bg-[#0b1324] border-slate-800' : 'bg-white border-slate-200';
  const cardBg = dark ? 'bg-slate-900/70 border-slate-800' : 'bg-white border-slate-200';
  const muted = dark ? 'text-slate-400' : 'text-slate-600';
  const field = cn('w-full rounded-lg border px-3 py-2 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-sky-500', dark ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-slate-50 border-slate-300 text-slate-900');
  const button = cn('inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40', dark ? 'border-slate-700 bg-slate-900/80 hover:bg-slate-800' : 'border-slate-300 bg-white hover:bg-slate-100');

  const sortedHandoverControllers = useMemo(() => {
    const myBaseIcao = upper(myStation?.code ?? data?.station ?? '').split('_')[0];
    const myPosIdx = myStation ? POSITION_FLOW.indexOf(myStation.position) : -1;

    const scoreStation = (st: CpdlcStation) => {
      const sameAirport = upper(st.code).split('_')[0] === myBaseIcao;
      const stPosIdx = POSITION_FLOW.indexOf(st.position);
      const isNextStep = myPosIdx !== -1 && stPosIdx > myPosIdx;
      const stepDistance = isNextStep ? stPosIdx - myPosIdx : 50 + (stPosIdx === -1 ? 99 : stPosIdx);
      return (sameAirport ? 0 : 100) + stepDistance;
    };

    return [...onlineControllers].sort((a, b) => scoreStation(a) - scoreStation(b));
  }, [onlineControllers, myStation, data?.station]);

  const recommendedHandoverId = useMemo(() => {
    if (!sortedHandoverControllers.length) return '';
    const first = sortedHandoverControllers[0];
    const myBaseIcao = upper(myStation?.code ?? data?.station ?? '').split('_')[0];
    const myPosIdx = myStation ? POSITION_FLOW.indexOf(myStation.position) : -1;
    const firstPosIdx = POSITION_FLOW.indexOf(first.position);
    const isLogicalNext =
      upper(first.code).split('_')[0] === myBaseIcao &&
      (myPosIdx === -1 || firstPosIdx > myPosIdx);
    return isLogicalNext ? first.session_id : '';
  }, [sortedHandoverControllers, myStation, data?.station]);

  const connectedAircraft = useMemo(() => {
    const active = new Map<string, { callsign: string; selcal?: string; since: string; lastActivityMs: number; lastMessageId: string }>();
    const chronological = messages.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
    const now = Date.now();

    for (const msg of chronological) {
      const bodyUpper = upper(msg.body);
      const fromCs = upper(msg.from_station).trim();
      const toCs = upper(msg.to_station).trim();
      const msgTs = Date.parse(msg.created_at) || now;
      const selcalMatch = bodyUpper.match(/SELCAL\s+([A-Z]{2}-?[A-Z]{2})/);
      const parsedSelcal = selcalMatch ? selcalMatch[1].replace(/^([A-Z]{2})([A-Z]{2})$/, '$1-$2') : undefined;

      if (msg.incoming && (bodyUpper.startsWith('LOGON REQUEST') || bodyUpper.startsWith('LOGON NOTIFICATION'))) {
        active.set(fromCs, { callsign: fromCs, selcal: parsedSelcal ?? active.get(fromCs)?.selcal, since: msg.created_at, lastActivityMs: msgTs, lastMessageId: msg.id });
      } else if (msg.incoming && bodyUpper.startsWith('HANDOVER INCOMING')) {
        const fltMatch = bodyUpper.match(/FLT\s+([A-Z0-9-]+)/);
        const callsign = fltMatch?.[1];
        if (callsign) {
          active.set(callsign, { callsign, selcal: parsedSelcal ?? active.get(callsign)?.selcal, since: msg.created_at, lastActivityMs: msgTs, lastMessageId: msg.id });
        }
      } else if (msg.incoming && bodyUpper.startsWith('LOGOFF NOTIFICATION')) {
        active.delete(fromCs);
      } else if (!msg.incoming && (bodyUpper.startsWith('NEXT DATA AUTHORITY') || bodyUpper.startsWith('CPDLC SERVICE TERMINATED'))) {
        if (toCs) active.delete(toCs);
        for (const key of active.keys()) {
          if (toCs.includes(key) || bodyUpper.includes(key)) {
            active.delete(key);
          }
        }
      } else if (msg.incoming && active.has(fromCs)) {
        const current = active.get(fromCs)!;
        active.set(fromCs, { ...current, selcal: parsedSelcal ?? current.selcal, lastActivityMs: msgTs, lastMessageId: msg.id });
      }
    }

    return [...active.values()].filter(ac => {
      if (now - ac.lastActivityMs > STALE_SESSION_MS) return false;
      const dismissedTs = dismissedAt[ac.callsign];
      if (dismissedTs && ac.lastActivityMs <= dismissedTs) return false;
      return true;
    });
  }, [messages, dismissedAt]);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    function keydown(event: KeyboardEvent) {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); }
      if (event.key !== 'Tab' || !panel.current) return;
      const elements = Array.from(panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href]')).filter(element => element.getClientRects().length > 0);
      const first = elements[0], last = elements[elements.length - 1];
      if (!first) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); if (previous?.isConnected) previous.focus(); };
  }, [open]);

  useEffect(() => {
    if (rightPane.current) rightPane.current.scrollTop = 0;
  }, [selectedId, selectedAircraft, editor]);

  useEffect(() => {
    if (selectedRequestAnswered && ['choice', 'clearance', 'preview', 'transfer'].includes(editor ?? '')) setEditor(null);
  }, [selectedRequestAnswered, editor]);

  function prefillEnrouteFromMessage(message: CpdlcMessage) {
    const body = upper(message.body);
    const levelMatch = body.match(/REQUEST LEVEL\s+([A-Z0-9 ]+)/);
    const directMatch = body.match(/REQUEST DIRECT TO\s+([A-Z0-9]+)/);
    const speedMatch = body.match(/REQUEST SPEED\s+([A-Z0-9.]+)/);
    const hdgMatch = body.match(/REQUEST HEADING\s+([0-9]{1,3})/);
    if (levelMatch) {
      setEnroute({ directive: 'CLEARED CLIMB TO', value: levelMatch[1].trim(), restriction: '', text: '' });
    } else if (directMatch) {
      setEnroute({ directive: 'CLEARED DIRECT TO', value: directMatch[1].trim(), restriction: '', text: '' });
    } else if (speedMatch) {
      setEnroute({ directive: 'MAINTAIN SPEED', value: speedMatch[1].trim(), restriction: '', text: '' });
    } else if (hdgMatch) {
      setEnroute({ directive: 'FLY HEADING', value: hdgMatch[1].trim(), restriction: '', text: '' });
    } else {
      setEnroute(emptyEnroute);
    }
  }

  function prefillOceanicFromMessage(message: CpdlcMessage) {
    const body = upper(message.body);
    const entryMatch = body.match(/ENTRY\s+([A-Z0-9]+)\s+AT\s+([0-9]{4})Z?/);
    const reqMatch = body.match(/REQ\s+(FL[0-9]{3})\s+MACH\s+(M0\.[0-9]{2})/);
    const routeLineMatch = body.match(/ROUTE\s+(.+)/);
    const slopMatch = body.match(/SLOP\s+([0-9]\s?NM\s?RIGHT)/);
    let route = routeLineMatch?.[1]?.trim() ?? '';
    let tmi = todayTmi();
    const tmiInline = route.match(/\bTMI\s+([0-9]{3}[A-Z]?)\b/);
    if (tmiInline) {
      tmi = tmiInline[1];
      route = route.replace(/\bTMI\s+[0-9]{3}[A-Z]?\b/, '').trim();
    }
    setOceanic({
      flight_no: upper(message.from_station).trim(),
      entry_point: entryMatch?.[1] ?? '',
      eta: entryMatch?.[2] ?? '',
      level: reqMatch?.[1] ?? '',
      mach: reqMatch?.[2] ?? '',
      track_route: route,
      tmi,
      slop: slopMatch?.[1] ?? '0 NM',
      restriction: '',
      text: '',
    });
  }

  function openMessage(message: CpdlcMessage) {
    if (draftMessageId.current !== message.id) {
      draftMessageId.current = message.id;
      setClearance(emptyClearance);
      prefillEnrouteFromMessage(message);
      prefillOceanicFromMessage(message);
      setReplyText('');
      setTransferSession('');
    }
    setSelectedAircraft(null);
    setSelectedId(message.id);
    setEditor(null);
    setActionError('');
  }

  function openAircraftPanel(callsign: string) {
    setSelectedId(null);
    setSelectedAircraft(callsign);
    const found = connectedAircraft.find(a => a.callsign === callsign);
    setSelcalInput(found?.selcal ?? '');
    setEnroute(emptyEnroute);
    setOceanic({ ...emptyOceanic, flight_no: callsign, tmi: todayTmi() });
    setHandoverSessionId('');
    setReplyText('');
    setEditor(null);
    setActionError('');
  }

  async function submit(command: CpdlcCommand, afterSuccess?: () => void) {
    setActionError('');
    let payload = command;
    if ('client_request_id' in command) {
      const content = JSON.stringify({ ...command, client_request_id: undefined });
      if (content !== requestContent.current) requestId.current = crypto.randomUUID();
      requestContent.current = content;
      payload = { ...command, client_request_id: requestId.current! };
    }
    try {
      await act(payload);
      requestId.current = null;
      requestContent.current = null;
      setEditor(null);
      setReplyText('');
      afterSuccess?.();
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'MESSAGE NOT SENT. RETRY.');
    }
  }

  async function sendSelcalSignal(callsign: string) {
    setActionError('');
    let formatted = '';
    try {
      formatted = normalizeSelcal(selcalInput);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'INVALID SELCAL CODE');
      return;
    }
    playSelcalChime(formatted);
    const lines = [
      `SELCAL ${formatted}`,
      selcalCheck ? `SELCAL CHECK ${formatted} - CONFIRM ON HF 136.750` : `CONTACT ${myStation ? stationLabel(myStation) : data?.station ?? 'IZOC'} ON VOICE 136.750`,
    ];
    await submit({
      action: 'free_text',
      to: callsign,
      text: lines.join('\n'),
      client_request_id: crypto.randomUUID(),
    });
  }

  async function acceptLogon(message: CpdlcMessage) {
    setActionError('');
    try {
      if (!message.acknowledged) {
        await act({ action: 'ack', message_id: message.id });
      } else {
        const sector = myStation ? stationLabel(myStation) : (data?.station ?? message.to_station);
        await act({
          action: 'respond',
          message_id: message.id,
          response: 'FREE_TEXT',
          text: `LOGON ACCEPTED BY ${sector}\nCURRENT DATA AUTHORITY ${sector}`,
          client_request_id: crypto.randomUUID(),
        });
      }
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'LOGON ACCEPT FAILED');
    }
  }

  async function transferWithHandover(message: CpdlcMessage) {
    setActionError('');
    const target = transferStations.find(s => s.session_id === transferSession);
    const callsign = upper(message.from_station).trim();
    try {
      if (target) {
        await act({
          action: 'free_text',
          to: stationLabel(target),
          text: `HANDOVER INCOMING\nFLT ${callsign}\nFROM ${myStation ? stationLabel(myStation) : data?.station ?? 'ATC'}`,
          client_request_id: crypto.randomUUID(),
        }).catch(() => {});
      }
      await submit({
        action: 'transfer',
        message_id: message.id,
        session_id: transferSession,
        client_request_id: requestId.current ?? crypto.randomUUID(),
      }, () => {
        setDismissedAt(prev => ({ ...prev, [callsign]: Date.now() }));
      });
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'TRANSFER FAILED');
    }
  }

  async function handoverAircraft(callsign: string) {
    setActionError('');
    const targetStation = onlineControllers.find(s => s.session_id === handoverSessionId);
    if (!targetStation) {
      setActionError('SELECT AN ONLINE CONTROLLER FIRST');
      return;
    }
    const targetLabel = stationLabel(targetStation);
    const acEntry = connectedAircraft.find(a => a.callsign === callsign);
    try {
      await act({
        action: 'free_text',
        to: callsign,
        text: `NEXT DATA AUTHORITY ${targetLabel}\nCURRENT DATA AUTHORITY ${targetLabel}`,
        client_request_id: crypto.randomUUID(),
      }).catch(() => {});

      await act({
        action: 'free_text',
        to: targetLabel,
        text: `HANDOVER INCOMING\nFLT ${callsign}\nFROM ${myStation ? stationLabel(myStation) : data?.station ?? 'ATC'}`,
        client_request_id: crypto.randomUUID(),
      }).catch(() => {});

      if (acEntry) {
        const pendingMsg = messages.find(m => m.id === acEntry.lastMessageId && ['SENT', 'STANDBY', 'TIMED_OUT'].includes(m.status));
        if (pendingMsg) {
          await act({
            action: 'transfer',
            message_id: pendingMsg.id,
            session_id: targetStation.session_id,
            client_request_id: crypto.randomUUID(),
          }).catch(() => {});
        }
      }
      setDismissedAt(prev => ({ ...prev, [callsign]: Date.now() }));
      setEditor(null);
      setSelectedAircraft(null);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : 'HANDOVER FAILED');
    }
  }

  async function terminateCpdlcForAircraft(callsign: string) {
    setActionError('');
    const freq = voiceFrequency.replace(',', '.').trim();
    if (!freq) {
      setActionError('VOICE FREQUENCY IS REQUIRED');
      return;
    }
    if (!/^[0-9]{3}\.[0-9]{2,3}$/.test(freq)) {
      setActionError('ENTER VALID VHF FREQUENCY (E.G. 122.800)');
      return;
    }
    const lines = [
      'CPDLC SERVICE TERMINATED',
      `CONTACT ${freq} BY VOICE`,
      terminateReason.trim() ? upper(terminateReason.trim()) : '',
    ].filter(Boolean);

    try {
      await act({
        action: 'free_text',
        to: callsign,
        text: lines.join('\n'),
        client_request_id: crypto.randomUUID(),
      }).catch(() => {});
    } finally {
      setDismissedAt(prev => ({ ...prev, [callsign]: Date.now() + 60_000 }));
      setEditor(null);
      setSelectedAircraft(null);
    }
  }

  function forceClearAircraft(callsign: string) {
    setDismissedAt(prev => ({ ...prev, [callsign]: Date.now() + 60_000 }));
    setEditor(null);
    setSelectedAircraft(null);
    setActionError('');
  }

  function startEditor(next: Editor, presetRecipient = '') {
    requestId.current = crypto.randomUUID(); requestContent.current = null; setActionError(''); setEditor(next);
    if (next === 'compose') {
      setRecipient(presetRecipient);
      setReplyText('');
    }
  }

  function messageCardStyle(message: CpdlcMessage) {
    const isSelected = selectedId === message.id && !selectedAircraft;
    const isUnread = message.incoming && !message.acknowledged;
    const accent =
      message.status === 'UNABLE' || message.status === 'REFUSED'
        ? 'border-l-red-500'
        : message.status === 'STANDBY'
          ? 'border-l-blue-400'
          : message.status === 'WILCO' || message.status === 'ROGER' || message.status === 'PILOT_RECEIVED'
            ? 'border-l-emerald-400'
            : isUnread
              ? 'border-l-amber-400'
              : 'border-l-slate-600';

    const bg = isSelected
      ? dark
        ? 'bg-sky-500/15 border-sky-500/50'
        : 'bg-sky-50 border-sky-400'
      : isUnread
        ? dark
          ? 'bg-amber-500/5 border-slate-800 hover:bg-slate-800/80'
          : 'bg-amber-50/70 border-amber-200 hover:bg-amber-50'
        : dark
          ? 'bg-slate-900/50 border-slate-800/80 hover:bg-slate-800/60'
          : 'bg-white border-slate-200 hover:bg-slate-50';

    return cn('w-full rounded-lg border border-l-[3px] p-2.5 text-left transition', accent, bg);
  }

  function statusBadgeTone(message: CpdlcMessage) {
    if (message.status === 'UNABLE' || message.status === 'REFUSED') return 'bg-red-500/20 text-red-300 border-red-500/40';
    if (message.status === 'STANDBY') return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
    if (message.status === 'WILCO' || message.status === 'ROGER' || message.status === 'PILOT_RECEIVED') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
    if (message.incoming && !message.acknowledged) return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    return dark ? 'bg-slate-800 text-slate-300 border-slate-700' : 'bg-slate-100 text-slate-600 border-slate-300';
  }

  const needsValue = !['UNABLE', 'STANDBY'].includes(enroute.directive);
  const aircraftHistory = selectedAircraft
    ? messages.filter(m => upper(m.from_station).trim() === selectedAircraft || upper(m.to_station).trim() === selectedAircraft).slice().sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];
  const chosenHandoverStation = onlineControllers.find(s => s.session_id === handoverSessionId);
  const selectedAircraftObj = connectedAircraft.find(a => a.callsign === selectedAircraft);
  const oceanicTargetCallsign = selected?.from_station ?? selectedAircraft ?? '';
  const hasRightContent = Boolean(editor || selectedAircraft || selected);

  const renderEnrouteForm = (onSubmitSuccess: () => void) => (
    <form className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/5 p-4" onSubmit={event => {
      event.preventDefault();
      if (needsValue && !enroute.value.trim()) {
        setActionError('ENTER THE CLEARANCE VALUE');
        return;
      }
      setActionError('');
      onSubmitSuccess();
    }}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-sky-400">ENROUTE ATC CLEARANCE</p>
      <label className="block space-y-1 text-[11px] font-semibold">DIRECTIVE / ACTION
        <select className={field} value={enroute.directive} onChange={event => setEnroute({ ...enroute, directive: event.target.value as EnrouteDirective })}>
          <option value="CLEARED CLIMB TO">CLEARED CLIMB TO</option>
          <option value="CLEARED DESCEND TO">CLEARED DESCEND TO</option>
          <option value="MAINTAIN">MAINTAIN LEVEL / ALTITUDE</option>
          <option value="CLEARED DIRECT TO">CLEARED DIRECT TO</option>
          <option value="MAINTAIN SPEED">MAINTAIN SPEED / MACH</option>
          <option value="FLY HEADING">FLY HEADING</option>
          <option value="CONTACT">CONTACT FREQUENCY</option>
          <option value="SQUAWK">SQUAWK</option>
          <option value="UNABLE">UNABLE</option>
          <option value="STANDBY">STANDBY</option>
        </select>
      </label>
      {needsValue && <label className="block space-y-1 text-[11px] font-semibold">LEVEL / WAYPOINT / SPEED / HEADING
        <input autoFocus required maxLength={30} className={field} value={enroute.value} onChange={event => setEnroute({ ...enroute, value: upper(event.target.value) })} placeholder="FL350 / MAKEL / 280 KT / 270" />
      </label>}
      <label className="block space-y-1 text-[11px] font-semibold">RESTRICTION / CONDITION (OPTIONAL)
        <input maxLength={80} className={field} value={enroute.restriction} onChange={event => setEnroute({ ...enroute, restriction: upper(event.target.value) })} placeholder="REPORT REACHING / DUE TRAFFIC" />
      </label>
      <label className="block space-y-1 text-[11px] font-semibold">ADDITIONAL FREE TEXT (OPTIONAL)
        <textarea className={field} rows={2} maxLength={400} value={enroute.text} onChange={event => setEnroute({ ...enroute, text: upper(event.target.value) })} />
      </label>
      <button type="submit" className={cn(button, 'w-full border-sky-500 bg-sky-600 text-white hover:bg-sky-500')}>REVIEW CLEARANCE <ArrowRight className="h-3.5 w-3.5" /></button>
    </form>
  );

  const dialog = open && typeof document !== 'undefined' ? createPortal(<div className="fixed inset-0 z-[120] flex justify-end">
    <button className="absolute inset-0 bg-black/45 backdrop-blur-[1px]" tabIndex={-1} aria-label="Close CPDLC panel" onClick={() => setOpen(false)} />
    <aside
      ref={panel}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="atc-cpdlc-title"
      className={cn('relative z-10 flex h-full w-[880px] max-w-[96vw] flex-col border-l shadow-2xl outline-none', shell)}
    >
      {/* En-tête console ATC */}
      <header className={cn('flex shrink-0 items-center gap-3 border-b px-4 py-3', dark ? 'border-slate-800 bg-[#0b1324]' : 'border-slate-200 bg-white')}>
        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-400">
          <MessageSquare className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="atc-cpdlc-title" className="font-mono text-sm font-black tracking-wider">CPDLC CONSOLE</h2>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {myStation ? stationLabel(myStation) : data?.station ?? 'ATC'}
            </span>
          </div>
          <p className={cn('mt-0.5 font-mono text-[11px]', muted)}>
            {connectedAircraft.length} LOGGED · {unread.length} UNREAD · {messages.length} TOTAL
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!data?.available || busy}
            onClick={() => startEditor('compose')}
            className={cn(button, 'border-sky-500/50 bg-sky-600 text-white hover:bg-sky-500')}
          >
            <Send className="h-3.5 w-3.5" /> NEW
          </button>
          <button onClick={() => void refresh()} className={button} title="Refresh messages" aria-label="Refresh messages" disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          </button>
          <button onClick={() => setOpen(false)} className={button} aria-label="Close CPDLC panel">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {(error || actionError) && (
        <p role="alert" className="shrink-0 border-b border-red-500/30 bg-red-500/10 px-4 py-2 font-mono text-xs text-red-400">
          {actionError || error}
        </p>
      )}
      {alarm.blocked && (
        <button className="mx-4 mt-2 flex shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-black" onClick={() => void alarm.enable()}>
          <Volume2 className="h-4 w-4" /> ENABLE MESSAGE SOUND
        </button>
      )}

      {/* Corps double colonne */}
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[320px_1fr]">
        {/* Colonne gauche : Vols logués + Liste des messages */}
        <div className={cn('flex min-h-0 flex-col border-r', sidebarBg, hasRightContent ? 'hidden md:flex' : 'flex')}>
          {/* Vols logués */}
          <div className={cn('shrink-0 border-b p-3', dark ? 'border-slate-800' : 'border-slate-200')}>
            <div className="mb-2 flex items-center justify-between font-mono text-[10px]">
              <span className={cn('inline-flex items-center gap-1.5 font-bold uppercase tracking-wider', muted)}>
                <Plane className="h-3 w-3 text-emerald-400" /> ACTIVE DATALINK ({connectedAircraft.length})
              </span>
            </div>
            {connectedAircraft.length === 0 ? (
              <p className={cn('font-mono text-[11px]', muted)}>Aucun vol connecté.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {connectedAircraft.map(ac => (
                  <button
                    key={ac.callsign}
                    type="button"
                    disabled={!data?.available || busy}
                    onClick={() => openAircraftPanel(ac.callsign)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition',
                      selectedAircraft === ac.callsign
                        ? 'border-emerald-400 bg-emerald-500/25 text-white ring-1 ring-emerald-400/50'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>{ac.callsign}</span>
                    {ac.selcal && <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-300">{ac.selcal}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Filtres */}
          <div className={cn('flex shrink-0 items-center gap-1.5 border-b px-3 py-2', dark ? 'border-slate-800' : 'border-slate-200')}>
            <button
              type="button"
              className={cn('flex-1 rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition', filter === 'all' ? 'bg-sky-600 text-white' : dark ? 'bg-slate-900 text-slate-400 hover:text-slate-200' : 'bg-slate-100 text-slate-600')}
              onClick={() => setFilter('all')}
            >
              ALL ({messages.length})
            </button>
            <button
              type="button"
              className={cn('flex-1 rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition', filter === 'unread' ? 'bg-amber-500 text-black' : dark ? 'bg-slate-900 text-slate-400 hover:text-slate-200' : 'bg-slate-100 text-slate-600')}
              onClick={() => setFilter('unread')}
            >
              UNREAD ({unread.length})
            </button>
          </div>

          {/* Liste des messages */}
          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
            {visibleMessages.map(message => (
              <div
                key={message.id}
                role="button"
                tabIndex={0}
                onClick={() => openMessage(message)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openMessage(message); } }}
                className={messageCardStyle(message)}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-mono text-xs font-black tracking-wide">
                      {message.incoming ? message.from_station : message.to_station}
                    </span>
                    <span className={cn('font-mono text-[10px]', muted)}>
                      {message.incoming ? 'IN' : 'OUT'}
                    </span>
                  </div>
                  <span className={cn('shrink-0 font-mono text-[10px]', muted)}>{time(message.created_at)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[10px] font-semibold text-sky-400">
                    {kindLabel(message)}
                  </span>
                  <div className="flex items-center gap-1">
                    {message.incoming && !message.acknowledged && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={event => {
                          event.stopPropagation();
                          void act({ action: 'ack', message_id: message.id }).catch(reason => setActionError(reason instanceof Error ? reason.message : 'ACK FAILED'));
                        }}
                        className="rounded border border-amber-400/60 bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-200 hover:bg-amber-500/35"
                      >
                        {isLogonMessage(message) ? 'ACCEPT' : 'ACK'}
                      </button>
                    )}
                    <span className={cn('rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold', statusBadgeTone(message))}>
                      {message.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              </div>
            ))}
            {!visibleMessages.length && (
              <p className={cn('px-3 py-10 text-center font-mono text-xs', muted)}>
                {loading ? 'LOADING MESSAGES…' : data?.available === false ? 'CPDLC UNAVAILABLE' : 'NO MESSAGES'}
              </p>
            )}
          </div>
        </div>

        {/* Colonne droite : Zone de travail (Message / Avion / Éditeur) */}
        <div ref={rightPane} className={cn('min-h-0 flex-1 overflow-y-auto p-4', !hasRightContent ? 'hidden md:flex md:items-center md:justify-center' : 'block')}>
          {editor ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <button className={button} disabled={busy} onClick={() => { setEditor(null); setActionError(''); }}>
                  <ArrowLeft className="h-3.5 w-3.5" /> BACK
                </button>
                <span className="font-mono text-xs font-bold uppercase tracking-wider text-sky-400">
                  {editor === 'compose'
                    ? `NEW MESSAGE ${recipient ? `· ${recipient}` : ''}`
                    : editor === 'transfer' || editor === 'aircraft_handover'
                      ? `HANDOVER · ${selectedAircraft || selected?.from_station || ''}`
                      : editor === 'aircraft_terminate'
                        ? `END CPDLC · ${selectedAircraft ?? ''}`
                        : editor === 'aircraft_selcal'
                          ? `SELCAL · ${selectedAircraft ?? ''}`
                          : editor === 'aircraft_clearance' || editor === 'aircraft_clearance_preview'
                            ? `ORDER · ${selectedAircraft ?? ''}`
                            : editor === 'oceanic' || editor === 'oceanic_preview'
                              ? `OCEANIC CLX · ${oceanicTargetCallsign}`
                              : `REPLY · ${selected?.from_station ?? ''}`}
                </span>
              </div>

              {editor === 'choice' && selected && (
                <div className={cn('space-y-4 rounded-xl border p-4', cardBg)}>
                  <p className={cn('text-xs', muted)}>Select the clearance decision. No additional fields are required for refusal.</p>
                  <div className="grid grid-cols-2 gap-3">
                    <button className="rounded-xl border border-emerald-500 bg-emerald-500/10 p-5 font-mono text-sm font-bold text-emerald-400 hover:bg-emerald-500/20" disabled={busy} onClick={() => setEditor('clearance')}>
                      CLEAR <ChevronRight className="ml-1 inline h-4 w-4" />
                    </button>
                    <button className="rounded-xl border border-red-500 bg-red-500/10 p-5 font-mono text-sm font-bold text-red-400 hover:bg-red-500/20" disabled={busy} onClick={() => void submit({ action: 'respond', message_id: selected.id, response: 'REFUSED', client_request_id: requestId.current ?? crypto.randomUUID() })}>
                      REFUSED
                    </button>
                  </div>
                </div>
              )}

              {editor === 'clearance' && (
                <form className={cn('space-y-3 rounded-xl border p-4', cardBg)} onSubmit={event => {
                  event.preventDefault();
                  try { clearancePreview(clearance); }
                  catch (reason) { setActionError(reason instanceof Error ? reason.message : 'CHECK THE CLEARANCE FIELDS'); return; }
                  setActionError(''); setEditor('preview');
                }}>
                  <label className="block space-y-1 text-[11px] font-semibold">CLEARED TO (AIRPORT)<input autoFocus required pattern="[A-Za-z]{4}" maxLength={4} className={field} value={clearance.destination} onChange={event => setClearance({ ...clearance, destination: upper(event.target.value) })} placeholder="IRFD" /></label>
                  <label className="block space-y-1 text-[11px] font-semibold">SID / EXPECT VECTORS / DIRECT FIX<input required maxLength={80} className={field} value={clearance.departure} onChange={event => setClearance({ ...clearance, departure: upper(event.target.value) })} placeholder="EXPECT VECTORS" /></label>
                  <label className="block space-y-1 text-[11px] font-semibold">INITIAL ALTITUDE<input required pattern="([0-9]{1,5} FT|FL[0-9]{3})" maxLength={10} className={field} value={clearance.altitude} onChange={event => setClearance({ ...clearance, altitude: upper(event.target.value) })} placeholder="5000 FT OR FL050" /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1 text-[11px] font-semibold">SQUAWK<input required inputMode="numeric" pattern="[0-7]{4}" maxLength={4} className={field} value={clearance.squawk} onChange={event => setClearance({ ...clearance, squawk: event.target.value })} placeholder="2000" /></label>
                    <label className="block space-y-1 text-[11px] font-semibold">CONTACT FREQUENCY<input required inputMode="decimal" pattern="[0-9]{3}\.[0-9]{3}" maxLength={7} className={field} value={clearance.frequency} onChange={event => setClearance({ ...clearance, frequency: event.target.value.replace(',', '.') })} placeholder="124.850" /></label>
                  </div>
                  <label className="block space-y-1 text-[11px] font-semibold">ADDITIONAL FREE TEXT (OPTIONAL)<textarea className={field} rows={2} maxLength={500} value={clearance.text} onChange={event => setClearance({ ...clearance, text: upper(event.target.value) })} /></label>
                  <button type="submit" className={cn(button, 'w-full border-sky-500 bg-sky-600 text-white hover:bg-sky-500')}>REVIEW MESSAGE <ArrowRight className="h-3.5 w-3.5" /></button>
                </form>
              )}

              {editor === 'preview' && selected && (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap break-words rounded-xl border border-cyan-900/70 bg-[#040b14] p-4 font-mono text-sm leading-relaxed text-cyan-300">{clearancePreview(clearance)}</pre>
                  <div className="flex gap-2">
                    <button className={button} disabled={busy} onClick={() => setEditor('clearance')}>EDIT</button>
                    <button className={cn(button, 'flex-1 border-sky-500 bg-sky-600 text-white hover:bg-sky-500')} disabled={busy} onClick={() => void submit({ action: 'respond', message_id: selected.id, response: 'CLEAR', clearance, client_request_id: requestId.current ?? crypto.randomUUID() })}>
                      <Send className="h-3.5 w-3.5" /> {busy ? 'SENDING…' : 'SEND CLEARANCE'}
                    </button>
                  </div>
                </div>
              )}

              {editor === 'oceanic' && (selected || selectedAircraft) && (
                <form className="space-y-3 rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-4" onSubmit={event => {
                  event.preventDefault();
                  try { oceanicClearanceText(oceanic); }
                  catch (reason) { setActionError(reason instanceof Error ? reason.message : 'CHECK OCEANIC FIELDS'); return; }
                  setActionError('');
                  setEditor('oceanic_preview');
                }}>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-400">STRUCTURED OCEANIC CLEARANCE</p>
                  <div className="grid grid-cols-3 gap-2.5">
                    <label className="col-span-2 block space-y-1 text-[11px] font-semibold">CLEARED TRACK / ROUTE
                      <input autoFocus required maxLength={120} className={field} value={oceanic.track_route} onChange={e => setOceanic({ ...oceanic, track_route: upper(e.target.value) })} placeholder="NAT TRACK A" />
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold">TMI
                      <input maxLength={4} className={field} value={oceanic.tmi ?? ''} onChange={e => setOceanic({ ...oceanic, tmi: upper(e.target.value) })} placeholder="332" />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block space-y-1 text-[11px] font-semibold">ENTRY POINT
                      <input required maxLength={12} className={field} value={oceanic.entry_point} onChange={e => setOceanic({ ...oceanic, entry_point: upper(e.target.value) })} placeholder="ENDER" />
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold">CROSSING TIME (UTC)
                      <input required pattern="[0-9]{4}" maxLength={4} className={field} value={oceanic.eta} onChange={e => setOceanic({ ...oceanic, eta: e.target.value.replace(/\D/g, '') })} placeholder="1730" />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block space-y-1 text-[11px] font-semibold">FLIGHT LEVEL
                      <input required pattern="FL[0-9]{3}" maxLength={5} className={field} value={oceanic.level} onChange={e => setOceanic({ ...oceanic, level: upper(e.target.value) })} placeholder="FL360" />
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold">MACH NUMBER
                      <input required pattern="M0\.[0-9]{2}" maxLength={5} className={field} value={oceanic.mach} onChange={e => setOceanic({ ...oceanic, mach: upper(e.target.value).replace(',', '.') })} placeholder="M0.82" />
                    </label>
                  </div>
                  <label className="block space-y-1 text-[11px] font-semibold">SLOP OFFSET
                    <select className={field} value={oceanic.slop ?? '0 NM'} onChange={e => setOceanic({ ...oceanic, slop: e.target.value })}>
                      <option value="0 NM">0 NM (CENTERLINE)</option>
                      <option value="1 NM RIGHT">1 NM RIGHT</option>
                      <option value="2 NM RIGHT">2 NM RIGHT</option>
                    </select>
                  </label>
                  <label className="block space-y-1 text-[11px] font-semibold">RESTRICTION (OPTIONAL)
                    <input maxLength={100} className={field} value={oceanic.restriction ?? ''} onChange={e => setOceanic({ ...oceanic, restriction: upper(e.target.value) })} placeholder="CROSS ENDER NOT BEFORE 1730Z" />
                  </label>
                  <label className="block space-y-1 text-[11px] font-semibold">ADDITIONAL NOTE (OPTIONAL)
                    <textarea className={field} rows={2} maxLength={400} value={oceanic.text ?? ''} onChange={e => setOceanic({ ...oceanic, text: upper(e.target.value) })} />
                  </label>
                  <button type="submit" className={cn(button, 'w-full border-cyan-500 bg-cyan-600 text-slate-950 font-bold hover:bg-cyan-500')}>REVIEW OCEANIC CLEARANCE <ArrowRight className="h-3.5 w-3.5" /></button>
                </form>
              )}

              {editor === 'oceanic_preview' && (selected || selectedAircraft) && (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap break-words rounded-xl border border-cyan-900/70 bg-[#040b14] p-4 font-mono text-sm leading-relaxed text-cyan-300">
                    {oceanicClearanceText(oceanic)}
                  </pre>
                  <div className="flex gap-2">
                    <button className={button} disabled={busy} onClick={() => setEditor('oceanic')}>EDIT</button>
                    <button className={cn(button, 'flex-1 border-cyan-500 bg-cyan-600 text-slate-950 font-bold hover:bg-cyan-500')} disabled={busy} onClick={() => {
                      const text = oceanicClearanceText(oceanic);
                      if (selected) {
                        void submit({ action: 'respond', message_id: selected.id, response: 'FREE_TEXT', text, client_request_id: requestId.current ?? crypto.randomUUID() });
                      } else if (selectedAircraft) {
                        void submit({ action: 'free_text', to: selectedAircraft, text, client_request_id: requestId.current ?? crypto.randomUUID() });
                      }
                    }}>
                      <Send className="h-3.5 w-3.5" /> {busy ? 'SENDING…' : 'SEND OCEANIC CLEARANCE'}
                    </button>
                  </div>
                </div>
              )}

              {editor === 'aircraft_selcal' && selectedAircraft && (
                <form className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4" onSubmit={event => { event.preventDefault(); void sendSelcalSignal(selectedAircraft); }}>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">HF SELECTIVE CALLING — {selectedAircraft}</p>
                  <label className="block space-y-1 text-[11px] font-semibold">SELCAL CODE (A-S, NO I/N/O)
                    <input autoFocus required maxLength={5} className={field} value={selcalInput} onChange={e => { setSelcalInput(upper(e.target.value)); setActionError(''); }} placeholder="AB-CD" />
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input type="checkbox" checked={selcalCheck} onChange={e => setSelcalCheck(e.target.checked)} />
                    <span>MANDATORY OCEANIC SELCAL CHECK</span>
                  </label>
                  <button disabled={busy || !selcalInput.trim()} className={cn(button, 'w-full border-amber-400 bg-amber-500 text-black font-bold hover:bg-amber-400')}>
                    <BellRing className="h-3.5 w-3.5" /> {busy ? 'TRANSMITTING…' : 'TRANSMIT SELCAL TONES'}
                  </button>
                </form>
              )}

              {editor === 'enroute' && selected && renderEnrouteForm(() => setEditor('enroute_preview'))}
              {editor === 'enroute_preview' && selected && (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap break-words rounded-xl border border-cyan-900/70 bg-[#040b14] p-4 font-mono text-sm leading-relaxed text-cyan-300">{enroutePreview(enroute)}</pre>
                  <div className="flex gap-2">
                    <button className={button} disabled={busy} onClick={() => setEditor('enroute')}>EDIT</button>
                    <button className={cn(button, 'flex-1 border-sky-500 bg-sky-600 text-white hover:bg-sky-500')} disabled={busy} onClick={() => void submit({ action: 'respond', message_id: selected.id, response: 'FREE_TEXT', text: enroutePreview(enroute), client_request_id: requestId.current ?? crypto.randomUUID() })}>
                      <Send className="h-3.5 w-3.5" /> {busy ? 'SENDING…' : 'SEND CLEARANCE'}
                    </button>
                  </div>
                </div>
              )}

              {editor === 'aircraft_clearance' && selectedAircraft && renderEnrouteForm(() => setEditor('aircraft_clearance_preview'))}
              {editor === 'aircraft_clearance_preview' && selectedAircraft && (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap break-words rounded-xl border border-cyan-900/70 bg-[#040b14] p-4 font-mono text-sm leading-relaxed text-cyan-300">{enroutePreview(enroute)}</pre>
                  <div className="flex gap-2">
                    <button className={button} disabled={busy} onClick={() => setEditor('aircraft_clearance')}>EDIT</button>
                    <button className={cn(button, 'flex-1 border-sky-500 bg-sky-600 text-white hover:bg-sky-500')} disabled={busy} onClick={() => void submit({ action: 'free_text', to: selectedAircraft, text: enroutePreview(enroute), client_request_id: requestId.current ?? crypto.randomUUID() })}>
                      <Send className="h-3.5 w-3.5" /> {busy ? 'SENDING…' : 'SEND ORDER'}
                    </button>
                  </div>
                </div>
              )}

              {editor === 'aircraft_handover' && selectedAircraft && (
                <form className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4" onSubmit={event => { event.preventDefault(); void handoverAircraft(selectedAircraft); }}>
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">SELECT NEXT CONTROLLER</p>
                    <span className={cn('font-mono text-[10px]', muted)}>{sortedHandoverControllers.length} ONLINE</span>
                  </div>
                  {sortedHandoverControllers.length === 0 ? (
                    <p className={cn('rounded-lg border border-slate-500/20 p-4 text-center font-mono text-xs', muted)}>NO OTHER ATC CONTROLLER ONLINE.</p>
                  ) : (
                    <div className="space-y-1.5" role="radiogroup" aria-label="Online ATC controllers">
                      {sortedHandoverControllers.map(station => {
                        const isSelected = handoverSessionId === station.session_id;
                        const isRecommended = recommendedHandoverId === station.session_id;
                        const label = stationLabel(station);
                        return (
                          <button
                            key={station.session_id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => { setHandoverSessionId(station.session_id); setActionError(''); }}
                            className={cn(
                              'flex w-full items-center justify-between rounded-lg border p-2.5 text-left transition',
                              isSelected ? 'border-amber-400 bg-amber-500/15 ring-1 ring-amber-400' : cardBg,
                            )}
                          >
                            <div className="flex items-center gap-2.5">
                              <span className={cn('h-2 w-2 rounded-full', isSelected ? 'bg-amber-400' : 'bg-emerald-400')} />
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-bold">{label}</span>
                                  {isRecommended && <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-sky-400">NEXT</span>}
                                </div>
                                <p className={cn('font-mono text-[10px]', muted)}>{upper(station.code)} · {upper(station.position)}</p>
                              </div>
                            </div>
                            {isSelected && <Check className="h-4 w-4 text-amber-400" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <button disabled={busy || !chosenHandoverStation} className={cn(button, 'w-full border-amber-500 bg-amber-600 text-white hover:bg-amber-500')}>
                    <Radio className="h-3.5 w-3.5" /> {busy ? 'TRANSFERRING…' : chosenHandoverStation ? `TRANSFER TO ${stationLabel(chosenHandoverStation)}` : 'SELECT A CONTROLLER'}
                  </button>
                </form>
              )}

              {editor === 'aircraft_terminate' && selectedAircraft && (() => {
                const cleanFreq = voiceFrequency.replace(',', '.').trim();
                const isValidFreq = /^[0-9]{3}\.[0-9]{2,3}$/.test(cleanFreq);
                return (
                  <form className="space-y-3 rounded-xl border border-red-500/30 bg-red-500/5 p-4" onSubmit={event => { event.preventDefault(); void terminateCpdlcForAircraft(selectedAircraft); }}>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-red-400">END CPDLC SERVICE — {selectedAircraft}</p>
                    <label className="block space-y-1 text-[11px] font-semibold">VOICE FREQUENCY (VHF/HF) *
                      <input autoFocus required inputMode="decimal" pattern="[0-9]{3}\.[0-9]{2,3}" maxLength={7} className={field} value={voiceFrequency} onChange={event => { setVoiceFrequency(event.target.value.replace(',', '.')); setActionError(''); }} placeholder={isIzocController ? '136.750' : '122.800'} />
                    </label>
                    <label className="block space-y-1 text-[11px] font-semibold">REASON (OPTIONAL)
                      <input maxLength={80} className={field} value={terminateReason} onChange={event => setTerminateReason(upper(event.target.value))} placeholder="END OF ATC SERVICE" />
                    </label>
                    <pre className="whitespace-pre-wrap break-words rounded-xl border border-red-900/50 bg-[#040b14] p-3 font-mono text-xs leading-relaxed text-cyan-300">
                      {`CPDLC SERVICE TERMINATED\nCONTACT ${cleanFreq || '___.___'} BY VOICE${terminateReason.trim() ? `\n${upper(terminateReason.trim())}` : ''}`}
                    </pre>
                    <button disabled={busy || !isValidFreq} className={cn(button, 'w-full border-red-500 bg-red-600 text-white hover:bg-red-500')}>
                      <PhoneOff className="h-3.5 w-3.5" /> {busy ? 'SENDING…' : 'TERMINATE CPDLC & LOGOFF'}
                    </button>
                  </form>
                );
              })()}

              {(editor === 'text' || editor === 'compose') && (
                <form className={cn('space-y-3 rounded-xl border p-4', cardBg)} onSubmit={event => {
                  event.preventDefault();
                  if (editor === 'compose') void submit({ action: 'free_text', to: upper(recipient.trim()), text: replyText, client_request_id: requestId.current ?? crypto.randomUUID() });
                  else if (selected) void submit({ action: 'respond', message_id: selected.id, response: 'FREE_TEXT', text: replyText, client_request_id: requestId.current ?? crypto.randomUUID() });
                }}>
                  {editor === 'compose' && (
                    <label className="block space-y-1 text-[11px] font-semibold">TO STATION / AIRCRAFT
                      <input required className={field} value={recipient} maxLength={16} onChange={event => setRecipient(upper(event.target.value))} placeholder="IRFD / DLH324" />
                    </label>
                  )}
                  <label className="block space-y-1 text-[11px] font-semibold">MESSAGE
                    <textarea autoFocus required className={field} rows={6} maxLength={1000} value={replyText} onChange={event => setReplyText(upper(event.target.value))} />
                  </label>
                  <button disabled={busy || !replyText.trim()} className={cn(button, 'w-full border-sky-500 bg-sky-600 text-white hover:bg-sky-500')}>
                    <Send className="h-3.5 w-3.5" /> {busy ? 'SENDING…' : 'SEND MESSAGE'}
                  </button>
                </form>
              )}

              {editor === 'transfer' && selected && (
                <form className={cn('space-y-3 rounded-xl border p-4', cardBg)} onSubmit={event => { event.preventDefault(); void transferWithHandover(selected); }}>
                  <label className="block space-y-1 text-[11px] font-semibold">ONLINE CONTROLLER
                    <select required className={field} value={transferSession} onChange={event => setTransferSession(event.target.value)}>
                      <option value="">SELECT A POSITION</option>
                      {transferStations.map(station => <option key={station.session_id} value={station.session_id}>{stationLabel(station)}</option>)}
                    </select>
                  </label>
                  <p className={cn('text-xs', muted)}>
                    {transferStations.length ? 'The pilot will be automatically switched to the receiving station.' : 'NO OTHER CONTROLLER COVERS THIS SECTOR.'}
                  </p>
                  <button disabled={busy || !transferSession} className={cn(button, 'w-full border-sky-500 bg-sky-600 text-white hover:bg-sky-500')}>TRANSFER MESSAGE</button>
                </form>
              )}
            </div>
          ) : selectedAircraft ? (
            <section className="space-y-4" aria-label="Logged aircraft actions">
              <div className="flex items-center justify-between md:hidden">
                <button className={button} onClick={() => { setSelectedAircraft(null); setActionError(''); }}>
                  <ArrowLeft className="h-3.5 w-3.5" /> INBOX
                </button>
              </div>
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plane className="h-5 w-5 text-emerald-400" />
                    <span className="font-mono text-lg font-black tracking-wide">{selectedAircraft}</span>
                    {selectedAircraftObj?.selcal && (
                      <span className="rounded border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                        SELCAL {selectedAircraftObj.selcal}
                      </span>
                    )}
                  </div>
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    LOGGED ON
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <button type="button" disabled={busy || !data?.available} className={cn(button, 'border-sky-500 bg-sky-600 text-white hover:bg-sky-500')} onClick={() => { setEnroute(emptyEnroute); startEditor('aircraft_clearance'); }}>
                    <Send className="h-3.5 w-3.5" /> ORDER
                  </button>
                  {isIzocController && (
                    <button type="button" disabled={busy || !data?.available} className={cn(button, 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25')} onClick={() => { setOceanic({ ...emptyOceanic, flight_no: selectedAircraft, tmi: todayTmi() }); startEditor('oceanic'); }}>
                      <Send className="h-3.5 w-3.5" /> OCEANIC CLX
                    </button>
                  )}
                  <button type="button" disabled={busy || !data?.available} className={cn(button, 'border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25')} onClick={() => startEditor('aircraft_selcal')}>
                    <BellRing className="h-3.5 w-3.5" /> SELCAL
                  </button>
                  <button type="button" disabled={busy || !data?.available} className={cn(button, 'border-amber-500/40 text-amber-400 hover:bg-amber-500/10')} onClick={() => { setHandoverSessionId(recommendedHandoverId); startEditor('aircraft_handover'); }}>
                    <Radio className="h-3.5 w-3.5" /> TRANSFER
                  </button>
                  <button type="button" disabled={busy || !data?.available} className={button} onClick={() => startEditor('compose', selectedAircraft)}>
                    <MessageSquare className="h-3.5 w-3.5" /> FREE TEXT
                  </button>
                  <button type="button" disabled={busy || !data?.available} className={cn(button, 'border-red-500/50 text-red-400 hover:bg-red-500/10')} onClick={() => { setVoiceFrequency(isIzocController ? '136.750' : ''); setTerminateReason('END OF ATC SERVICE'); startEditor('aircraft_terminate'); }}>
                    <PhoneOff className="h-3.5 w-3.5" /> END CPDLC
                  </button>
                </div>

                <button type="button" className={cn('mt-3 inline-flex items-center gap-1 font-mono text-[10px] hover:underline', muted)} onClick={() => forceClearAircraft(selectedAircraft)}>
                  <Trash2 className="h-3 w-3" /> REMOVE STALE FLIGHT FROM LIST
                </button>
              </div>

              <div className="space-y-2">
                <p className={cn('font-mono text-[10px] font-bold uppercase tracking-wider', muted)}>RECENT EXCHANGES ({aircraftHistory.length})</p>
                {aircraftHistory.length === 0 ? (
                  <p className={cn('font-mono text-xs', muted)}>NO MESSAGES YET.</p>
                ) : aircraftHistory.slice(0, 10).map(item => (
                  <button key={item.id} type="button" onClick={() => openMessage(item)} className={cn('block w-full rounded-lg border p-3 text-left transition hover:border-sky-500/50', cardBg)}>
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="font-bold">{item.incoming ? `${item.from_station} → ATC` : `ATC → ${item.to_station}`}</span>
                      <span className={muted}>{time(item.created_at)} · {item.status.replace('_', ' ')}</span>
                    </div>
                    <pre className="mt-1.5 whitespace-pre-wrap break-words rounded bg-[#040b14] p-2 font-mono text-xs text-cyan-300">{upper(item.body)}</pre>
                  </button>
                ))}
              </div>
            </section>
          ) : selected ? (
            <section className="space-y-4" aria-label="Selected message">
              <div className="flex items-center justify-between md:hidden">
                <button className={button} onClick={() => { setSelectedId(null); setActionError(''); }}>
                  <ArrowLeft className="h-3.5 w-3.5" /> INBOX
                </button>
              </div>

              <div className={cn('rounded-xl border p-4', cardBg)}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-base font-black tracking-wide">{selected.from_station} → {selected.to_station}</p>
                    <p className={cn('mt-0.5 font-mono text-[11px]', muted)}>
                      {time(selected.created_at)} · {kindLabel(selected)}{selected.late ? ' · LATE REPLY' : ''}
                    </p>
                  </div>
                  <span className={cn('rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold', statusBadgeTone(selected))}>
                    {selected.status.replace('_', ' ')}
                  </span>
                </div>
                <pre className="mt-3 whitespace-pre-wrap break-words rounded-lg border border-cyan-950 bg-[#040b14] p-4 font-mono text-sm leading-relaxed text-cyan-300">
                  {upper(selected.body)}
                </pre>
              </div>

              {selected.status === 'TIMED_OUT' && <p className="font-mono text-xs text-amber-400">TIMED OUT — YOU MAY STILL SEND A LATE REPLY.</p>}
              {selectedRequestAnswered && <p className={cn('font-mono text-xs', muted)}>THIS CLEARANCE REQUEST HAS ALREADY BEEN ANSWERED.</p>}

              {selected.incoming && (
                <div className="flex flex-wrap gap-2">
                  {isLogonMessage(selected) && (
                    <button disabled={busy || !data?.available} className={cn(button, 'border-emerald-500 bg-emerald-600 text-white hover:bg-emerald-500')} onClick={() => void acceptLogon(selected)}>
                      <Check className="h-3.5 w-3.5" /> ACCEPT LOGON
                    </button>
                  )}
                  {isOceanicRequest(selected) && (
                    <button disabled={busy || !data?.available} className={cn(button, 'border-cyan-500 bg-cyan-600 text-slate-950 font-bold hover:bg-cyan-500')} onClick={() => startEditor('oceanic')}>
                      <Send className="h-3.5 w-3.5" /> OCEANIC CLEARANCE
                    </button>
                  )}
                  {isEnrouteRequest(selected) && (
                    <button disabled={busy || !data?.available} className={cn(button, 'border-sky-500 bg-sky-600 text-white hover:bg-sky-500')} onClick={() => startEditor('enroute')}>
                      <Send className="h-3.5 w-3.5" /> CLEARANCE REPLY
                    </button>
                  )}
                  {!selectedRequestAnswered && !['SYSTEM', 'WX', 'ATIS'].includes(selected.kind) && (
                    <button
                      disabled={busy || !data?.available}
                      className={cn(button, !isEnrouteRequest(selected) && !isLogonMessage(selected) && !isOceanicRequest(selected) && 'border-sky-500 bg-sky-600 text-white hover:bg-sky-500')}
                      onClick={() => startEditor(selected.kind === 'CLEARANCE' ? 'choice' : 'text')}
                    >
                      <Send className="h-3.5 w-3.5" /> {(isEnrouteRequest(selected) || isOceanicRequest(selected)) ? 'FREE TEXT' : 'REPLY'}
                    </button>
                  )}
                  {selectedRequestPending && ['CLEARANCE', 'FREE_TEXT'].includes(selected.kind) && (
                    <button disabled={busy || !data?.available} className={button} onClick={() => startEditor('transfer')}>
                      <Radio className="h-3.5 w-3.5" /> TRANSFER
                    </button>
                  )}
                  {!selected.acknowledged && !isLogonMessage(selected) && (
                    <button className={button} disabled={busy} onClick={() => void act({ action: 'ack', message_id: selected.id }).catch(reason => setActionError(String(reason)))}>
                      <Check className="h-3.5 w-3.5" /> ACK
                    </button>
                  )}
                </div>
              )}
            </section>
          ) : (
            <div className="max-w-xs text-center">
              <MessageSquare className={cn('mx-auto h-10 w-10 opacity-30', muted)} />
              <p className="mt-3 font-mono text-xs font-bold uppercase tracking-wider">DATALINK READY</p>
              <p className={cn('mt-1 text-xs', muted)}>
                Sélectionnez un vol connecté ou un message dans la colonne de gauche pour répondre ou envoyer un ordre.
              </p>
            </div>
          )}
        </div>
      </div>

      <footer className={cn('shrink-0 border-t px-4 py-2 font-mono text-[10px]', dark ? 'border-slate-800 bg-[#0b1324]' : 'border-slate-200 bg-white', muted)}>
        CLICK LOGGED AIRCRAFT FOR DIRECT ORDERS, OCEANIC CLX & SELCAL · ACK DOES NOT GRANT A CLEARANCE
      </footer>
    </aside>
  </div>, document.body) : null;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => { setOpen(value => !value); void alarm.enable(); }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`CPDLC, ${unread.length} unacknowledged messages`}
        className={cn(ATC_NAV_BTN, 'relative', open ? atcNavOpen(dark) : atcNavIdle(dark))}
      >
        <MessageSquare className="h-4 w-4" />
        <span>CPDLC</span>
        {unread.length > 0 && (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-black">
            {unread.length}
          </span>
        )}
        {alarm.blocked && unread.length > 0 && (
          <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500" />
        )}
      </button>
      {dialog}
    </>
  );
}
