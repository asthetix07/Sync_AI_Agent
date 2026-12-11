import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";

const periods = ["morning", "afternoon", "evening", "night"];
const greetings = Object.fromEntries(periods.map(period => [
  period, Array.from({ length: 6 }, (_, i) => `Welcome ${period} ${i}`),
]));

function browser(t) {
  const saved = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: key => saved.get(key) ?? null, setItem: (key, raw) => saved.set(key, raw) },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  return saved;
}

let visit = 0;
const reload = () => import(`../src/lib/home-greetings.ts?visit=${++visit}`);

test("a slow first fetch supplies later visits and each six visits exhaust a shuffled batch", async t => {
  browser(t);
  let finish;
  const fetch = t.mock.method(globalThis, "fetch", () => new Promise(resolve => { finish = resolve; }));
  const { getVisitGreeting } = await reload();
  assert.equal(getVisitGreeting(8).text, "Good morning");
  assert.equal(getVisitGreeting(23).period, "night");
  assert.equal(fetch.mock.callCount(), 1);
  finish(Response.json({ greetings, maxAgeSeconds: 3600 }));
  await setImmediate();

  const seen = [];
  for (let i = 0; i < 12; i++) seen.push((await reload()).getVisitGreeting(8).text);
  assert.equal(new Set(seen.slice(0, 6)).size, 6);
  assert.equal(new Set(seen.slice(6)).size, 6);
  assert.notEqual(seen[5], seen[6]);
  assert.equal(fetch.mock.callCount(), 1);
});

test("an invalid refresh preserves expired greetings", async t => {
  const storage = browser(t);
  storage.set("sync-ai:greetings:v1", JSON.stringify({ expiresAt: 0, greetings }));
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ greetings: {} }));
  const { getVisitGreeting } = await reload();
  const first = getVisitGreeting(18);
  await setImmediate();
  const next = getVisitGreeting(18);
  assert.ok(greetings.evening.includes(first.text));
  assert.ok(greetings.evening.includes(next.text));
  assert.notEqual(next.text, first.text);
  assert.equal(fetch.mock.callCount(), 1);
});
