// The model that turns text into vectors. Vectors from different models can't
// be compared, so changing this means re-embedding every note. The index
// fingerprint includes it, so a change here rebuilds automatically.
export const EMBED_MODEL = "nomic-embed-text";

// How `search_notes` decides which results to show. Measured on the eval
// fixtures (76 answerable and 10 unanswerable queries) with nomic-embed-text,
// so re-measure if the model, the chunking or the text format changes.
//
// If even the best note scores below this, nothing is relevant. Unrelated text
// scores about 0.35 to 0.55 here, but a high score does not prove the note has
// the answer, so this only catches clearly off-topic questions.
export const MIN_SCORE = 0.55;
// Show only notes within this distance of the best score. At 0.08 the model
// reads about 3 notes instead of 5, losing 2 of 89 relevant results.
export const SCORE_MARGIN = 0.08;
