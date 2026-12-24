/**
 * The tile pack half of `dev-library.ts` (#1466): which files a published pack
 * needs, and how a local set of packs differs from production's.
 */

export interface PackRow {
  id: string;
  pack_id: string;
  pack_version: number;
  manifest: {
    assets: Record<string, { url: string; byteSize?: number }[] | undefined>;
    motion?: Record<string, { url: string }[] | undefined>;
  };
}

/**
 * The bucket paths of every file a pack draws with, as `libraryPackObjectPath`
 * spells them. A slot with no `byteSize` was never given art and has no file.
 */
export function packFiles(pack: PackRow): string[] {
  const slots = Object.values(pack.manifest.assets).flatMap((entries) => entries ?? []);
  const overlays = Object.values(pack.manifest.motion ?? {}).flatMap((entries) => entries ?? []);
  const names = [...slots.filter((s) => s.byteSize !== undefined), ...overlays].map((s) => s.url);
  return [...new Set(names)].map((name) => `${pack.id}/v${pack.pack_version}/${name}`);
}

/** jsonb does not keep key order, so two equal manifests can serialise differently. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/** One line per pack whose published version or manifest is not production's. */
export function packVersionDiff(local: PackRow[], production: PackRow[]): string[] {
  const ids = [...new Set([...local, ...production].map((p) => p.pack_id))].sort();
  return ids.flatMap((id) => {
    const here = local.filter((p) => p.pack_id === id);
    const there = production.filter((p) => p.pack_id === id);
    const versions = (rows: PackRow[]) => rows.map((p) => `v${p.pack_version}`).sort().join(", ") || "none";
    if (versions(here) !== versions(there)) return [`${id}: local ${versions(here)}, production ${versions(there)}`];
    const manifests = (rows: PackRow[]) => canonical([...rows].sort((a, b) => a.pack_version - b.pack_version).map((p) => p.manifest));
    return manifests(here) === manifests(there) ? [] : [`${id}: ${versions(here)} on both, but the manifests differ`];
  });
}
