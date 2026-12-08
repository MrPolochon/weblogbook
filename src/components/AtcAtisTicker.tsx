'use client';

import { getSharedAtisOverview, subscribeAtisPolling } from '@/lib/atis-overview-client';

import { useState, useEffect } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAtcTheme } from '@/contexts/AtcThemeContext';
import CopyAtisButton from '@/components/CopyAtisButton';

const TICKER_INTERVAL_MS = 30000;

interface OverviewLite {
  any_broadcasting?: boolean;
  broadcasting?: boolean;
  atis_text?: string | null;
  atis_ticker_visible?: boolean;
}

export default function AtcAtisTicker() {
  const { theme } = useAtcTheme();
  const isDark = theme === 'dark';
  const [broadcasting, setBroadcasting] = useState(false);
  const [atisText, setAtisText] = useState<string | null>(null);
  const [tickerVisible, setTickerVisible] = useState(true);
  const [loading, setLoading] = useState(false);

  const fetchStatus = async () => {
    try {
      const data = await getSharedAtisOverview<OverviewLite>();
      setBroadcasting(Boolean(data.any_broadcasting ?? data.broadcasting));
      setAtisText(data.atis_text ?? null);
      setTickerVisible(data.atis_ticker_visible ?? true);
    } catch (e) {
      console.error('ATIS ticker overview:', e);
    }
  };

  useEffect(() => {
    return subscribeAtisPolling(() => { void fetchStatus(); });
  }, []);

  const toggleTicker = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/atc/atis/ticker', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visible: !tickerVisible }),
      });
      const data = await res.json();
      if (res.ok) setTickerVisible(data.atis_ticker_visible);
    } catch (e) {
      console.error('ATIS ticker toggle:', e);
    } finally {
      setLoading(false);
    }
  };

  const showScrollingText = broadcasting && atisText && tickerVisible;

  if (!showScrollingText) {
    return (
      <div
        className={`flex items-center justify-between gap-2 border-b px-4 py-2 ${
          isDark
            ? 'border-slate-800 bg-slate-950/50 backdrop-blur-md'
            : 'border-slate-200 bg-slate-50'
        }`}
      >
        <span className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          {broadcasting ? (tickerVisible ? 'Chargement ATIS...' : 'Ticker ATIS masqué') : 'ATIS inactif'}
        </span>
        <CopyAtisButton text={atisText} />
        <button
          onClick={toggleTicker}
          disabled={loading || !broadcasting}
          className={`rounded-lg p-1.5 transition-colors ${
            isDark
              ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
              : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
          } disabled:cursor-not-allowed disabled:opacity-40`}
          title={
            broadcasting
              ? tickerVisible
                ? 'Masquer le ticker'
                : 'Afficher le ticker ATIS'
              : 'Aucun broadcast en cours'
          }
        >
          {tickerVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-2 overflow-hidden border-b px-2 ${
        isDark
          ? 'border-slate-800 bg-slate-950/55 backdrop-blur-md'
          : 'border-slate-200 bg-sky-50/70'
      }`}
    >
      <div className="flex-1 min-w-0 py-2 overflow-hidden">
        <div
          className="whitespace-nowrap inline-block"
          style={{ animation: `scroll-left ${TICKER_INTERVAL_MS / 1000}s linear infinite` }}
        >
          <span className={`text-sm font-mono font-medium ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
            {atisText}
          </span>
          <span className={`mx-8 ${isDark ? 'text-sky-500/70' : 'text-sky-600'}`}> • </span>
          <span className={`text-sm font-mono font-medium ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
            {atisText}
          </span>
        </div>
      </div>
      <CopyAtisButton text={atisText} />
      <button
        onClick={toggleTicker}
        disabled={loading}
        className={`flex-shrink-0 rounded-lg p-2 transition-colors ${
          isDark
            ? 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
            : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
        } disabled:opacity-40`}
        title="Masquer le ticker ATIS"
      >
        <EyeOff className="h-4 w-4" />
      </button>
    </div>
  );
}
