import type { DiagnoseResult } from "@/lib/ai/provider/types";

export interface DiagnosticMessage {
  tone: "success" | "warning" | "error";
  title: string;
  detail: string;
}

export function describeDiagnosis(result: DiagnoseResult): DiagnosticMessage {
  switch (result.status) {
    case "ok":
      return {
        tone: result.outdated ? "warning" : "success",
        title: `Connected to Ollama ${result.version ?? ""}`.trim(),
        detail: result.outdated
          ? "This version is older than the ones we've tested. Some features, like model details and thinking, may not work until you update Ollama."
          : "BlackCloud can reach Ollama and Ollama allows this site.",
      };
    case "invalid_url":
      return {
        tone: "error",
        title: "That address doesn't look right",
        detail:
          "Use the full address including http:// and the port, for example http://localhost:11434.",
      };
    case "blocked_by_csp":
      return {
        tone: "error",
        title: "BlackCloud's security settings block this address",
        detail:
          "For your protection, this site only lets your browser talk to Ollama on this computer (localhost or 127.0.0.1). Use http://localhost:11434, or run BlackCloud yourself if you need a different address.",
      };
    case "mixed_content":
      return {
        tone: "error",
        title: "Your browser blocks this connection",
        detail:
          "This page is secure (https) and the address is plain http on another machine, so the browser won't allow it. Only addresses on this computer work from here.",
      };
    case "cors":
      return {
        tone: "error",
        title: "Ollama is running but isn't allowing this site",
        detail: `Ollama only accepts requests from sites you've approved. Add ${result.pageOrigin ?? "this site"} to the OLLAMA_ORIGINS setting, restart Ollama, and test again. The Help & Support page shows how for your system.`,
      };
    case "blocked_by_browser":
      return {
        tone: "error",
        title: "Your browser is blocking access to your computer",
        detail:
          "Allow this site to connect to devices on your network or your computer in the browser's site settings (the lock icon next to the address). Privacy extensions and Brave Shields can cause this too.",
      };
    case "not_ollama":
      return {
        tone: "error",
        title: "Something answered, but it doesn't look like Ollama",
        detail:
          "Check the port. Ollama normally listens on 11434. Another program may be using this address.",
      };
    case "unreachable":
      return {
        tone: "error",
        title: "Couldn't reach Ollama",
        detail:
          "Is Ollama running? Start it, check the address and port, and test again.",
      };
  }
}
