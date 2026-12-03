// Reading pg_dump's plain output as named blocks, and comparing two databases block by block (#1324).

/** pg_dump writes every object as "--\n-- Name: X; Type: T; Schema: S; Owner: -\n--\n\n<sql>". */
export function blocks(text) {
  const parts = text.replace(/^\\(un)?restrict .*$/gm, "").split(/\n--\n-- (?=(?:Data for )?Name: )/);
  const out = [{ key: "__preamble", header: "", body: parts[0].trim() }];
  const seen = new Map();
  for (const p of parts.slice(1)) {
    const nl = p.indexOf("\n");
    const header = p.slice(0, nl);
    const body = p
      .slice(nl)
      .replace(/^\n--\n/, "")
      .replace(/\n--\n-- PostgreSQL database dump complete\n--\s*$/, "")
      .trim();
    // The same header can appear once per grantor role (default privileges), so the key counts repeats.
    const n = (seen.get(header) ?? 0) + 1;
    seen.set(header, n);
    out.push({ key: n === 1 ? header : `${header} #${n}`, header, body });
  }
  return out;
}

export function headerParts(header) {
  const m = /^(Data for )?Name: (.*); Type: ([^;]+); Schema: ([^;]+); Owner/.exec(header);
  return m ? { data: Boolean(m[1]), name: m[2], type: m[3], schema: m[4] } : null;
}

/**
 * Blocks the platform writes for itself: its own migration ledgers and tenant rows, which carry the moment the stack
 * started and say nothing the migrations built. Two databases are compared, and a baseline is cut, without them.
 */
export function isPlatformNoise(block) {
  const h = headerParts(block.header);
  if (!h) return false;
  if (["_realtime", "supabase_functions", "_analytics", "supabase_migrations"].includes(h.schema)) return true;
  if (h.data && h.schema === "realtime" && h.name === "schema_migrations") return true;
  if (h.data && h.schema === "storage" && h.name === "migrations") return true;
  if (h.schema === "cron" && (h.data || h.type === "SEQUENCE SET")) return true; // jobs are compared by readJobs
  return false;
}

/** Everything that is not platform noise, as a sorted list of blocks, so two dumps compare regardless of order. */
export function comparable(text) {
  return blocks(text)
    .filter((b) => b.key !== "__preamble" && !isPlatformNoise(b))
    .map((b) => {
      const body = b.body
        .split("\n")
        .filter((l) => !/^SET default_(tablespace|table_access_method) /.test(l))
        .sort()
        .join("\n");
      return `${b.header}\n${body}`;
    })
    .sort();
}
