// Cleans a document that came from a language model before it can touch the
// editor. The model's output is untrusted: it may have been steered by text
// inside a note ("prompt injection"), so the allowlist below is the real
// safety net, not the prompt.
//
// What it blocks, and why:
//  - Remote images. The browser loads them as soon as they render, which would
//    send whatever the model put in the URL to a stranger's server.
//  - Embeds, unknown nodes, and any styling the model could use to disguise
//    content (textStyle, alignment, line height).
//  - Links that aren't http(s) (javascript:, data:, file:, ...).
//  - Runaway output (node count, depth, and text length are capped).
import type { JSONContent } from "@tiptap/core";

export interface SanitizeReport {
  removedImages: number;
  removedLinks: number;
  removedOther: number;
  truncated: boolean;
}

export interface SanitizeResult {
  // Block-level nodes, ready to insert. May be empty.
  blocks: JSONContent[];
  report: SanitizeReport;
}

export interface SanitizeLimits {
  maxNodes: number;
  maxDepth: number;
  maxChars: number;
}

export const DEFAULT_LIMITS: SanitizeLimits = {
  maxNodes: 20_000,
  maxDepth: 12,
  maxChars: 200_000,
};

const ALLOWED_MARKS = new Set([
  "bold",
  "italic",
  "strike",
  "code",
  "underline",
  "highlight",
  "subscript",
  "superscript",
]);

const LIST_ITEM_CHILDREN = new Set([
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "taskList",
  "blockquote",
  "codeBlock",
]);

const BLOCK_CHILDREN = new Set([
  ...LIST_ITEM_CHILDREN,
  "horizontalRule",
  "table",
  "image",
]);

// Which children each container accepts. Anything else is dropped so the
// result always fits the editor's schema.
const CHILDREN: Record<string, ReadonlySet<string>> = {
  doc: BLOCK_CHILDREN,
  blockquote: BLOCK_CHILDREN,
  bulletList: new Set(["listItem"]),
  orderedList: new Set(["listItem"]),
  listItem: LIST_ITEM_CHILDREN,
  taskList: new Set(["taskItem"]),
  taskItem: LIST_ITEM_CHILDREN,
  table: new Set(["tableRow"]),
  tableRow: new Set(["tableCell", "tableHeader"]),
  tableCell: BLOCK_CHILDREN,
  tableHeader: BLOCK_CHILDREN,
};

// Containers that must hold at least one block to be valid.
const NEEDS_CONTENT = new Set([
  "listItem",
  "taskItem",
  "tableCell",
  "tableHeader",
  "bulletList",
  "orderedList",
  "taskList",
  "table",
  "tableRow",
  "blockquote",
]);

const DATA_IMAGE =
  /^data:image\/(?:png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const CODE_LANGUAGE = /^[\w+#.-]{1,30}$/;

export function safeLinkHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

const clampInt = (value: unknown, min: number, max: number): number | null => {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n)) return null;
  return Math.min(Math.max(n, min), max);
};

const optionalString = (value: unknown, max = 300): string | undefined =>
  typeof value === "string" && value ? value.slice(0, max) : undefined;

export function sanitizeDoc(
  input: JSONContent,
  limits: SanitizeLimits = DEFAULT_LIMITS,
): SanitizeResult {
  const report: SanitizeReport = {
    removedImages: 0,
    removedLinks: 0,
    removedOther: 0,
    truncated: false,
  };
  let nodes = 0;
  let chars = 0;

  const cleanMarks = (marks: JSONContent["marks"]): JSONContent["marks"] => {
    if (!Array.isArray(marks)) return undefined;
    const seen = new Set<string>();
    const out: NonNullable<JSONContent["marks"]> = [];
    for (const mark of marks) {
      const type = mark?.type;
      if (typeof type !== "string" || seen.has(type)) continue;
      if (type === "link") {
        const href = safeLinkHref(mark.attrs?.href);
        if (!href) {
          report.removedLinks++;
          continue;
        }
        seen.add(type);
        out.push({ type: "link", attrs: { href } });
      } else if (ALLOWED_MARKS.has(type)) {
        seen.add(type);
        out.push({ type });
      }
      // Anything else (textStyle, ...) is silently dropped: it's styling.
    }
    return out.length ? out : undefined;
  };

  const cleanText = (node: JSONContent): JSONContent[] => {
    if (typeof node.text !== "string" || !node.text) return [];
    const room = limits.maxChars - chars;
    if (room <= 0) {
      report.truncated = true;
      return [];
    }
    let text = node.text;
    if (text.length > room) {
      text = text.slice(0, room);
      report.truncated = true;
    }
    chars += text.length;
    const marks = cleanMarks(node.marks);
    return [marks ? { type: "text", text, marks } : { type: "text", text }];
  };

  const cleanChildren = (
    parentType: string,
    children: JSONContent[] | undefined,
    depth: number,
  ): JSONContent[] =>
    (children ?? []).flatMap((child) => cleanNode(child, depth, parentType));

  const cleanNode = (
    node: JSONContent,
    depth: number,
    parentType: string,
  ): JSONContent[] => {
    if (!node || typeof node.type !== "string") {
      report.removedOther++;
      return [];
    }
    if (depth > limits.maxDepth || ++nodes > limits.maxNodes) {
      report.truncated = true;
      return [];
    }

    const { type } = node;
    const inline = parentType === "paragraph" || parentType === "heading";

    if (type === "text") return cleanText(node);

    if (type === "hardBreak") return inline ? [{ type }] : [];

    if (type === "image") {
      const src = node.attrs?.src;
      if (typeof src === "string" && DATA_IMAGE.test(src) && !inline) {
        return [
          {
            type,
            attrs: {
              src,
              alt: optionalString(node.attrs?.alt),
              title: optionalString(node.attrs?.title),
            },
          },
        ];
      }
      report.removedImages++;
      return [];
    }

    if (type === "horizontalRule") return [{ type }];

    if (type === "paragraph" || type === "heading") {
      const content = cleanChildren(type, node.content, depth + 1).filter(
        (c) => c.type === "text" || c.type === "hardBreak",
      );
      if (type === "paragraph") {
        // Empty paragraphs only appear when something was stripped.
        return content.length ? [{ type, content }] : [];
      }
      if (!content.length) return [];
      const level = clampInt(node.attrs?.level, 1, 6) ?? 1;
      return [{ type, attrs: { level }, content }];
    }

    if (type === "codeBlock") {
      const text = (node.content ?? [])
        .map((c) => (typeof c.text === "string" ? c.text : ""))
        .join("");
      const [textNode] = cleanText({ type: "text", text });
      const language =
        typeof node.attrs?.language === "string" &&
        CODE_LANGUAGE.test(node.attrs.language)
          ? node.attrs.language
          : null;
      return [
        {
          type,
          attrs: { language },
          ...(textNode ? { content: [textNode] } : {}),
        },
      ];
    }

    const allowedChildren = CHILDREN[type];
    if (allowedChildren) {
      const content = cleanChildren(type, node.content, depth + 1).filter(
        (child) => {
          const ok = allowedChildren.has(child.type ?? "");
          if (!ok) report.removedOther++;
          return ok;
        },
      );

      if (!content.length) {
        // A list item or cell with nothing left still needs a body.
        if (type === "listItem" || type === "taskItem") {
          return [
            {
              type,
              ...itemAttrs(type, node),
              content: [{ type: "paragraph" }],
            },
          ];
        }
        if (type === "tableCell" || type === "tableHeader") {
          return [
            { type, ...cellAttrs(node), content: [{ type: "paragraph" }] },
          ];
        }
        if (NEEDS_CONTENT.has(type)) return [];
      }

      if (type === "orderedList") {
        const start = clampInt(node.attrs?.start, 1, 1_000_000);
        return [{ type, attrs: { start: start ?? 1 }, content }];
      }
      if (type === "listItem" || type === "taskItem") {
        return [{ type, ...itemAttrs(type, node), content }];
      }
      if (type === "tableCell" || type === "tableHeader") {
        return [{ type, ...cellAttrs(node), content }];
      }
      return [{ type, content }];
    }

    // Unknown node (embeds, custom blocks, ...). Keep any plain text inside it
    // but drop the node itself.
    report.removedOther++;
    return node.content
      ? cleanChildren(parentType, node.content, depth + 1)
      : [];
  };

  const itemAttrs = (type: string, node: JSONContent) =>
    type === "taskItem"
      ? { attrs: { checked: node.attrs?.checked === true } }
      : {};

  const cellAttrs = (node: JSONContent) => {
    const colspan = clampInt(node.attrs?.colspan, 1, 20);
    const rowspan = clampInt(node.attrs?.rowspan, 1, 20);
    return colspan || rowspan
      ? { attrs: { colspan: colspan ?? 1, rowspan: rowspan ?? 1 } }
      : {};
  };

  const root =
    input?.type === "doc" ? input.content : input ? [input] : undefined;
  const blocks = cleanChildren("doc", root, 0).filter((child) => {
    const ok = BLOCK_CHILDREN.has(child.type ?? "");
    if (!ok) report.removedOther++;
    return ok;
  });

  return { blocks, report };
}

export const hasRemovals = (report: SanitizeReport): boolean =>
  report.removedImages + report.removedLinks + report.removedOther > 0 ||
  report.truncated;
