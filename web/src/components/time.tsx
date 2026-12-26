const UNITS = [
  { size: 86_400, unit: "day" },
  { size: 3600, unit: "hour" },
  { size: 60, unit: "minute" },
];

/** Writes a duration of the contract in words, such as `180 days`. */
export function inWords(seconds: number): string {
  const { size, unit } = UNITS.find((candidate) => seconds % candidate.size === 0) ?? UNITS.at(-1)!;
  const count = Math.round(seconds / size);
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** A moment, in the visitor's time zone. */
export function Time({ seconds }: { seconds: number }) {
  const date = new Date(seconds * 1000);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString("en", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short",
      })}
    </time>
  );
}
