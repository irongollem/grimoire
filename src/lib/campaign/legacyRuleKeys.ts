type Row = Record<string, unknown>;

/**
 * Rule keys a backup may carry from before a rename, to the key the registry uses now. Migration
 * 20261202231137 renamed the stored rows the same way; a backup taken earlier still says the old key, and imported
 * as it is the rule would be a row nothing reads, so the restored campaign would silently lose it (#1296).
 */
const RENAMED_RULE_KEYS: Readonly<Record<string, string>> = {
  tashas_optional_features: "alternative_class_features",
};

/** A backup's `campaign_rules` row under the key the registry reads today. */
export function upgradeRuleKey(row: Row): Row {
  const key = row.rule_key;
  if (typeof key !== "string" || !Object.hasOwn(RENAMED_RULE_KEYS, key)) return row;
  return { ...row, rule_key: RENAMED_RULE_KEYS[key] };
}
