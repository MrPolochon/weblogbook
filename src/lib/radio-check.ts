import { LocalAudioTrack, Room, RoomEvent } from '@/lib/cloudflare/client';
import { frequencyToRoomName, RADIO_TEST_FREQUENCY } from '@/lib/vhf-frequencies';
import { requestRadioMicrophone, radioMicrophoneError } from '@/lib/radio-microphone';
import { RadioOutputRouter } from '@/lib/radio-output';
import { RadioPlayback } from '@/lib/radio-playback';

export type RadioCheckState = { phase: 'idle' | 'preparing' | 'connecting' | 'recording' | 'returning' | 'ready' | 'playing' | 'silent' | 'error'; message: string };
export const RADIO_CHECK_SECONDS = 5;

/** Records only the track pulled back from the SFU, never the local microphone. */
export function recordRadioReturn(track: MediaStreamTrack, context: AudioContext, signal: AbortSignal,
  transmit: (enabled: boolean) => void, returning: () => void): Promise<{ blob: Blob; peak: number }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    void context.resume().catch(() => {});
    const stream = new MediaStream([track]);
    // Chromium does not decode remote WebRTC audio tracks for WebAudio/MediaRecorder
    // unless the stream is attached to a (muted) HTMLAudioElement.
    let chromiumSink: HTMLAudioElement | undefined;
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      chromiumSink = document.createElement('audio');
      chromiumSink.muted = true;
      chromiumSink.autoplay = true;
      chromiumSink.setAttribute('playsinline', '');
      chromiumSink.srcObject = stream;
      void chromiumSink.play().catch(() => {});
    }
    const recorder = new MediaRecorder(stream);
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser); // No speaker connection while the microphone is open.
    const samples = new Float32Array(analyser.fftSize);
    const chunks: Blob[] = [];
    let peak = 0, finished = false, complete = false;
    let transmitTimer: ReturnType<typeof setTimeout> | undefined;
    let tailTimer: ReturnType<typeof setTimeout> | undefined;
    let stopTimer: ReturnType<typeof setTimeout> | undefined;
    const meter = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      peak = Math.max(peak, rms);
    }, 50);
    const finish = (error?: unknown) => {
      if (finished) return;
      finished = true;
      transmit(false);
      clearInterval(meter); clearTimeout(transmitTimer); clearTimeout(tailTimer); clearTimeout(stopTimer);
      signal.removeEventListener('abort', abort);
      track.removeEventListener('ended', ended);
      source.disconnect(); analyser.disconnect();
      if (chromiumSink) {
        chromiumSink.pause();
        chromiumSink.srcObject = null;
      }
      recorder.ondataavailable = null; recorder.onstop = null; recorder.onerror = null;
      if (recorder.state !== 'inactive') recorder.stop();
      if (error) reject(error);
      else resolve({ blob: new Blob(chunks, { type: recorder.mimeType }), peak });
    };
    const abort = () => finish(signal.reason || new Error('Test annulé.'));
    const ended = () => finish(new Error('Le retour audio a été interrompu. Relance le test.'));
    signal.addEventListener('abort', abort, { once: true });
    track.addEventListener('ended', ended, { once: true });
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onerror = () => finish(new Error('Impossible d’enregistrer le retour radio sur cet appareil.'));
    recorder.onstop = () => finish(complete ? undefined : new Error('Le retour audio a été interrompu.'));
    try {
      recorder.start();
      transmit(true);
      transmitTimer = setTimeout(() => {
        transmit(false);
        returning();
        // Allow the final network packets to reach the receiver after closing the mic.
        tailTimer = setTimeout(() => {
          complete = true;
          recorder.stop();
          stopTimer = setTimeout(() => finish(new Error('Le retour audio ne répond pas.')), 2000);
        }, 750);
      }, RADIO_CHECK_SECONDS * 1000);
    } catch (error) { finish(error); }
  });
}


/** One private two-client radio session, with bounded capture and no persistent recording. */
export class RadioCheck {
  private abort = new AbortController();
  private rooms: Room[] = [];
  private stream?: MediaStream;
  private context?: AudioContext;
  private gain?: GainNode;
  private localTrack?: LocalAudioTrack;
  private element?: HTMLAudioElement;
  private objectUrl?: string;
  private playback = new RadioPlayback();
  private output: RadioOutputRouter;
  private started = false;
  private disposed = false;
  private state: RadioCheckState = { phase: 'idle', message: '' };
  constructor(private changed: (state: RadioCheckState) => void,
    outputChanged: (id: string, notice: string) => void) {
    this.output = new RadioOutputRouter((id, notice) => { if (!this.disposed) outputChanged(id, notice); });
  }
  private update(phase: RadioCheckState['phase'], message: string) {
    this.state = { phase, message };
    if (!this.disposed) this.changed(this.state);
  }
  private assertActive() { if (this.abort.signal.aborted) throw this.abort.signal.reason; }
  private stopMic() {
    if (this.gain) this.gain.gain.value = 0;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = undefined;
  }
  private stopTransport() {
    this.stopMic();
    this.localTrack?.stop(); this.localTrack = undefined;
    for (const room of this.rooms) { room.removeAllListeners(); void room.disconnect().catch(() => {}); }
    this.rooms = [];
    void this.context?.close().catch(() => {}); this.context = undefined;
  }
  private fail(error: Error) {
    this.abort.abort(error);
    this.stopTransport();
  }
  async start(inputId: string, outputId: string, volume: number, boost: boolean) {
    if (this.started || this.disposed) return;
    this.started = true;
    const deadline = setTimeout(() => this.fail(new Error('Délai du test dépassé. Vérifie ta connexion et réessaie.')), 45_000);
    try {
      if (typeof MediaRecorder === 'undefined') throw new Error('Le test audio nécessite un navigateur récent.');
      this.update('preparing', 'Autorise le microphone. Il restera coupé pendant la connexion.');
      this.context = new AudioContext();
      const resumed = this.context.resume();
      void resumed.catch(() => {});
      this.element = document.createElement('audio');
      this.element.setAttribute('playsinline', '');
      this.element.muted = true;
      const sink = this.playback.attach(this.element, volume, boost);
      void this.playback.resume().catch(() => {});
      let captured;
      try { captured = await requestRadioMicrophone(inputId, () => !this.abort.signal.aborted); }
      catch (error) { throw new Error(radioMicrophoneError(error)); }
      this.stream = captured.stream;
      this.assertActive();
      this.stream.getAudioTracks().forEach(track => { track.enabled = false; });
      await resumed;
      this.assertActive();
      this.update('connecting', captured.usedDefault ? 'Micro choisi indisponible : test avec le micro par défaut. Connexion…' : 'Connexion au serveur et préparation du retour audio…');
      await this.output.select(outputId);
      await this.output.add(sink);
      this.assertActive();
      const response = await fetch('/api/realtime/join', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: this.abort.signal,
        body: JSON.stringify({ roomName: frequencyToRoomName(RADIO_TEST_FREQUENCY), radioTest: true, participantName: 'Test microphone' }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Connexion au test refusée.');
      if (!data.echoToken || !data.canPublish) throw new Error('Le test radio est indisponible sur cette version.');
      this.assertActive();
      const publisher = new Room(), receiver = new Room();
      this.rooms = [publisher, receiver];
      for (const room of this.rooms) room.on(RoomEvent.Disconnected, () => this.fail(new Error('Connexion radio interrompue pendant le test.')));
      await publisher.connect(data.url, data.token, { canPublish: true });
      this.assertActive();
      const source = this.context!.createMediaStreamSource(this.stream);
      this.gain = this.context!.createGain();
      this.gain.gain.value = 0;
      const destination = this.context!.createMediaStreamDestination();
      source.connect(this.gain).connect(destination);
      this.localTrack = new LocalAudioTrack(destination.stream.getAudioTracks()[0]);
      await publisher.localParticipant.publishTrack(this.localTrack);
      this.assertActive();
      const returnedTrack = new Promise<MediaStreamTrack>((resolve, reject) => {
        const done = (error?: unknown, track?: MediaStreamTrack) => {
          clearTimeout(timer);
          this.abort.signal.removeEventListener('abort', cancel);
          if (error) reject(error); else if (track) resolve(track);
        };
        const cancel = () => done(this.abort.signal.reason);
        const timer = setTimeout(() => done(new Error('Aucun retour du serveur radio. Relance le test.')), 15_000);
        this.abort.signal.addEventListener('abort', cancel, { once: true });
        receiver.on(RoomEvent.TrackSubscribed, track => done(undefined, track.mediaStreamTrack));
      });
      const [track] = await Promise.all([returnedTrack, receiver.connect(data.url, data.echoToken, { canPublish: false })]);
      this.assertActive();
      this.update('recording', `Parle maintenant pendant ${RADIO_CHECK_SECONDS} secondes…`);
      const result = await recordRadioReturn(track, this.context!, this.abort.signal, enabled => {
        if (enabled) {
          this.stream?.getAudioTracks().forEach(t => { t.enabled = true; });
          if (this.gain) this.gain.gain.value = 1;
        } else this.stopMic();
      }, () => this.update('returning', 'Micro coupé. Récupération du retour du serveur…'));
      this.assertActive();
      this.stopTransport(); // Never play a returned recording while a microphone can transmit.
      clearTimeout(deadline);
      if (result.peak < 0.003 || !result.blob.size) {
        this.update('silent', 'Aucun signal audio détecté dans le retour du serveur. Vérifie le micro choisi, son bouton muet et son niveau, puis réessaie.');
        return;
      }
      this.objectUrl = URL.createObjectURL(result.blob);
      this.element.src = this.objectUrl;
      this.element.muted = false;
      this.element.onended = () => this.update('ready', 'Signal audio transmis et reçu. Si ta voix est claire, le test est réussi.');
      this.element.onerror = () => this.update('error', 'Signal reçu, mais lecture impossible. Vérifie la sortie audio ou essaie un autre navigateur.');
      this.update('ready', 'Signal audio transmis et reçu. Écoute le retour pour vérifier ta voix.');
      await this.replay();
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error('Test radio impossible.'));
      if (!this.disposed) this.update('error', error instanceof Error ? error.message : 'Test radio impossible.');
    } finally { clearTimeout(deadline); this.stopTransport(); }
  }
  async replay() {
    if (!this.objectUrl || !this.element || this.disposed) return;
    try {
      this.element.currentTime = 0;
      await this.playback.resume();
      if (this.disposed) return;
      await this.element.play();
      this.update('playing', 'Écoute ta voix renvoyée par le serveur. Le microphone est coupé.');
    } catch { this.update('ready', 'Signal reçu. Clique sur Écouter le retour pour autoriser la lecture.'); }
  }
  setVolume(volume: number) { if (this.element) this.playback.setVolume(this.element, volume); }
  selectOutput(id: string) { return this.output.select(id); }
  close() {
    this.disposed = true;
    this.fail(new Error('Test annulé.'));
    this.element?.pause();
    if (this.element) { this.element.onended = null; this.element.onerror = null; this.element.removeAttribute('src'); this.element.load(); }
    this.output.clear(); this.playback.close();
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = undefined;
  }
}
