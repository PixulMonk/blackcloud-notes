// The model that turns text into vectors. Vectors from different models can't
// be compared, so changing this means re-embedding every note. The index
// fingerprint includes it, so a change here rebuilds automatically.
export const EMBED_MODEL = "nomic-embed-text";
