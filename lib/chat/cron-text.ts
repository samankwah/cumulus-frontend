/**
 * Cron (UTC, which is Ghana's GMT) in plain English for the common shapes scheduled tasks use;
 * anything else is shown as the cron itself.
 */

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const num = (part: string) => (/^\d+$/.test(part) ? Number(part) : null);

function list(part: string, max: number): number[] | null {
  const out = new Set<number>();
  for (const piece of part.split(",")) {
    const range = /^(\d+)-(\d+)$/.exec(piece);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      if (from > to || to > max) return null;
      for (let value = from; value <= to; value += 1) out.add(value);
    } else {
      const value = num(piece);
      if (value === null || value > max) return null;
      out.add(value);
    }
  }
  return [...out].sort((a, b) => a - b);
}

const and = (items: string[]) =>
  items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const pad = (value: number) => String(value).padStart(2, "0");

function days(part: string): string | null {
  if (part === "*") return "Every day";
  const values = list(part.replace(/\b7\b/g, "0"), 6);
  if (!values) return null;
  if (values.join() === "1,2,3,4,5") return "Every weekday";
  if (values.join() === "0,6") return "Every weekend day";
  return `Every ${and(values.map((day) => DAYS[day]))}`;
}

export function describeCron(cron: string): string {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return cron.trim() || "Runs only when started";
  const [minute, hour, dom, month, dow] = fields;
  const m = num(minute);
  if (m === null || month !== "*") return `Cron: ${cron}`;

  const step = /^\*\/(\d+)$/.exec(hour);
  if ((hour === "*" || step) && dom === "*" && dow === "*") {
    const every = step ? Number(step[1]) : 1;
    return `${every === 1 ? "Every hour" : `Every ${every} hours`} at :${pad(m)}`;
  }
  const hours = list(hour, 23);
  if (!hours) return `Cron: ${cron}`;
  const at = and(hours.map((h) => `${pad(h)}:${pad(m)}`));
  if (dom !== "*") {
    const dates = list(dom, 31);
    if (!dates || dow !== "*") return `Cron: ${cron}`;
    return `Day ${and(dates.map(String))} of every month at ${at} GMT`;
  }
  const when = days(dow);
  return when ? `${when} at ${at} GMT` : `Cron: ${cron}`;
}
