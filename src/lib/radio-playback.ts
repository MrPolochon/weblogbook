/** A single gain stage per receiver; HTML media volume itself cannot exceed 1. */
export class RadioPlayback {
  private context: AudioContext | null = null;
  private sinkId = '';
  private elements = new Set<HTMLAudioElement>();
  private nodes = new Map<HTMLAudioElement, { source: MediaElementAudioSourceNode; gain: GainNode }>();

  attach(element: HTMLAudioElement, volume: number, boost: boolean) {
    this.elements.add(element);

    if (boost) {
      this.context ??= new AudioContext();
      const source = this.context.createMediaElementSource(element);
      const gain = this.context.createGain();
      source.connect(gain);
      gain.connect(this.context.destination);
      this.nodes.set(element, { source, gain });
    }

    // Applique immédiatement la sortie audio mémorisée
    if (this.sinkId) {
      void this.applySinkId(element, this.sinkId);
    }

    this.setVolume(element, volume);
    return boost ? this.context! : element;
  }

  setVolume(element: HTMLAudioElement, volume: number) {
    const node = this.nodes.get(element);
    element.volume = node ? 1 : Math.min(1, volume);
    if (node) node.gain.gain.value = volume;
  }

  async resume() {
    await this.context?.resume();
  }

  private async applySinkId(element: HTMLAudioElement, id: string) {
    const media = element as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (typeof media.setSinkId === 'function') {
      await media.setSinkId(id).catch(() => {});
    }
    const context = this.context as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (context && typeof context.setSinkId === 'function') {
      await context.setSinkId(id).catch(() => {});
    }
  }

  async setSinkId(id: string) {
    this.sinkId = id;
    const context = this.context as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (context && typeof context.setSinkId === 'function') {
      await context.setSinkId(id).catch(() => {});
    }
    for (const element of this.elements) {
      const media = element as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      if (typeof media.setSinkId === 'function') {
        await media.setSinkId(id).catch(() => {});
      }
    }
  }

  detach(element: HTMLAudioElement) {
    const node = this.nodes.get(element);
    node?.source.disconnect();
    node?.gain.disconnect();
    this.nodes.delete(element);
    this.elements.delete(element);
  }

  close() {
    for (const element of Array.from(this.elements)) this.detach(element);
    void this.context?.close().catch(() => {});
    this.context = null;
  }
}
