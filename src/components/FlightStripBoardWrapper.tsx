'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import FlightStripBoard from './FlightStripBoard';
import NatTracksBoard from './cpdlc/NatTracksBoard';
import type { StripData } from './FlightStrip';

export interface OnlineSession { aeroport: string; position: string; user_id: string }

interface FlightStripBoardWrapperProps {
  allStrips: StripData[];
  plansATraiter: string[];
  atcPosition?: string;
  atcAeroport?: string;
  onlineSessions?: OnlineSession[];
}

export default function FlightStripBoardWrapper({ allStrips, atcPosition, atcAeroport, onlineSessions }: FlightStripBoardWrapperProps) {
  const [strips, setStrips] = useState<StripData[]>(allStrips);
  const [activatedPlanIds, setActivatedPlanIds] = useState<Set<string>>(new Set());
  const refreshingRef = useRef(false);

  useEffect(() => {
    setStrips(allStrips);
  }, [allStrips]);

  const refreshStrips = useCallback(async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    try {
      const res = await fetch('/api/atc/strips', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.strips)) {
        setStrips(data.strips);
      }
    } catch {
      // Silencieux : le prochain refresh ou le SSR resyncera
    } finally {
      refreshingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const handler = () => refreshStrips();
    window.addEventListener('atc-strips-refresh', handler);
    return () => window.removeEventListener('atc-strips-refresh', handler);
  }, [refreshStrips]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') refreshStrips();
    }, 20_000);
    return () => clearInterval(interval);
  }, [refreshStrips]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshStrips();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refreshStrips]);

  useEffect(() => {
    const handleActivation = (event: CustomEvent<{ planId: string }>) => {
      setActivatedPlanIds((prev) => {
        const next = new Set(prev);
        next.add(event.detail.planId);
        return next;
      });
    };
    window.addEventListener('activateStrip' as never, handleActivation as never);
    return () => window.removeEventListener('activateStrip' as never, handleActivation as never);
  }, []);

  const visibleStrips = strips.filter((strip) => {
    const isATraiter = ['depose', 'en_attente'].includes(strip.statut);
    const isActivated = activatedPlanIds.has(strip.id);
    if (isATraiter && !isActivated) return false;
    return true;
  });

  if (atcAeroport?.toUpperCase().startsWith('IZOC')) {
    return (
      <NatTracksBoard
        strips={visibleStrips}
        atcPosition={atcPosition}
        onlineSessions={onlineSessions}
        onRefresh={refreshStrips}
      />
    );
  }

  // Détection DUPE squawk Mode C
  const squawkModeCCounts = new Map<string, string[]>();
  for (const s of visibleStrips) {
    const code = s.code_transpondeur?.trim();
    const mode = (s.mode_transpondeur || 'C').toUpperCase();
    if (!code || code.length !== 4 || mode === 'S') continue;
    if (code === '7500' || code === '7600' || code === '7700') continue;
    const existing = squawkModeCCounts.get(code) ?? [];
    existing.push(s.id);
    squawkModeCCounts.set(code, existing);
  }
  const dupeIds = new Set<string>();
  squawkModeCCounts.forEach((ids) => {
    if (ids.length >= 2) ids.forEach((id) => dupeIds.add(id));
  });

  const stripsWithDupe = visibleStrips.map((s) => ({
    ...s,
    isDupe: dupeIds.has(s.id),
  }));

  return (
    <FlightStripBoard
      strips={stripsWithDupe}
      atcPosition={atcPosition}
      atcAeroport={atcAeroport}
      onlineSessions={onlineSessions}
      onRefresh={refreshStrips}
    />
  );
}
