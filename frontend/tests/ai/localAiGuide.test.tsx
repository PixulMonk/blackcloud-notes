import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import LocalAiGuide, { GUIDE_HEADING } from "@/components/support/LocalAiGuide";
import SupportPage from "@/pages/SupportPage";
import { describeDiagnosis } from "@/lib/ai/diagnosticCopy";
import type { DiagnoseStatus } from "@/lib/ai/provider/types";
import faqSections from "@/lib/support/faq";
import { localAiFaq } from "@/lib/support/localAiFaq";

afterEach(cleanup);

// The accordion shows one section at a time, so open each in turn and
// collect everything the guide says.
function readWholeGuide(): Record<string, string> {
  const sections: Record<string, string> = {};
  for (const trigger of screen.getAllByRole("button", { expanded: false })) {
    const name = trigger.textContent ?? "";
    if (!name) continue;
    fireEvent.click(trigger);
    const open = document.querySelector('[data-state="open"][role="region"]');
    sections[name] = open?.textContent ?? "";
  }
  return sections;
}

const origin = window.location.origin;

describe("LocalAiGuide", () => {
  it("is titled, and says it's optional and off by default", () => {
    render(<LocalAiGuide />);
    expect(screen.getByText(GUIDE_HEADING)).toBeTruthy();
    expect(screen.getByText(/off until you turn it on/)).toBeTruthy();
  });

  it("tells the truth about who sees the text", () => {
    render(<LocalAiGuide />);
    fireEvent.click(screen.getByText("What is this, and who sees my text?"));
    const text = document.body.textContent ?? "";
    expect(text).toContain("It doesn't pass through BlackCloud's servers");
    expect(text).toContain("isn't encrypted on the way");
    expect(text).toContain("encrypted before it's saved");
    expect(text).toContain("Chat isn't saved anywhere");
  });

  it("gives the real site address, with the command for every platform", () => {
    render(<LocalAiGuide />);
    fireEvent.click(screen.getByText("Set it up"));
    const code = [...document.querySelectorAll("pre code")].map(
      (c) => c.textContent,
    );

    expect(code).toContain(origin);
    expect(code).toContain(`launchctl setenv OLLAMA_ORIGINS "${origin}"`);
    expect(
      code.some((c) => c?.includes(`Environment="OLLAMA_ORIGINS=${origin}"`)),
    ).toBe(true);
    expect(code).toContain("sudo systemctl edit ollama.service");
    expect(code).toContain("ollama pull llama3.2");
    expect(code).toContain(`OLLAMA_ORIGINS="${origin}" ollama serve`);

    const text = document.body.textContent ?? "";
    for (const platform of ["macOS", "Linux (systemd)", "Windows"]) {
      expect(text).toContain(platform);
    }
    expect(text).toMatch(/Edit environment variables for your account/);
    expect(text).toMatch(/restart/i);
  });

  it("warns against allowing every site", () => {
    render(<LocalAiGuide />);
    fireEvent.click(screen.getByText("Set it up"));
    expect(document.body.textContent).toMatch(/Don't use\s*\*/);
    expect(document.body.textContent).toMatch(/any website you visit/);
  });

  it("links open safely in a new tab", () => {
    render(<LocalAiGuide />);
    fireEvent.click(screen.getByText("Set it up"));
    for (const link of document.querySelectorAll("a")) {
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("href")).toMatch(/^https:\/\/ollama\.com/);
    }
  });

  describe("troubleshooting", () => {
    const failures: Array<Exclude<DiagnoseStatus, "ok">> = [
      "invalid_url",
      "blocked_by_csp",
      "mixed_content",
      "cors",
      "blocked_by_browser",
      "not_ollama",
      "unreachable",
    ];

    it("has an entry for every problem the connection test can report, under the same name", () => {
      render(<LocalAiGuide />);
      fireEvent.click(screen.getByText("Troubleshooting"));
      const text = document.body.textContent ?? "";
      for (const status of failures) {
        expect(text, status).toContain(describeDiagnosis({ status }).title);
      }
    });

    it("explains the fixes people actually need", () => {
      render(<LocalAiGuide />);
      fireEvent.click(screen.getByText("Troubleshooting"));
      const text = document.body.textContent ?? "";
      expect(text).toContain("ollama serve");
      expect(text).toContain("restart Ollama completely");
      expect(text).toMatch(/lock icon/);
      expect(text).toMatch(/Brave/);
      expect(text).toContain("ollama list");
      expect(text).toMatch(/context size/);
      expect(text).toContain("11434");
    });
  });

  it("never uses the term 'zero-knowledge'", () => {
    render(<LocalAiGuide />);
    const everything =
      Object.values(readWholeGuide()).join(" ") + document.body.textContent;
    expect(everything.toLowerCase()).not.toContain("zero-knowledge");
    expect(everything.length).toBeGreaterThan(2000); // it really read all sections
  });
});

describe("Local AI questions", () => {
  it("live inside the guide, not as a separate FAQ section", () => {
    expect(faqSections.some((s) => /local ai/i.test(s.category))).toBe(false);

    render(<LocalAiGuide />);
    fireEvent.click(screen.getByText("Common questions"));
    for (const item of localAiFaq) {
      expect(screen.getByText(item.q)).toBeTruthy();
      expect(document.body.textContent).toContain(item.a);
    }
  });

  it("say it isn't available on phones or tablets", () => {
    const phone = localAiFaq.find((i) => i.q.includes("phone"));
    expect(phone?.a).toMatch(/^No\./);
    expect(phone?.a).toContain("Your notes still work on every device");

    render(<LocalAiGuide />);
    fireEvent.click(screen.getByText("What is this, and who sees my text?"));
    const text = document.body.textContent ?? "";
    expect(text).toContain("Where it works.");
    expect(text).toContain("isn't available on phones or tablets");
    expect(text).toContain("belong to each browser");
  });

  it("answer the questions people will ask", () => {
    expect(localAiFaq.map((i) => i.q)).toEqual(
      expect.arrayContaining([
        "Does BlackCloud see what I send to the AI?",
        "Who makes the AI? Does BlackCloud train it on my notes?",
        "Is the AI's writing encrypted when it's saved?",
        "Is my chat saved?",
        "Can the AI change my notes without asking?",
        "What if a note tries to give the AI instructions?",
      ]),
    );
  });

  it("say plainly that text reaches Ollama unencrypted", () => {
    const answer = localAiFaq.find((i) =>
      i.q.startsWith("Does BlackCloud see"),
    )!.a;
    expect(answer).toContain("isn't encrypted on the way");
    expect(answer).toContain("our servers");
  });

  it("say BlackCloud doesn't make or train the models", () => {
    const answer = localAiFaq.find((i) => i.q.startsWith("Who makes"))!.a;
    expect(answer).toContain("doesn't make or train any AI model");
    expect(answer).toContain("other companies");
    expect(answer).toContain("can be wrong");
  });

  it("don't use 'zero-knowledge' or overclaim", () => {
    for (const item of localAiFaq) {
      const text = `${item.q} ${item.a}`.toLowerCase();
      expect(text).not.toContain("zero-knowledge");
      expect(text).not.toMatch(
        /\b(100%|guarantee|completely secure|unhackable)\b/,
      );
    }
  });

  it("are pointed to from Privacy & Security", () => {
    const privacy = faqSections.find(
      (s) => s.category === "Privacy & Security",
    )!;
    const pointer = privacy.items.find((i) => i.q.startsWith("Can I use AI"));
    expect(pointer?.a).toContain("Use AI on your own computer");
  });
});

describe("SupportPage", () => {
  it("shows the guide above the FAQ", () => {
    render(<SupportPage />);
    const guide = screen.getByText(GUIDE_HEADING);
    const firstFaq = screen.getByText("Privacy & Security");
    expect(
      guide.compareDocumentPosition(firstFaq) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByText("Local AI (optional)")).toBeNull();
  });
});
