import { GoogleGenAI } from "@google/genai";
import { lookup } from "node:dns/promises";
import { existsSync, readdirSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { chromium, type Browser } from "playwright-core";
import type {
  PlaywrightSearchRequest,
  PlaywrightSearchResponse,
  PlaywrightSearchResultItem
} from "@genai-sandwich/contracts";

function isPrivateIp(ip: string): boolean {
  const clean = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const version = isIP(clean);
  if (version === 4) {
    const octets = clean.split(".").map(Number);
    if (octets.length !== 4) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (version === 6) {
    if (clean === "::1" || clean === "::" || clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
      return true;
    }
    if (clean.startsWith("::ffff:")) {
      return isPrivateIp(clean.slice(7));
    }
    return false;
  }
  return false;
}

export function isUnsafeHostnameSyntax(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!lower || lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return true;
  }
  if (isIP(lower)) {
    return isPrivateIp(lower);
  }
  return false;
}

export async function assertSafeHttpsTarget(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("Target URL must use https://");
  }
  if (isUnsafeHostnameSyntax(parsed.hostname)) {
    throw new Error("Loopback, local, and private network hosts are not permitted");
  }
  try {
    const records = await lookup(parsed.hostname, { all: true });
    if (!records.length || records.some((rec) => isPrivateIp(rec.address))) {
      throw new Error(`DNS resolution for ${parsed.hostname} resolved to a restricted network range`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("restricted network range")) {
      throw err;
    }
    // Let Playwright report unreachable DNS cleanly if host cannot resolve
  }
  return parsed;
}

export function findChromiumExecutable(): string | undefined {
  const envPath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  if (envPath && existsSync(envPath)) return envPath;

  const known = "/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell";
  if (existsSync(known)) return known;

  const roots = ["/ms-playwright", "/root/.cache/ms-playwright", "/home/appuser/.cache/ms-playwright"];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    try {
      for (const dir of readdirSync(root)) {
        const candidate1 = join(root, dir, "chrome-headless-shell-linux64", "chrome-headless-shell");
        if (existsSync(candidate1)) return candidate1;
        const candidate2 = join(root, dir, "chrome-linux", "chrome");
        if (existsSync(candidate2)) return candidate2;
      }
    } catch {
      // Ignore unreadable cache dirs
    }
  }
  return undefined;
}

function unwrapDuckDuckGoHref(rawHref: string): string | null {
  try {
    if (rawHref.startsWith("//")) rawHref = `https:${rawHref}`;
    const parsed = new URL(rawHref);
    if (parsed.hostname.includes("duckduckgo.com") && parsed.searchParams.has("uddg")) {
      return parsed.searchParams.get("uddg");
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function unwrapBingHref(rawHref: string): string | null {
  try {
    const parsed = new URL(rawHref);
    if (parsed.hostname.includes("bing.com") && parsed.pathname.startsWith("/ck/a")) {
      const encoded = parsed.searchParams.get("u");
      if (encoded && encoded.startsWith("a1")) {
        const b64 = encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const decoded = Buffer.from(b64, "base64").toString("utf8");
        if (decoded.startsWith("https://") || decoded.startsWith("http://")) {
          return decoded;
        }
      }
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function executePlaywrightWebSearch(
  request: PlaywrightSearchRequest,
  geminiAi: GoogleGenAI | null
): Promise<Omit<PlaywrightSearchResponse, "id" | "createdAt">> {
  const started = performance.now();
  const warnings: string[] = [];
  const maxResults = Math.max(1, Math.min(8, Math.round(request.maxResults ?? 4)));
  const includeDomains = (request.includeDomains ?? [])
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0])
    .filter(Boolean);

  const effectiveQuery = includeDomains.length
    ? `${request.query.trim()} (${includeDomains.map((d) => `site:${d}`).join(" OR ")})`
    : request.query.trim();

  let browser: Browser | null = null;
  let results: PlaywrightSearchResultItem[] = [];
  let engine: PlaywrightSearchResponse["engine"] = "playwright-chromium";

  const executablePath = findChromiumExecutable();

  try {
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
    });

    const context = await browser.newContext({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    });

    await context.route("**/*", async (route) => {
      const reqUrl = route.request().url();
      try {
        const parsed = new URL(reqUrl);
        if (parsed.protocol !== "https:" || isUnsafeHostnameSyntax(parsed.hostname)) {
          await route.abort();
          return;
        }
        await route.continue();
      } catch {
        await route.abort();
      }
    });

    const page = await context.newPage();

    if (request.targetUrl?.trim()) {
      const safeTarget = await assertSafeHttpsTarget(request.targetUrl.trim());
      const resp = await page.goto(safeTarget.toString(), { waitUntil: "domcontentloaded", timeout: 12000 });
      const extracted = await page.evaluate(() => {
        const title = document.title || location.hostname;
        const headings = Array.from(document.querySelectorAll("h1, h2, h3"))
          .map((el) => el.textContent?.trim() ?? "")
          .filter(Boolean)
          .slice(0, 10);
        const text = (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 2400);
        const linksCount = document.querySelectorAll("a[href]").length;
        return { title, headings, text, linksCount };
      });
      results.push({
        title: extracted.title,
        url: safeTarget.toString(),
        snippet: extracted.text.slice(0, 280),
        extractedText: extracted.text,
        headings: extracted.headings,
        linksCount: extracted.linksCount,
        statusCode: resp?.status()
      });
    } else {
      // Primary: Bing Web Search via Playwright headless Chromium
      try {
        const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(effectiveQuery)}`;
        const bingResp = await page.goto(bingUrl, { waitUntil: "domcontentloaded", timeout: 11000 });
        if (bingResp && bingResp.status() < 400) {
          const bingItems = await page.evaluate(() => {
            return Array.from(document.querySelectorAll("li.b_algo")).slice(0, 12).map((el) => ({
              title: el.querySelector("h2 a")?.textContent?.trim() ?? "",
              href: el.querySelector("h2 a")?.getAttribute("href") ?? "",
              snippet:
                (el.querySelector(".b_caption p") || el.querySelector(".b_algoSlug"))?.textContent?.trim() ?? ""
            }));
          });

          for (const item of bingItems) {
            const unwrapped = unwrapBingHref(item.href);
            if (!unwrapped || !item.title) continue;
            try {
              const parsed = await assertSafeHttpsTarget(unwrapped);
              if (includeDomains.length && !includeDomains.some((d) => parsed.hostname.toLowerCase().endsWith(d))) {
                continue;
              }
              results.push({
                title: item.title,
                url: parsed.toString(),
                snippet: item.snippet
              });
              if (results.length >= maxResults) break;
            } catch {
              // Skip unsafe/non-HTTPS links
            }
          }
        } else if (bingResp) {
          warnings.push(`Primary search returned HTTP ${bingResp.status()}`);
        }
      } catch (err) {
        warnings.push(`Primary Playwright search failed: ${err instanceof Error ? err.message : "timeout"}`);
      }

      // Secondary fallback: DuckDuckGo HTML via Playwright headless browser
      if (results.length === 0) {
        try {
          const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(effectiveQuery)}`;
          const ddgResp = await page.goto(ddgUrl, { waitUntil: "domcontentloaded", timeout: 10000 });
          if (ddgResp && ddgResp.status() < 400) {
            const rawItems = await page.evaluate(() => {
              const cards = Array.from(document.querySelectorAll(".result"));
              return cards.slice(0, 12).map((card) => {
                const anchor = card.querySelector("a.result__a") as HTMLAnchorElement | null;
                const snippetEl = card.querySelector(".result__snippet");
                return {
                  title: anchor?.textContent?.trim() ?? "",
                  href: anchor?.getAttribute("href") ?? "",
                  snippet: snippetEl?.textContent?.trim() ?? ""
                };
              });
            });

            for (const item of rawItems) {
              const unwrapped = unwrapDuckDuckGoHref(item.href);
              if (!unwrapped || !item.title) continue;
              try {
                const parsed = await assertSafeHttpsTarget(unwrapped);
                if (includeDomains.length && !includeDomains.some((d) => parsed.hostname.toLowerCase().endsWith(d))) {
                  continue;
                }
                results.push({
                  title: item.title,
                  url: parsed.toString(),
                  snippet: item.snippet
                });
                if (results.length >= maxResults) break;
              } catch {
                // Skip unsafe/non-HTTPS links
              }
            }
          } else if (ddgResp) {
            warnings.push(`DuckDuckGo HTML fallback returned HTTP ${ddgResp.status()}`);
          }
        } catch (err) {
          warnings.push(`Playwright DuckDuckGo query failed: ${err instanceof Error ? err.message : "timeout"}`);
        }
      }

      // Deep page extraction on top 2 URLs if requested
      if (request.deepExtract && results.length > 0) {
        for (const resItem of results.slice(0, 2)) {
          try {
            const safeUrl = await assertSafeHttpsTarget(resItem.url);
            const subPage = await context.newPage();
            const navResp = await subPage.goto(safeUrl.toString(), { waitUntil: "domcontentloaded", timeout: 7500 });
            const pageData = await subPage.evaluate(() => {
              const headings = Array.from(document.querySelectorAll("h1, h2"))
                .map((el) => el.textContent?.trim() ?? "")
                .filter(Boolean)
                .slice(0, 8);
              const text = (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 1600);
              const linksCount = document.querySelectorAll("a[href]").length;
              return { headings, text, linksCount };
            });
            resItem.headings = pageData.headings;
            resItem.extractedText = pageData.text;
            resItem.linksCount = pageData.linksCount;
            resItem.statusCode = navResp?.status();
            await subPage.close();
          } catch (err) {
            warnings.push(`Deep extract skipped for ${resItem.url}: ${err instanceof Error ? err.message : "unreachable"}`);
          }
        }
      }
    }
  } catch (err) {
    warnings.push(`Playwright browser error: ${err instanceof Error ? err.message : "launch failed"}`);
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }

  // Grounded Gemini Google Search fallback when Playwright yields 0 external results
  if (results.length === 0 && geminiAi && !request.targetUrl?.trim()) {
    try {
      const interaction = await geminiAi.interactions.create({
        model: "gemini-4-hydrogen",
        input: `Search the web and summarize key verified findings for: ${effectiveQuery}`,
        tools: [{ type: "google_search" }],
        store: false
      });

      const seenUrls = new Set<string>();
      for (const step of interaction.steps ?? []) {
        if (step.type === "model_output") {
          for (const block of step.content ?? []) {
            if (block.type === "text") {
              for (const ann of block.annotations ?? []) {
                if (ann.type === "url_citation" && ann.url && !seenUrls.has(ann.url)) {
                  seenUrls.add(ann.url);
                  results.push({
                    title: ann.title || ann.url,
                    url: ann.url,
                    snippet: "Grounded web citation via Gemini Search"
                  });
                }
              }
            }
          }
        }
      }

      engine = "gemini-google-search";
      const summary = interaction.output_text?.trim() || "Gemini Google Search completed.";
      return {
        query: effectiveQuery,
        engine,
        durationMs: Math.round(performance.now() - started),
        results: results.slice(0, maxResults),
        summary,
        warnings
      };
    } catch (err) {
      warnings.push(`Gemini search grounding fallback error: ${err instanceof Error ? err.message : "failed"}`);
    }
  }

  if (results.length === 0) {
    engine = "error";
    return {
      query: effectiveQuery,
      engine,
      durationMs: Math.round(performance.now() - started),
      results: [],
      summary: warnings.length
        ? `No live web results retrieved (${warnings.join("; ")}).`
        : "No web results returned for this query.",
      warnings
    };
  }

  const summary = results
    .map((r, idx) => `${idx + 1}. ${r.title} (${r.url})\n   ${r.extractedText ? r.extractedText.slice(0, 260) : r.snippet}`)
    .join("\n");

  return {
    query: effectiveQuery,
    engine,
    durationMs: Math.round(performance.now() - started),
    results,
    summary,
    warnings
  };
}
