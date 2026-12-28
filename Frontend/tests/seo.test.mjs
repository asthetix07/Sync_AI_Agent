// Run after npm run build. Check the HTML crawlers get without running JavaScript.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import next from "next";

const origin = "https://sync-ai.live";
const pages = ["/", "/about", "/privacypolicy", "/termsofservice"];
const server = createServer();
let app;

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  app = next({ dev: false, hostname: "127.0.0.1", port: server.address().port });
  await app.prepare();
  server.on("request", app.getRequestHandler());
});

after(async () => {
  server.close();
  await app.close();
});

function request(path, accept = "text/html") {
  return fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    headers: { accept },
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
}

test("robots advertises a sitemap containing exactly the canonical public pages", async () => {
  const robots = await (await request("/robots.txt")).text();
  assert.ok(robots.includes(`Sitemap: ${origin}/sitemap.xml`));
  assert.match(robots, /Disallow: \/api\//);
  assert.doesNotMatch(robots, /Disallow: \/chat/);
  const xml = await (await request("/sitemap.xml")).text();
  const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (match) => match[1]);
  assert.deepEqual(urls.sort(), pages.map(path => origin + path).sort());
});

test("public HTML has distinct metadata and ignores tracking parameters", async () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const path of pages) {
    const response = await request(path + "?utm_source=test");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-robots-tag"), null);
    const html = await response.text();
    assert.doesNotMatch(html, /name="robots" content="[^"]*noindex/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    const canonical = Array.from(html.matchAll(/rel="canonical" href="([^"]+)"/g));
    assert.equal(canonical.length, 1);
    assert.equal(new URL(canonical[0][1]).href, origin + path);
    assert.ok(html.includes(`property="og:url" content="${canonical[0][1]}"`));
    assert.ok(html.includes(`property="og:image" content="${origin}/social-card.png"`));
    assert.match(html, /name="twitter:card" content="summary_large_image"/);
    titles.add(html.match(/<title>([^<]+)<\/title>/)[1]);
    descriptions.add(html.match(/name="description" content="([^"]+)"/)[1]);
  }
  assert.equal(titles.size, pages.length);
  assert.equal(descriptions.size, pages.length);
  const card = await request("/social-card.png");
  assert.equal(card.headers.get("content-type"), "image/png");
});

test("home includes the product description, site name and public links before sign-in", async () => {
  const html = await (await request("/")).text();
  assert.match(html, /<p[^>]*>Chat with your PDFs/);
  for (const path of pages.slice(1)) assert.ok(html.includes(`href="${path}"`));
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
  assert.equal(data["@type"], "WebSite");
  assert.equal(data.name, "Sync AI");
  assert.equal(data.url, origin + "/");
});

test("chat and session URLs have noindex without a public canonical", async () => {
  for (const path of ["/chat", "/chat/123e4567-e89b-42d3-a456-426614174000"]) {
    const response = await request(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /name="robots" content="noindex, nofollow"/);
    assert.doesNotMatch(html, /rel="canonical"/);
  }
});

test("Markdown discovery preserves aliases, page content and 404s", async () => {
  const markdown = await (await request("/", "text/markdown")).text();
  assert.match(markdown, /^# Sync AI/);
  for (const path of ["/llms.txt", "/llm.txt", "/llms-full.txt", "/llms-content.md"]) {
    const response = await request(path);
    assert.equal(response.headers.get("x-robots-tag"), "noindex");
    assert.equal(await response.text(), markdown);
  }
  assert.match(await (await request("/about", "text/markdown")).text(), /<h1\b/);
  assert.match(await (await request("/", "text/html, text/markdown")).text(), /<h1\b/);
  assert.equal((await request("/missing", "text/markdown")).status, 404);
  const api = await request("/api/nonexistent");
  assert.equal(api.headers.get("x-robots-tag"), "noindex");
});
