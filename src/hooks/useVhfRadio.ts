'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioPresets, ConnectionState, LocalAudioTrack, Room, RoomEvent, Track } from '@/lib/cloudflare/client';
import { frequencyToRoomName, isValidVhfFrequency } from '@/lib/vhf-frequencies';
import { RadioPlayback } from '@/lib/radio-playback';
import { RadioOutputRouter } from '@/lib/radio-output';
import { radioDesktop } from '@/lib/radio-desktop';
import { RadioSquelch } from '@/lib/radio-squelch';
import { RadioMicMode, RadioTransmission } from '@/lib/radio-transmission';
import { requestRadioMicrophone, radioMicrophoneError } from '@/lib/radio-microphone';

const OCEANIC_HF_FREQUENCY = '136.750';

type HfStaticBed = {
  context: AudioContext;
  gain: GainNode;
  source: AudioBufferSourceNode;
};

function createHfStaticBed(volume: number): HfStaticBed | null {
  try {
    const context = new AudioContext();
    const durationSec = 4;
    const sampleRate = context.sampleRate;
    const frameCount = sampleRate * durationSec;
    const buffer = context.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < frameCount; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.08 * white) / 1.08;
      const crackle = Math.random() < 0.004 ? (Math.random() * 2 - 1) * 0.95 : 0;
      data[i] = Math.max(-1, Math.min(1, lastOut * 2.8 + white * 0.45 + crackle));
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const bandpass = context.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.value = 1350;
    bandpass.Q.value = 0.7;

    const gain = context.createGain();
    gain.gain.value = volume <= 0 ? 0 : Math.min(0.14, volume * 0.14);

    source.connect(bandpass).connect(gain).connect(context.destination);
    source.start();
    void context.resume().catch(() => {});

    return { context, gain, source };
  } catch {
    return null;
  }
}

function stopHfStaticBed(bed: HfStaticBed | null) {
  if (!bed) return;
  try {
    bed.gain.gain.value = 0;
    bed.source.stop();
    bed.source.disconnect();
    bed.gain.disconnect();
    void bed.context.close().catch(() => {});
  } catch { /* ignore */ }
}

type Microphone = {
  stream: MediaStream;
  context: AudioContext;
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  track: LocalAudioTrack;
};

function stopMicrophone(mic: Microphone) {
  mic.gain.gain.value = 0;
  mic.stream.getTracks().forEach(track => track.stop());
  mic.track.stop();
  mic.source.disconnect();
  mic.gain.disconnect();
  void mic.context.close().catch(() => {});
}

export function useVhfRadio(participantName: string, observer = false) {
  const poweredRef = useRef(false);
  const targetRef = useRef('');
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retries = useRef(0);
  const connectRef = useRef<(target: string, retry?: boolean) => Promise<void>>(async () => {});
  const soundRef = useRef<RadioSquelch | null>(null);
  const hfStaticRef = useRef<HfStaticBed | null>(null);
  const effectsRef = useRef(true);
  const [effects, setEffectsState] = useState(true);
  const [powered, setPowered] = useState(false);
  const roomRef = useRef<Room | null>(null);
  const micRef = useRef<Microphone | null>(null);
  const pendingCaptureRef = useRef<{ context: AudioContext; stream: MediaStream | null } | null>(null);
  const generation = useRef(0);
  const micRequest = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const audio = useRef(new Map<string, HTMLAudioElement>());
  const playback = useRef(new RadioPlayback());
  const volumeRef = useRef(0.8);
  const [connection, setConnection] = useState<ConnectionState>(ConnectionState.Disconnected);
  const [frequency, setFrequency] = useState('');
  const [receiveOnly, setReceiveOnly] = useState(observer);
  const observerRef = useRef(observer);
  observerRef.current = observer;
  const [mode, setMode] = useState<RadioMicMode>('muted');
  const desiredModeRef = useRef<RadioMicMode>('muted');
  const micDeviceIdRef = useRef<string>('');
  const [transmitting, setTransmitting] = useState(false);
  const [preparingMic, setPreparingMic] = useState(false);
  const [micReady, setMicReady] = useState(false);
  const [error, setError] = useState('');
  const [micNotice, setMicNotice] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [outputDeviceId, setOutputDeviceId] = useState('');
  const [outputNotice, setOutputNotice] = useState('');
  const output = useRef<RadioOutputRouter | null>(null);
  if (!output.current) output.current = new RadioOutputRouter((id, notice) => {
    setOutputDeviceId(id);
    setOutputNotice(notice);
    try { localStorage.setItem('combox-output-device', id); } catch { /* Optional storage. */ }
  });
  const selectOutputDevice = useCallback((id: string) => output.current!.select(id), []);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('combox-output-device');
      if (saved) void selectOutputDevice(saved);
    } catch { /* Optional storage. */ }
  }, [selectOutputDevice]);
  const [participants, setParticipants] = useState<{ id: string; name: string; speaking: boolean }[]>([]);
  const [volume, setVolumeState] = useState(0.8);
  const [selcalAlert, setSelcalAlert] = useState<string | null>(null);
  const gate = useRef<RadioTransmission | null>(null);
  if (!gate.current) gate.current = new RadioTransmission(enabled => {
    const mic = micRef.current;
    if (mic) mic.gain.gain.setValueAtTime(enabled ? 1 : 0, mic.context.currentTime);
    soundRef.current?.setTransmit(enabled);
    setTransmitting(enabled);
  });

  useEffect(() => {
    const onSelcal = (event: Event) => {
      const code = (event as CustomEvent<{ code?: string }>).detail?.code;
      if (code) setSelcalAlert(code);
    };
    window.addEventListener('cpdlc:selcal', onSelcal);
    return () => window.removeEventListener('cpdlc:selcal', onSelcal);
  }, []);

  const dismissSelcal = useCallback(() => setSelcalAlert(null), []);

  const cancelPendingCapture = useCallback(() => {
    const capture = pendingCaptureRef.current;
    pendingCaptureRef.current = null;
    capture?.stream?.getTracks().forEach(track => track.stop());
    if (capture) void capture.context.close().catch(() => {});
  }, []);

  const cleanup = useCallback(() => {
    generation.current++;
    micRequest.current++;
    cancelPendingCapture();
    abortRef.current?.abort();
    abortRef.current = null;
    output.current!.clear();
    soundRef.current?.close();
    soundRef.current = null;
    stopHfStaticBed(hfStaticRef.current);
    hfStaticRef.current = null;
    gate.current!.reset();
    setMode('muted');
    setPreparingMic(false);
    setMicReady(false);
    setMicNotice('');
    if (micRef.current) stopMicrophone(micRef.current);
    micRef.current = null;
    const room = roomRef.current;
    roomRef.current = null;
    room?.removeAllListeners();
    if (room) void room.disconnect(true).catch(() => {});
    audio.current.forEach(el => { el.pause(); el.srcObject = null; el.remove(); });
    audio.current.clear();
    playback.current.close();
    setConnection(ConnectionState.Disconnected);
    setParticipants([]);
    setAudioBlocked(false);
  }, [cancelPendingCapture]);

  const disconnect = useCallback(() => {
    poweredRef.current = false;
    desiredModeRef.current = 'muted';
    setPowered(false);
    setSelcalAlert(null);
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    cleanup();
    setError('');
  }, [cleanup]);

  const scheduleRetry = useCallback((target: string, message: string) => {
    if (!poweredRef.current || targetRef.current !== target) return;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    const delay = Math.min(30, 5 * 2 ** Math.min(retries.current++, 3));
    setConnection(ConnectionState.Reconnecting);
    setError(message + ' Nouvelle tentative dans ' + delay + ' s.');
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      if (poweredRef.current && targetRef.current === target) void connectRef.current(target, true);
    }, delay * 1000);
  }, []);

  const setMicMode = useCallback(async (next: RadioMicMode, deviceId = '', preserveDesired = false) => {
    if (!preserveDesired) {
      desiredModeRef.current = next;
      if (deviceId) micDeviceIdRef.current = deviceId;
    }
    const room = roomRef.current;
    const requestId = ++micRequest.current;
    cancelPendingCapture();
    gate.current!.setMode('muted');
    setMode('muted');
    setPreparingMic(false);
    setMicNotice('');
    if (next === 'muted') {
      gate.current!.setReady(false);
      setMicReady(false);
      const previous = micRef.current;
      micRef.current = null;
      if (previous) {
        stopMicrophone(previous);
        if (room) void room.localParticipant.unpublishTrack(previous.track).catch(() => {});
      }
      return;
    }
    if (observerRef.current || room?.canPublish === false) return;
    if (!room || room.state !== ConnectionState.Connected) return;
    setError('');
    setPreparingMic(true);
    let pending: Microphone | null = null;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    const current = () => requestId === micRequest.current && roomRef.current === room && room.state === ConnectionState.Connected;
    try {
      if (!micRef.current) {
        context = new AudioContext();
        const capture = { context, stream: null as MediaStream | null };
        pendingCaptureRef.current = capture;
        void context.resume().catch(() => {});
        const captured = await requestRadioMicrophone(deviceId, current);
        stream = captured.stream;
        if (!current()) { stream.getTracks().forEach(t => t.stop()); await context.close(); return; }
        capture.stream = stream;
        await context.resume();
        if (!current()) { stream.getTracks().forEach(t => t.stop()); await context.close(); return; }
        if (captured.usedDefault) setMicNotice('Le microphone sélectionné est indisponible. Le microphone par défaut est utilisé.');
        const source = context.createMediaStreamSource(stream);
        const gain = context.createGain();
        gain.gain.value = 0;
        const destination = context.createMediaStreamDestination();
        source.connect(gain).connect(destination);
        const track = new LocalAudioTrack(destination.stream.getAudioTracks()[0]);
        pending = { stream, context, source, gain, track };
        await room.localParticipant.publishTrack(track, {
          source: Track.Source.Microphone, audioPreset: AudioPresets.speech, dtx: true, red: true,
        });
        if (!current()) {
          stopMicrophone(pending);
          void room.localParticipant.unpublishTrack(track).catch(() => {});
          return;
        }
        micRef.current = pending;
        pending = null;
        stream.getAudioTracks()[0].onended = () => {
          if (micRef.current?.track !== track) return;
          gate.current!.reset();
          setMode('muted');
          setMicReady(false);
          stopMicrophone(micRef.current);
          micRef.current = null;
          void room.localParticipant.unpublishTrack(track).catch(() => {});
          setError('Microphone déconnecté. Choisis de nouveau un mode pour le réactiver.');
        };
        context.onstatechange = () => {
          if (micRef.current?.track !== track || context?.state === 'running') return;
          gate.current!.reset();
          setMode('muted');
          setMicReady(false);
          setError('Audio suspendu par le navigateur. Réactive le microphone.');
        };
      } else {
        await micRef.current.context.resume();
      }
      if (!current()) return;
      gate.current!.setReady(true);
      gate.current!.setMode(next);
      setMode(next);
      setMicReady(true);
    } catch (cause) {
      if (pending) stopMicrophone(pending);
      else if (!micRef.current) {
        stream?.getTracks().forEach(t => t.stop());
        if (context) void context.close().catch(() => {});
      }
      if (current()) {
        gate.current!.reset();
        setMicReady(false);
        setMicNotice('');
        setError(radioMicrophoneError(cause));
      }
    } finally {
      if (pendingCaptureRef.current?.context === context) pendingCaptureRef.current = null;
      if (requestId === micRequest.current) setPreparingMic(false);
    }
  }, [cancelPendingCapture]);

  const connect = useCallback(async (target: string, retry = false) => {
    if (!isValidVhfFrequency(target)) { setError('Fréquence VHF invalide.'); return; }
    if (retry && (!poweredRef.current || targetRef.current !== target)) return;
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
    poweredRef.current = true;
    targetRef.current = target;
    setPowered(true);
    if (!retry) retries.current = 0;
    cleanup();
    try {
      const sound = new RadioSquelch(0);
      soundRef.current = sound;
      sound.setEnabled(effectsRef.current);
      void output.current!.add(sound.getOutput()).then(() => {
        if (soundRef.current === sound) sound.setVolume(volumeRef.current);
      });
    } catch { /* Sound effects are optional. */ }
    if (target.trim() === OCEANIC_HF_FREQUENCY) {
      const bed = createHfStaticBed(0);
      hfStaticRef.current = bed;
      if (bed) void output.current!.add(bed.context).then(() => {
        if (hfStaticRef.current === bed) bed.gain.gain.value = Math.min(0.14, volumeRef.current * 0.14);
      });
    }
    const attempt = generation.current;
    setError('');
    setFrequency(target);
    setConnection(ConnectionState.Connecting);
    const abort = new AbortController();
    abortRef.current = abort;
    const timer = setTimeout(() => abort.abort(), 15_000);
    let room: Room | null = null;
    try {
      const response = await fetch('/api/realtime/join', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomName: frequencyToRoomName(target), participantName, observer }), signal: abort.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Connexion radio refusée.');
      if (attempt !== generation.current) return;
      room = new Room();
      roomRef.current = room;
      const activeRoom = room;
      let joined = false;
      const updateParticipants = () => {
        const peers = Array.from(activeRoom.remoteParticipants.values());
        setParticipants(peers.map(p => ({ id: p.identity, name: p.name || p.identity, speaking: p.isSpeaking })));
        const speakers = peers.filter(p => p.isSpeaking).length;
        soundRef.current?.setReceive(speakers > 0, speakers);
      };
      room.on(RoomEvent.ParticipantConnected, updateParticipants);
      room.on(RoomEvent.ParticipantDisconnected, updateParticipants);
      room.on(RoomEvent.ActiveSpeakersChanged, updateParticipants);
      room.on(RoomEvent.ConnectionStateChanged, state => {
        setConnection(state);
        if (state !== ConnectionState.Connected) {
          soundRef.current?.setReceive(false, 0);
          void setMicMode('muted', '', true);
        }
      });
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current !== activeRoom) return;
        if (!joined) return;
        cleanup();
        scheduleRetry(target, activeRoom.connectionError || 'Radio déconnectée.');
      });
      room.on(RoomEvent.TrackSubscribed, track => {
        if (track.kind !== Track.Kind.Audio) return;
        const el = track.attach() as HTMLAudioElement;
        el.autoplay = false;
        el.muted = true;
        const sink = playback.current.attach(el, volumeRef.current, Boolean(radioDesktop()));
        void playback.current.resume().catch(() => setAudioBlocked(true));
        el.setAttribute('playsinline', '');
        el.style.display = 'none';
        document.body.appendChild(el);
        audio.current.set(track.sid!, el);
        void output.current!.add(sink).then(() => {
          if (audio.current.get(track.sid!) === el) { el.muted = false; return el.play(); }
        }).catch(() => setAudioBlocked(true));
      });
      room.on(RoomEvent.TrackUnsubscribed, track => {
        track.detach().forEach(el => { output.current!.remove(el as HTMLAudioElement); playback.current.detach(el as HTMLAudioElement); el.remove(); });
        audio.current.delete(track.sid!);
      });
      room.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!activeRoom.canPlaybackAudio));
      await room.connect(data.url, data.token, { autoSubscribe: true, canPublish: data.canPublish === true && !observer });
      if (attempt !== generation.current) { await room.disconnect(); return; }
      joined = true;
      retries.current = 0;
      setReceiveOnly(observer || !activeRoom.canPublish);
      setConnection(room.state);
      updateParticipants();
      void room.startAudio().catch(() => setAudioBlocked(true));
      if (!observer && activeRoom.canPublish && desiredModeRef.current !== 'muted') {
        void setMicMode(desiredModeRef.current, micDeviceIdRef.current, true);
      }
    } catch (cause) {
      if (attempt !== generation.current) { if (room) void room.disconnect(); return; }
      cleanup();
      scheduleRetry(target, cause instanceof Error ? cause.message : 'Impossible de rejoindre la fréquence.');
    } finally { clearTimeout(timer); }
  }, [cleanup, scheduleRetry, participantName, observer, setMicMode]);

  connectRef.current = connect;

  const resumeAudio = useCallback(async () => {
    try {
      await soundRef.current?.resume();
      await hfStaticRef.current?.context.resume();
      await playback.current.resume();
      await roomRef.current?.startAudio();
      await Promise.all(Array.from(audio.current.values(), el => el.play()));
      setAudioBlocked(false);
    } catch { setAudioBlocked(true); }
  }, []);

  const setVolume = useCallback((value: number) => {
    value = Number.isFinite(value) ? Math.max(0, Math.min(radioDesktop() ? 2 : 1, value)) : 0;
    soundRef.current?.setVolume(value);
    if (hfStaticRef.current) {
      hfStaticRef.current.gain.gain.value = value <= 0 ? 0 : Math.min(0.14, value * 0.14);
    }
    volumeRef.current = value;
    setVolumeState(value);
    audio.current.forEach(el => playback.current.setVolume(el, value));
  }, []);

  useEffect(() => {
    const release = () => gate.current!.releaseLocal();
    const visibility = () => { if (document.hidden) release(); };
    window.addEventListener('blur', release);
    window.addEventListener('pagehide', disconnect);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', release);
      window.removeEventListener('pagehide', disconnect);
      document.removeEventListener('visibilitychange', visibility);
      disconnect();
    };
  }, [disconnect]);

  useEffect(() => { disconnect(); setReceiveOnly(observer); }, [observer, disconnect]);

  const press = useCallback((source: string) => gate.current!.press(source), []);
  const release = useCallback((source: string) => gate.current!.release(source), []);
  const releaseAll = useCallback(() => gate.current!.releaseAll(), []);

  const setEffects = useCallback((enabled: boolean) => {
    effectsRef.current = enabled; setEffectsState(enabled); soundRef.current?.setEnabled(enabled);
  }, []);

  return { powered, effects, setEffects, receiveOnly, connection, frequency, mode, transmitting, preparingMic, micReady, micNotice, error, audioBlocked,
    participants, volume, setVolume, connect, disconnect, setMicMode, resumeAudio,
    outputDeviceId, outputNotice, selectOutputDevice,
    press, release, releaseAll, selcalAlert, dismissSelcal,
  };
}
