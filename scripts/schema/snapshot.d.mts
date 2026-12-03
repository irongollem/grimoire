export const GENERATED_BY: string;
export function pinnedCliVersion(workflowText: string): string;
export function throwawayConfig(
  configText: string,
  projectId: string,
  ports: { api: number; db: number; shadow: number },
): string;
export function splitDump(dumpText: string, generatedBy?: string): Map<string, string>;
export function wrapTypes(cliOutput: string, generatedBy?: string): string;
export function tableColumnsModule(typesText: string, generatedBy?: string): string;
export function sameSignature(typed: string, named: string): boolean;
export interface RowSnapshot {
  table: string;
  columns: string[];
  orderBy: string[];
}
export const ROW_SNAPSHOTS: RowSnapshot[];
export function rowSnapshotQuery(snapshot: RowSnapshot): string;
export function rowSnapshotPath(snapshot: RowSnapshot): string;
