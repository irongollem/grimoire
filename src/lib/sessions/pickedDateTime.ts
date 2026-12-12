function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** The local calendar day and wall-clock time a date picker holds, as the `date` / `time` columns want them. */
export function toDateAndTime(picked: Date): { date: string; time: string } {
  return {
    date: `${picked.getFullYear()}-${pad(picked.getMonth() + 1)}-${pad(picked.getDate())}`,
    time: `${pad(picked.getHours())}:${pad(picked.getMinutes())}`,
  };
}

/** The picker's value for a stored day and (optional) time; a missing time reads as midnight. */
export function fromDateAndTime(date: string, time: string | null): Date {
  return new Date(`${date}T${time ?? "00:00"}`);
}
