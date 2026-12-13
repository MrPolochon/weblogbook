/** Le nom est destiné à l'affichage. Les autorisations utilisent toujours les ID Discord. */
export function slugifyChannelLabel(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/[\uD800-\uDBFF]$/, '')
    .replace(/-+$/, '');
}

export function ticketOpenerName(...candidates: (string | null | undefined)[]): string {
  return candidates.find(name => name && slugifyChannelLabel(name))?.trim() || 'Membre';
}

export function ticketChannelName(opener: string | null, shortId: string, label?: string): string {
  const name = slugifyChannelLabel(opener || '') || 'MEMBRE';
  const extra = slugifyChannelLabel(label || '');
  const prefix = extra && extra !== name ? `${name}-${extra}` : name;
  // Conserver la référence, y compris les anciens codes à quatre caractères.
  return prefix.slice(0, 99 - shortId.length).replace(/[\uD800-\uDBFF]$/, '').replace(/-+$/, '') + '-' + shortId;
}
