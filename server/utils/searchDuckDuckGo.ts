import https from "https";

export interface SearchResult {
  title: string;
  site: string;
  snippet: string;
  url: string;
}

/**
 * Searches DuckDuckGo HTML endpoint and returns up to 3 results.
 * Uses primary class-based regex with two fallback patterns for resilience
 * against HTML structure changes.
 */
export async function searchDuckDuckGo(query: string): Promise<SearchResult[]> {
  return new Promise((resolve) => {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const req = https.get(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      timeout: 8000,
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on("end", () => {
        let results: SearchResult[] = [];

        // Primary: class-based combined regex — captures URL + title + snippet
        // DDG serves title in result__a link — try to capture both formats
        const combinedWithTitle =
          /<a class="result__url" href="([^"]+)"[\s\S]*?<a class="result__a"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a class="result__snippet" href="[^"]+">([\s\S]*?)<\/a>/g;
        let m: RegExpExecArray | null;
        while ((m = combinedWithTitle.exec(data)) !== null) {
          if (results.length >= 3) break;
          const title = (m[2] || "").replace(/<[^>]+>/g, "").trim();
          const { rawUrl, snippet } = extractResult(m[1], m[3]);
          results.push(snippetResult(rawUrl, snippet, title));
        }

        // Primary fallback: url + snippet only (no title)
        if (results.length === 0) {
          const combined =
            /<a class="result__url" href="([^"]+)"[\s\S]*?<a class="result__snippet" href="[^"]+">([\s\S]*?)<\/a>/g;
          while ((m = combined.exec(data)) !== null) {
            if (results.length >= 3) break;
            const { rawUrl, snippet } = extractResult(m[1], m[2]);
            results.push(snippetResult(rawUrl, snippet));
          }
        }

        // Fallback 1: match result__snippet class directly
        if (results.length === 0) {
          const snippetOnly =
            /<a class="result__snippet" href="([^"]+)">([\s\S]*?)<\/a>/g;
          while ((m = snippetOnly.exec(data)) !== null) {
            if (results.length >= 3) break;
            const { rawUrl, snippet } = extractResult(m[1], m[2]);
            results.push(snippetResult(rawUrl, snippet));
          }
        }

        // Fallback 2: match any links containing uddg= (DDG redirect URL format)
        if (results.length === 0) {
          const uddgLinks =
            /<a[^>]+href="([^"]*uddg=[^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
          while ((m = uddgLinks.exec(data)) !== null) {
            if (results.length >= 3) break;
            const { rawUrl, snippet } = extractResult(m[1], m[2]);
            if (rawUrl.includes("uddg=")) {
              results.push(snippetResult(rawUrl, snippet));
            }
          }
        }

        resolve(results);
      });
    });
    req.on("timeout", () => {
      console.error("[DDG] Request timeout for query:", query);
      req.destroy();
      resolve([]);
    });
    req.on("error", (err) => {
      console.error("[DDG] Request error:", err.message);
      resolve([]);
    });
  });
}

function extractResult(urlPart: string, snippetPart: string): { rawUrl: string; snippet: string } {
  let rawUrl = urlPart;
  if (rawUrl.includes("uddg=")) {
    try {
      const parsed = new URL(rawUrl);
      const uddg = parsed.searchParams.get("uddg");
      if (uddg) rawUrl = decodeURIComponent(uddg);
    } catch { /* keep rawUrl as-is */ }
  }
  let snippet = snippetPart.replace(/<[^>]+>/g, "").trim();
  snippet = snippet
    .replace(/&/g, "&")
    .replace(/"/g, '"')
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ");
  return { rawUrl, snippet };
}

function snippetResult(rawUrl: string, snippet: string, title: string = ""): SearchResult {
  let site = "web-search";
  try { site = new URL(rawUrl).hostname || "web-search"; } catch { /* ignore */ }
  if (!title) title = snippet.slice(0, 60) || site;
  return { title, site, snippet, url: rawUrl };
}
