type SinkSelection = { setSinkId?: (id: string) => Promise<void> };
export type RadioOutputTarget = AudioContext | HTMLMediaElement | SinkSelection;

export function supportsRadioOutputSelection(): boolean {
  const hasMediaSink =
    typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as SinkSelection).setSinkId === 'function';
  const hasContextSink =
    typeof AudioContext !== 'undefined' &&
    typeof (AudioContext.prototype as SinkSelection).setSinkId === 'function';
  return hasMediaSink || hasContextSink;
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

  private async route(target: RadioOutputTarget, id: string): Promise<boolean> {
    const sink = target as SinkSelection;
    if (typeof sink.setSinkId !== 'function') return false;
    await sink.setSinkId(id);
    return true;
  }

  private async fallback() {
    this.id = '';
    await Promise.allSettled([...this.targets].map(target => this.route(target, '')));
    this.changed('', 'Sortie audio indisponible ou non autorisée. La sortie par défaut est utilisée.');
  }

  select(id: string) {
    return this.enqueue(async () => {
      this.id = id;
      if (!id) {
        await Promise.allSettled([...this.targets].map(target => this.route(target, '')));
        this.changed('', '');
        return;
      }

      let routed = 0;
      let failed = 0;
      for (const target of this.targets) {
        if (!this.targets.has(target)) continue;
        try {
          const ok = await this.route(target, id);
          if (ok) routed++;
        } catch {
          failed++;
        }
      }

      // Ne revient à la sortie par défaut que si AUCUNE cible n'a pu être routée
      if (this.targets.size > 0 && routed === 0 && failed > 0) {
        await this.fallback();
      } else {
        this.changed(id, failed > 0 ? 'Certains effets audio restent sur la sortie par défaut.' : '');
      }
    });
  }

  add(target: RadioOutputTarget) {
    this.targets.add(target);
    return this.enqueue(async () => {
      if (!this.targets.has(target) || !this.id) return;
      try {
        await this.route(target, this.id);
      } catch {
        // Ne pas écraser la sortie choisie pour toutes les autres cibles (voix)
      }
    });
  }

  remove(target: RadioOutputTarget) {
    this.targets.delete(target);
  }

  clear() {
    this.targets.clear();
  }
}
