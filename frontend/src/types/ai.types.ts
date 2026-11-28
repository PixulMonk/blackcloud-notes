export interface AiSettings {
  enabled: boolean;
  endpoint: string;
  model: string;
  numCtx: number;
  // When on, the assistant has to ask before reading a note you didn't select.
  askBeforeRead: boolean;
  // The plain-language notice about where text goes has been shown.
  disclosureAccepted: boolean;
}

export interface AiSettingsActions {
  update: (patch: Partial<AiSettings>) => void;
}
