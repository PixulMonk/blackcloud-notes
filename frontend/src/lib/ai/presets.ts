// Plain data only: this file is imported by the editor toolbar, so it must
// stay tiny and free of dependencies.
export type ActionKind = "summarize" | "rewrite";

export type PresetId =
  | "summarize"
  | "improve"
  | "shorter"
  | "longer"
  | "grammar"
  | "formal"
  | "casual"
  | "custom";

export interface Preset {
  id: PresetId;
  kind: ActionKind;
  label: string;
  instruction: string;
}

export const PRESETS: Preset[] = [
  {
    id: "summarize",
    kind: "summarize",
    label: "Summarize",
    instruction:
      "Summarize the note. Capture the key points, decisions and action items in short paragraphs or a bullet list. Don't add anything that isn't in the note.",
  },
  {
    id: "improve",
    kind: "rewrite",
    label: "Improve clarity",
    instruction:
      "Rewrite the text to be clearer and flow better. Keep the meaning, tone and structure (headings, lists, links). Don't add new facts.",
  },
  {
    id: "shorter",
    kind: "rewrite",
    label: "Make shorter",
    instruction:
      "Rewrite the text to be shorter while keeping every important point. Keep the structure and tone.",
  },
  {
    id: "longer",
    kind: "rewrite",
    label: "Make longer",
    instruction:
      "Expand the text with a little more detail and explanation. Keep the structure and tone. Don't invent facts that aren't implied.",
  },
  {
    id: "grammar",
    kind: "rewrite",
    label: "Fix spelling & grammar",
    instruction:
      "Fix spelling, grammar and punctuation only. Don't change wording, style or structure beyond that.",
  },
  {
    id: "formal",
    kind: "rewrite",
    label: "More formal",
    instruction:
      "Rewrite the text in a more formal, professional tone. Keep the meaning and structure.",
  },
  {
    id: "casual",
    kind: "rewrite",
    label: "More casual",
    instruction:
      "Rewrite the text in a more relaxed, conversational tone. Keep the meaning and structure.",
  },
];

export const CUSTOM_PRESET_ID: PresetId = "custom";
export const MAX_CUSTOM_INSTRUCTION = 1000;

export const getPreset = (id: PresetId): Preset | undefined =>
  PRESETS.find((p) => p.id === id);
