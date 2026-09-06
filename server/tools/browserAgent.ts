import { execSync } from "child_process";

export async function browserSearch(query: string): Promise<string> {
  try {
    const url = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    const cmd = `start "" "${url}"`;
    execSync(cmd, { stdio: "ignore" });
    return `Opened Google search for "${query}" in your browser.`;
  } catch (e: any) {
    return `Failed to open browser: ${e.message}`;
  }
}

export async function browserPlayYoutube(query: string): Promise<string> {
  try {
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const cmd = `start "" "${url}"`;
    execSync(cmd, { stdio: "ignore" });
    return `Opened YouTube search for "${query}".`;
  } catch (e: any) {
    return `Failed to open YouTube: ${e.message}`;
  }
}

export async function browserOpenUrl(url: string): Promise<string> {
  try {
    const cmd = `start "" "${url}"`;
    execSync(cmd, { stdio: "ignore" });
    return `Opened ${url} in browser.`;
  } catch (e: any) {
    return `Failed to open ${url}: ${e.message}`;
  }
}

// Researchers: use fetch-based approach (no headless browser needed)
export async function browserFetchPage(url: string): Promise<{ title: string; text: string }> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      signal: AbortSignal.timeout(15000),
    });
    const html = await response.text();
    const title = (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || "").trim();
    const body = html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 3000);
    return { title, text: body };
  } catch {
    return { title: "", text: "" };
  }
}

export async function browserCloseTabs(): Promise<string> {
  return "Tab closing requires an active Playwright session, sir. Check your browser driver.";
}