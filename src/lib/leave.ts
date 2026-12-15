const day = 86_400_000;
export function leaveDays(start: Date, end: Date, timezone: string) {
  const dateOnly = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, dateStyle: "short" });
  return Math.floor((Date.parse(dateOnly.format(end)) - Date.parse(dateOnly.format(start))) / day) + 1;
}

export function calendarYear(start: Date, timezone: string) {
  return Number(new Intl.DateTimeFormat("en", { timeZone: timezone, year: "numeric" }).format(start));
}
