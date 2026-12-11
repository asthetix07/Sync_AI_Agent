import { z } from "zod";

const periodSchema = z.enum(["morning", "afternoon", "evening", "night"]);
type Period = z.infer<typeof periodSchema>;
const line = z.string().min(1).max(60);
const batchSchema = z.record(periodSchema, z.array(line).length(6));
const responseSchema = z.object({ greetings: batchSchema, maxAgeSeconds: z.number().int().min(1).max(86_400) });
const cacheSchema = z.object({ greetings: batchSchema, expiresAt: z.number() });
const rotationSchema = z.object({ batch: z.string(), remaining: z.array(line).max(6), last: line });
const cacheKey = "sync-ai:greetings:v1";
const memory = new Map<string, string>();
const failedWrites = new Set<string>();
let refreshing: Promise<void> | undefined;
let retryAfter = 0;

function read<T>(key: string, schema: z.ZodType<T>): T | undefined {
  let raw = memory.get(key);
  if (!failedWrites.has(key)) {
    try {
      raw = localStorage.getItem(key) ?? raw;
    } catch { /* Storage can be unavailable in private browsing. */ }
  }
  if (!raw) return;
  try {
    return schema.safeParse(JSON.parse(raw)).data;
  } catch { return; }
}

function write(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  memory.set(key, raw);
  try {
    localStorage.setItem(key, raw);
    failedWrites.delete(key);
  } catch {
    failedWrites.add(key);
  }
}

async function refresh() {
  try {
    const response = await fetch("/api/greetings", {
      credentials: "omit", signal: AbortSignal.timeout(40_000),
    });
    if (!response.ok) throw new Error("Greetings unavailable");
    const { greetings, maxAgeSeconds } = responseSchema.parse(await response.json());
    write(cacheKey, { greetings, expiresAt: Date.now() + maxAgeSeconds * 1000 });
  } catch {
    retryAfter = Date.now() + 300_000;
  }
}

export function getVisitGreeting(hour = new Date().getHours()) {
  let period: Period = "night";
  if (hour >= 5 && hour < 12) period = "morning";
  else if (hour >= 12 && hour < 17) period = "afternoon";
  else if (hour >= 17 && hour < 22) period = "evening";
  const cached = read(cacheKey, cacheSchema);
  if ((!cached || cached.expiresAt <= Date.now()) && Date.now() >= retryAfter && !refreshing) {
    refreshing = refresh().finally(() => { refreshing = undefined; });
  }

  const lines = cached?.greetings[period] ?? [];
  const batch = lines.join("|");
  const key = `${cacheKey}:${period}`;
  const previous = read(key, rotationSchema);
  const remaining = previous?.batch === batch && previous.remaining.length
    ? previous.remaining : [...lines];
  // Draw without replacement, including at the boundary between two batches.
  const choices = remaining.filter(text => text !== previous?.last);
  const pool = choices.length ? choices : remaining;
  const text = pool[Math.floor(Math.random() * pool.length)] ?? `Good ${period === "night" ? "evening" : period}`;
  write(key, { batch, remaining: remaining.filter(item => item !== text), last: text });
  return { period, text };
}
