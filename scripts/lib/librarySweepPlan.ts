/**
 * The pure half of `scripts/storage-sweep-library.ts` (#1422): from what R2 lists under a bucket's `srd/` prefix,
 * work out which stored files nothing uses. No I/O here; the script supplies the listing, the database's in-use
 * answer, the repo text and the clock.
 *
 * "A file" is a stem (`imageProvenanceStem`): the original and its `_wNNN.webp` variants are one unit, kept or
 * deleted together.
 */
import { imageProvenanceStem } from "../../supabase/functions/_shared/provenance/key.ts";

/** An object as listed: the path is relative to the bucket. */
export interface SweepObject {
  readonly path: string;
  readonly size: number;
  /** ISO timestamp of the last write. */
  readonly lastModified: string;
}

export interface StemGroup {
  readonly stem: string;
  readonly files: number;
  /** Every object of the stem, variants included. */
  readonly bytes: number;
}

export interface SweepCandidates {
  readonly groups: StemGroup[];
  /** Stems left out because something under them was written inside the grace window. */
  readonly recent: number;
  /** Objects outside `srd/`, ignored. Counted so a listing that strays is visible. */
  readonly foreign: number;
}

/** Shared canonical art only. A user folder is never swept by script (maintainer decision), nor are `library/`, `bases/`. */
export const SWEEP_PREFIX = "srd/";

export const DEFAULT_GRACE_HOURS = 24;

export function groupSrdStems(objects: readonly SweepObject[], now: Date, graceHours: number): SweepCandidates {
  const cutoff = now.getTime() - graceHours * 3_600_000;
  const byStem = new Map<string, { files: number; bytes: number; newest: number }>();
  let foreign = 0;
  for (const object of objects) {
    if (!object.path.startsWith(SWEEP_PREFIX)) {
      foreign += 1;
      continue;
    }
    const stem = imageProvenanceStem(object.path);
    const written = Date.parse(object.lastModified);
    // An unreadable date counts as "just now": the safe error is keeping a file.
    const at = Number.isNaN(written) ? now.getTime() : written;
    const seen = byStem.get(stem) ?? { files: 0, bytes: 0, newest: 0 };
    byStem.set(stem, { files: seen.files + 1, bytes: seen.bytes + object.size, newest: Math.max(seen.newest, at) });
  }
  const groups: StemGroup[] = [];
  let recent = 0;
  for (const [stem, seen] of byStem) {
    if (seen.newest > cutoff) recent += 1;
    else groups.push({ stem, files: seen.files, bytes: seen.bytes });
  }
  return { groups, recent, foreign };
}

/** The file name a source file would write, without folder, variant suffix or extension. */
export function stemBaseName(stem: string): string {
  return stem.slice(stem.lastIndexOf("/") + 1);
}

export interface SweepPlan {
  readonly inUse: number;
  readonly namedInRepo: number;
  readonly unused: StemGroup[];
  readonly reclaimableBytes: number;
}

/**
 * Splits the candidates into kept and unused. `corpus` is the text of every tracked source file: a stem whose file
 * name appears anywhere in it is kept, because code constants name canonical art that no database row does.
 */
export function planSweep(groups: readonly StemGroup[], inUseStems: ReadonlySet<string>, corpus: string): SweepPlan {
  let inUse = 0;
  let namedInRepo = 0;
  const unused: StemGroup[] = [];
  for (const group of groups) {
    if (inUseStems.has(group.stem)) {
      inUse += 1;
      continue;
    }
    const name = stemBaseName(group.stem);
    // An empty name would match every file, so it can never be proven unused: keep it.
    if (name === "" || corpus.includes(name)) {
      namedInRepo += 1;
      continue;
    }
    unused.push(group);
  }
  return { inUse, namedInRepo, unused, reclaimableBytes: unused.reduce((sum, g) => sum + g.bytes, 0) };
}
