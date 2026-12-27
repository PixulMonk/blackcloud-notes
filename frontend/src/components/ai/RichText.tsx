import { memo, useMemo, type ReactNode } from "react";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";

import { editorExtensions } from "@/lib/editor/extensions";
import { parseModelMarkdown } from "@/lib/ai/markdown";

// Shows a model's Markdown reply as formatted text. The reply goes through
// the same allowlist as anything inserted into a note, so there are no
// images, embeds, scripts or unsafe links to render. Colours come from the
// active theme (see .ai-prose in index.css), not from prose-invert: only the
// default dark theme sets the .dark class, so the other dark themes would
// otherwise get Typography's light-mode grays.
function RichText({ markdown }: { markdown: string }) {
  const element = useMemo<ReactNode>(() => {
    try {
      const { blocks } = parseModelMarkdown(markdown);
      if (!blocks.length) return null;
      return renderToReactElement({
        extensions: editorExtensions,
        content: { type: "doc", content: blocks },
      });
    } catch {
      return null;
    }
  }, [markdown]);

  // If it can't be formatted, show the text as written.
  if (element === null) {
    return (
      <p className="whitespace-pre-wrap break-words text-sm">{markdown}</p>
    );
  }
  return (
    <div className="prose prose-sm ai-prose max-w-none break-words">
      {element}
    </div>
  );
}

export default memo(RichText);
