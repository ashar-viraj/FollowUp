/** Pure date helpers for `<input type="date">` values. They run in the browser, in the user's time zone. */

/** The local 23:59:59.999 of a `yyyy-mm-dd` date, so a task due "today" isn't overdue until the day ends. */
export function endOfLocalDay(yyyyMmDd: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd.trim());
  if (!m) throw new Error(`Invalid date: ${yyyyMmDd}`);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** A Date as a local `yyyy-mm-dd` string for `<input type="date">`; "" for null. */
export function toDateInputValue(d: Date | string | null | undefined): string {
  if (!d) return "";
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
