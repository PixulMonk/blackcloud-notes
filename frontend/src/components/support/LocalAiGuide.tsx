import type { ReactNode } from "react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { describeDiagnosis } from "@/lib/ai/diagnosticCopy";
import type { DiagnoseStatus } from "@/lib/ai/provider/types";
import { localAiFaq } from "@/lib/support/localAiFaq";
import { useAppStoreActions } from "@/store/useAppStore";

const FALLBACK_ORIGIN = "https://app.blackcloudhq.com";

function Code({ children }: { children: string }) {
  return (
    <pre className="my-2 overflow-x-auto rounded-md border bg-muted/50 p-3 text-xs">
      <code>{children}</code>
    </pre>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="space-y-1">
      <p className="font-medium text-foreground">
        {n}. {title}
      </p>
      <div className="space-y-2">{children}</div>
    </li>
  );
}

// The problems the connection test can report, with what to do about each.
// The titles come from the same place the test gets them, so the guide and
// the app can't drift apart.
const TROUBLESHOOTING: Array<{
  status: Exclude<DiagnoseStatus, "ok">;
  fix: (origin: string) => ReactNode;
}> = [
  {
    status: "unreachable",
    fix: () => (
      <>
        Ollama isn't running, or it's on a different port. Start the Ollama app
        (or run <code>ollama serve</code>), then test again. To check it's up,
        open <code>http://localhost:11434</code> in a new tab. You should see
        "Ollama is running".
      </>
    ),
  },
  {
    status: "cors",
    fix: (origin) => (
      <>
        Ollama is up, but it hasn't been told to accept requests from this site.
        Add <code>{origin}</code> to <code>OLLAMA_ORIGINS</code> (step 3 above),
        restart Ollama completely, and test again. Changing the variable does
        nothing until Ollama restarts.
      </>
    ),
  },
  {
    status: "blocked_by_browser",
    fix: () => (
      <>
        Some browsers ask before a website can reach your own computer. Click
        the lock icon next to the address bar, find the setting for local
        network or device access, and allow it for this site. Privacy
        extensions, and Brave's Shields, can block it too. Try turning them off
        for this site. Safari has been stricter about this than other browsers;
        if it still fails after all of the above, try Chrome, Edge or Firefox.
      </>
    ),
  },
  {
    status: "blocked_by_csp",
    fix: () => (
      <>
        This site only lets your browser talk to Ollama on this computer, so the
        address has to be <code>localhost</code> or <code>127.0.0.1</code>.
        That's deliberate: it stops your notes being sent anywhere else by
        mistake. Ollama on another machine isn't supported here.
      </>
    ),
  },
  {
    status: "mixed_content",
    fix: () => (
      <>
        This page is secure (https) and the address is plain http on another
        machine, which browsers refuse. Use <code>http://localhost:11434</code>.
      </>
    ),
  },
  {
    status: "not_ollama",
    fix: () => (
      <>
        Something is listening on that address, but it isn't Ollama. Check the
        port. Ollama uses 11434 unless you changed it.
      </>
    ),
  },
  {
    status: "invalid_url",
    fix: () => (
      <>
        Include <code>http://</code> and the port, for example{" "}
        <code>http://localhost:11434</code>.
      </>
    ),
  },
];

export const GUIDE_HEADING = "Use AI on your own computer (optional)";

export default function LocalAiGuide() {
  const { openSettings } = useAppStoreActions();
  const origin =
    typeof window !== "undefined" && window.location.origin
      ? window.location.origin
      : FALLBACK_ORIGIN;

  return (
    <section aria-labelledby="local-ai-guide" className="mb-12">
      <h2
        id="local-ai-guide"
        className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground"
      >
        {GUIDE_HEADING}
      </h2>
      <p className="mb-2 text-sm text-muted-foreground">
        Summarize, rewrite and chat using an AI model that runs on your own
        computer, through a free program called Ollama. It's off until you turn
        it on.
      </p>

      <Accordion type="single" collapsible>
        <AccordionItem value="what">
          <AccordionTrigger className="text-left text-sm">
            What is this, and who sees my text?
          </AccordionTrigger>
          <AccordionContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              <a
                className="underline"
                href="https://ollama.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                Ollama
              </a>{" "}
              is a free program that runs AI models on your own machine. When
              you ask BlackCloud to summarize or rewrite something, or you chat,
              your browser sends the text you chose straight to Ollama.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                It goes to Ollama on your computer. It doesn't pass through
                BlackCloud's servers, and we never see it.
              </li>
              <li>
                It isn't encrypted on the way, because Ollama has to read it.
                Anything else on your computer that can watch Ollama's traffic
                or read its logs could see it too.
              </li>
              <li>
                Anything you accept into a note is encrypted before it's saved,
                like everything else you write.
              </li>
              <li>
                Chat isn't saved anywhere. It's cleared when you lock your
                vault, log out, or turn AI off.
              </li>
              <li>
                Models make mistakes. Read what they write before you accept it.
              </li>
            </ul>
            <p>
              <span className="font-medium text-foreground">
                Where it works.
              </span>{" "}
              On a computer that has Ollama installed, in a desktop browser on
              that same computer. It isn't available on phones or tablets. Your
              AI settings belong to each browser, so if you want it on another
              computer or browser, set it up there too.
            </p>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="setup">
          <AccordionTrigger className="text-left text-sm">
            Set it up
          </AccordionTrigger>
          <AccordionContent className="text-sm text-muted-foreground">
            <ol className="space-y-5">
              <Step n={1} title="Install Ollama">
                <p>
                  Download it from{" "}
                  <a
                    className="underline"
                    href="https://ollama.com/download"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    ollama.com/download
                  </a>{" "}
                  and run it. It works on macOS, Windows and Linux.
                </p>
              </Step>

              <Step n={2} title="Download a model">
                <p>
                  Open a terminal and pull one. This is a small one that runs on
                  most laptops:
                </p>
                <Code>ollama pull llama3.2</Code>
                <p>
                  Bigger models write better but need more memory and are
                  slower. Some models can look things up (your notes, or
                  BlackCloud's help pages) and others can only chat. If you want
                  lookups, pick a model that supports tools. BlackCloud shows a
                  "tools" label next to those in Settings. llama3.2 has it.
                </p>
                <p>
                  To search your notes by meaning and to look things up in the
                  help pages, BlackCloud also needs a small search model. It
                  doesn't chat, and it's a separate download:
                </p>
                <Code>ollama pull nomic-embed-text</Code>
                <p>
                  Without it, the assistant still works but only finds notes by
                  matching words.
                </p>
              </Step>

              <Step n={3} title="Let BlackCloud talk to Ollama">
                <p>
                  Browsers only let a website talk to Ollama if Ollama has been
                  told to allow it. Set <code>OLLAMA_ORIGINS</code> to this
                  site's address:
                </p>
                <Code>{origin}</Code>
                <p>
                  Use exactly that, without a trailing slash. Don't use{" "}
                  <code>*</code>: that would let any website you visit talk to
                  your Ollama. To allow more than one site, separate them with
                  commas.
                </p>

                <p className="font-medium text-foreground">macOS</p>
                <p>
                  In Terminal, then quit Ollama from the menu bar and open it
                  again:
                </p>
                <Code>{`launchctl setenv OLLAMA_ORIGINS "${origin}"`}</Code>

                <p className="font-medium text-foreground">Linux (systemd)</p>
                <p>
                  Run this, add the lines below in the editor that opens, and
                  save:
                </p>
                <Code>sudo systemctl edit ollama.service</Code>
                <Code>{`[Service]\nEnvironment="OLLAMA_ORIGINS=${origin}"`}</Code>
                <p>Then restart it:</p>
                <Code>
                  {
                    "sudo systemctl daemon-reload\nsudo systemctl restart ollama"
                  }
                </Code>

                <p className="font-medium text-foreground">Windows</p>
                <p>
                  Quit Ollama from the tray icon. Open the Start menu and search
                  for "Edit environment variables for your account". Add a new
                  variable named <code>OLLAMA_ORIGINS</code> with the address
                  above as its value, click OK, then start Ollama again.
                </p>

                <p className="font-medium text-foreground">
                  Running it yourself in a terminal
                </p>
                <Code>{`OLLAMA_ORIGINS="${origin}" ollama serve`}</Code>
              </Step>

              <Step n={4} title="Turn it on in BlackCloud">
                <p>
                  Open Settings, go to Advanced, switch AI on, and press Test
                  connection. If it works, pick your model.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openSettings("advanced")}
                >
                  Open Advanced settings
                </Button>
              </Step>
            </ol>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="using">
          <AccordionTrigger className="text-left text-sm">
            Using it
          </AccordionTrigger>
          <AccordionContent className="space-y-3 text-sm text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">
                Summarize and rewrite.
              </span>{" "}
              In a note, press the sparkle button in the toolbar. Select some
              text first to work on just that part; otherwise it uses the whole
              note. You'll see the result, with changes highlighted, and nothing
              is touched until you press Accept. Ctrl+Z (or Cmd+Z) undoes it
              afterwards.
            </p>
            <p>
              <span className="font-medium text-foreground">Chat.</span> Press
              the chat button at the top. You can include the open note or your
              selection if you want to ask about it.
            </p>
            <p>
              <span className="font-medium text-foreground">
                Searching and editing your notes.
              </span>{" "}
              If your model supports tools, chat can answer questions about
              BlackCloud from the help pages, even with the notes switch off. It
              doesn't read your notes for that. The same models can offer a
              switch to let the assistant search, read, edit and create notes.
              That switch is off until you turn it on. Every edit and every new
              note is shown to you first, and nothing is written until you
              approve it.
            </p>
            <p>
              Notes can contain text that tries to give the AI orders. That's
              why the assistant can never write on its own. Read what you're
              approving.
            </p>
            <p>
              If a note is too long for the model's context size, summaries are
              done in parts, and rewrites ask you to select less. You can raise
              the context size in Settings, at the cost of more memory.
            </p>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="questions">
          <AccordionTrigger className="text-left text-sm">
            Common questions
          </AccordionTrigger>
          <AccordionContent className="text-sm text-muted-foreground">
            <dl className="space-y-4">
              {localAiFaq.map((item) => (
                <div key={item.q}>
                  <dt className="font-medium text-foreground">{item.q}</dt>
                  <dd className="mt-1">{item.a}</dd>
                </div>
              ))}
            </dl>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="troubleshooting">
          <AccordionTrigger className="text-left text-sm">
            Troubleshooting
          </AccordionTrigger>
          <AccordionContent className="text-sm text-muted-foreground">
            <p className="mb-4">
              Press Test connection in Settings &gt; Advanced. It tells you
              which of these it is.
            </p>
            <dl className="space-y-4">
              {TROUBLESHOOTING.map(({ status, fix }) => (
                <div key={status}>
                  <dt className="font-medium text-foreground">
                    {describeDiagnosis({ status }).title}
                  </dt>
                  <dd className="mt-1">{fix(origin)}</dd>
                </div>
              ))}
              <div>
                <dt className="font-medium text-foreground">
                  Connected, but no models are installed
                </dt>
                <dd className="mt-1">
                  Download one with <code>ollama pull llama3.2</code>, then test
                  again. <code>ollama list</code> shows what you have.
                </dd>
              </div>
              <div>
                <dt className="font-medium text-foreground">
                  It's slow, or the answer is cut off
                </dt>
                <dd className="mt-1">
                  Smaller models are faster. If answers stop short or ignore the
                  start of a long note, raise the context size in Settings &gt;
                  Advanced, or select a smaller part of the note.
                </dd>
              </div>
            </dl>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
