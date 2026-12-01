import { withoutDroppedLevel } from "./legacyClassMirror";

/**
 * The levels of the characters in an export file (a backup or a bundle), as the grants the database now holds
 * (`level_grants`, #1298).
 *
 * A file written since carries the grants themselves (`level_grants`). A file written before carries a character's levels
 * in two columns that are gone: `unspent_levels` (how many it held to spend) and `level_choices` (what each spent level
 * gave, keyed by the level's ordinal), beside the class rows that say how many were spent. A file older still carries
 * only `level`, which `withoutDroppedLevel` turns into `unspent_levels`; all three eras end in the same list of grants.
 *
 * The database gives a character that arrives its first level (and the table's, in a campaign) when the insert commits,
 * which is before its class rows are restored: `restore_level_grants` replaces whatever arrival gave with this list, so
 * a restored character holds exactly the levels it was saved with and no extra start level.
 */
type Row = Record<string, unknown>;

/** What `restore_level_grants` takes for one level. */
export interface RestoredLevelGrant {
  source: string;
  taken_back_at: string | null;
  /** The level it became; null while unspent. */
  level: number | null;
  /** What the level gave (a LevelChoiceEntry); null while unspent, or when the level was spent before levels were recorded. */
  record: Row | null;
  created_at?: string;
}

const MAX_LEVEL = 20;
const SOURCES = new Set(["start", "table", "dm", "owner"]);

function isRow(value: unknown): value is Row {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nameOf(member: Row): string {
  return String(member.name ?? member.id);
}

/** A grant row of a file written since levels were grants, checked: a malformed one stops the restore rather than being guessed at. */
function fileGrant(row: Row, member: Row): RestoredLevelGrant {
  const { source, taken_back_at, level, record, created_at } = row;
  if (typeof source !== "string" || !SOURCES.has(source)) {
    throw new Error(`A level of "${nameOf(member)}" has no usable source (${String(source)}) to restore.`);
  }
  if (level !== null && (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL)) {
    throw new Error(`A level of "${nameOf(member)}" is ${String(level)}, which is not a level to restore.`);
  }
  if (record !== null && !isRow(record)) {
    throw new Error(`A level of "${nameOf(member)}" has a record that is not an object.`);
  }
  const grant: RestoredLevelGrant = {
    source,
    taken_back_at: typeof taken_back_at === "string" ? taken_back_at : null,
    level,
    record,
  };
  if (typeof created_at === "string") grant.created_at = created_at;
  return grant;
}

/** The grants of a file that predates them: one spent level per level on a class row (with its record when `level_choices` has it), then the unspent ones. */
function legacyGrants(member: Row, classRows: readonly Row[]): RestoredLevelGrant[] {
  const spentOnClasses = classRows
    .filter((row) => row.party_member_id === member.id)
    .reduce((sum, row) => sum + (typeof row.levels === "number" ? row.levels : 0), 0);
  const spent = Math.min(MAX_LEVEL, Math.max(0, Math.trunc(spentOnClasses)));
  const raw = member.unspent_levels;
  if (raw !== undefined && (typeof raw !== "number" || !Number.isFinite(raw))) {
    throw new Error(`Character "${nameOf(member)}" has no usable count of unspent levels (${String(raw)}) to restore.`);
  }
  const unspent = Math.min(MAX_LEVEL - spent, Math.max(0, Math.trunc(raw === undefined ? 0 : raw)));
  const choices = isRow(member.level_choices) ? member.level_choices : {};
  const grants: RestoredLevelGrant[] = [];
  for (let level = 1; level <= spent; level++) {
    const entry = choices[String(level)];
    grants.push({ source: "start", taken_back_at: null, level, record: isRow(entry) ? entry : null });
  }
  for (let n = 0; n < unspent; n++) grants.push({ source: "start", taken_back_at: null, level: null, record: null });
  return grants;
}

/**
 * The grants to restore for each character of a file, keyed by the character's id in the file. `levelGrants` is the
 * file's own list (`level_grants`): when it is there it is the truth for every character, a character with none holding
 * none. When it is absent the grants are built from the character's columns and class rows.
 */
export function levelGrantsOfFile(input: {
  members: readonly Row[];
  classRows: readonly Row[];
  levelGrants: readonly Row[] | undefined;
}): Map<string, RestoredLevelGrant[]> {
  const { members, classRows, levelGrants } = input;
  const out = new Map<string, RestoredLevelGrant[]>();
  for (const raw of members) {
    const member = withoutDroppedLevel(raw, classRows);
    const id = String(member.id);
    out.set(
      id,
      levelGrants === undefined
        ? legacyGrants(member, classRows)
        : levelGrants.filter((row) => row.party_member_id === member.id).map((row) => fileGrant(row, member)),
    );
  }
  return out;
}

/** A grant row as an export file carries it: the level's own facts, never who gave it (an account id) or its row id. */
export function exportedLevelGrant(row: Row): Row {
  const { party_member_id, source, taken_back_at, level, record, created_at } = row;
  return { party_member_id, source, taken_back_at, level, record, created_at };
}
