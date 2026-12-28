import { memo, useDeferredValue, useMemo, type ReactNode } from "react";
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
  // A streaming reply changes many times a second and is re-read as a whole
  // each time, so React may skip updates when formatting falls behind.
  const source = useDeferredValue(markdown);
  const element = useMemo<ReactNode>(() => {
    try {
      const { blocks } = parseModelMarkdown(source);
      if (!blocks.length) return null;
      return renderToReactElement({
        extensions: editorExtensions,
        content: { type: "doc", content: blocks },
      });
    } catch {
      return null;
    }
  }, [source]);

  // If it can't be formatted, show the text as written.
  if (element === null) {
    return <p className="whitespace-pre-wrap break-words text-sm">{source}</p>;
  }
  return (
    <div className="prose prose-sm ai-prose max-w-none break-words">
      {element}
    </div>
  );
}

export default memo(RichText);
