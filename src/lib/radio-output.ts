type SinkSelection = { setSinkId?: (id: string) => Promise<void> };
export type RadioOutputTarget = AudioContext | HTMLMediaElement | SinkSelection;

export function supportsRadioOutputSelection(): boolean {
  return typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.setSinkId === 'function'
    && typeof AudioContext !== 'undefined'
    && typeof (AudioContext.prototype as SinkSelection).setSinkId === 'function';
}

/** Serializes output changes for voices, boosted playback and radio effects. */
export class RadioOutputRouter {
  private targets = new Set<RadioOutputTarget>();
  private queue = Promise.resolve();
  private id = '';
  constructor(private changed: (id: string, notice: string) => void) {}

  private enqueue(task: () => Promise<void>) {
    const pending = this.queue.then(task);
    this.queue = pending.catch(() => {});
    return pending;
  }
  private async route(target: RadioOutputTarget, id: string) {
    const sink = target as SinkSelection;
    if (sink.setSinkId) await sink.setSinkId(id);
    else if (id) throw new Error('Output selection unavailable');
  }
  private async fallback() {
    this.id = '';
    await Promise.allSettled([...this.targets].map(target => this.route(target, '')));
    this.changed('', 'Sortie audio indisponible ou non autorisée. La sortie par défaut est utilisée.');
  }
  select(id: string) {
    return this.enqueue(async () => {
      this.id = id;
      try {
        for (const target of this.targets) {
          try { await this.route(target, id); }
          catch (error) { if (this.targets.has(target)) throw error; }
        }
        this.changed(id, '');
      } catch { await this.fallback(); }
    });
  }
  add(target: RadioOutputTarget) {
    this.targets.add(target);
    return this.enqueue(async () => {
      if (!this.targets.has(target)) return;
      try { await this.route(target, this.id); }
      catch { if (this.targets.has(target)) await this.fallback(); }
    });
  }
  remove(target: RadioOutputTarget) { this.targets.delete(target); }
  clear() { this.targets.clear(); }
}
