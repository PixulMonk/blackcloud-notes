// Shared by the Vite build (to write the Content-Security-Policy tag) and by
// the connection test (so what we warn about matches what the browser will
// actually enforce). Keep this file free of DOM and app imports: vite.config.ts
// loads it under a Node-only tsconfig.

// The only non-BlackCloud addresses the app may talk to. IPv6 literals are
// included on a best-effort basis; browsers differ in how they match them.
export const LOOPBACK_CONNECT_SOURCES = [
  "http://localhost:*",
  "http://127.0.0.1:*",
  "http://[::1]:*",
] as const;

export function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

export function buildConnectSrc(apiUrl: string | undefined): string {
  const sources = ["'self'"];
  const apiOrigin = originOf(apiUrl);
  if (apiOrigin) sources.push(apiOrigin);
  sources.push(...LOOPBACK_CONNECT_SOURCES);
  return `connect-src ${sources.join(" ")}`;
}

export function buildCspMetaTag(apiUrl: string | undefined): string {
  return `<meta http-equiv="Content-Security-Policy" content="${buildConnectSrc(apiUrl)}" />`;
}

// Adds the policy as the first tag in <head>. Returns null when the API URL is
// unknown: a policy that omitted it would block the app's own backend.
export function injectCspMeta(
  html: string,
  apiUrl: string | undefined,
): string | null {
  if (!originOf(apiUrl)) return null;
  if (!/<head[^>]*>/i.test(html)) return null;
  return html.replace(
    /<head[^>]*>/i,
    (head) => `${head}\n    ${buildCspMetaTag(apiUrl)}`,
  );
}
