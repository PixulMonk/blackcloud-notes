export const DEFAULT_ENDPOINT = "http://localhost:11434";

export type EndpointCheck =
  | { ok: true; url: URL; origin: string; loopback: boolean }
  | { ok: false; reason: "empty" | "invalid" | "protocol" | "credentials" };

function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = stripBrackets(hostname.toLowerCase());
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host === "::1") return true;
  // 127.0.0.0/8
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function checkEndpoint(raw: string): EndpointCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "protocol" };
  }
  // Credentials in a URL would be sent with every request and show up in UI.
  if (url.username || url.password) return { ok: false, reason: "credentials" };

  return {
    ok: true,
    url,
    origin: url.origin,
    loopback: isLoopbackHostname(url.hostname),
  };
}

export function isLoopbackEndpoint(raw: string): boolean {
  const check = checkEndpoint(raw);
  return check.ok && check.loopback;
}
