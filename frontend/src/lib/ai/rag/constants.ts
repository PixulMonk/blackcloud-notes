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

// The same two cutoffs for the Help & Support search. Stricter floor: the help
// pages are short and similar to each other, and a wrong hit (answering "how
// much does it cost?" with the security-audit entry) is worse than none. From
// the 34 help queries: at 0.65, 26 of 27 answerable questions are kept and 5
// of 7 unanswerable ones are rejected. Only 7 unanswerable queries, so
// re-measure when the FAQ changes or real questions are added.
export const HELP_MIN_SCORE = 0.65;
export const HELP_SCORE_MARGIN = 0.08;
