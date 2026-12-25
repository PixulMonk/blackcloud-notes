function assertNonEmpty(relevantDocs: string[]): void {
  if (relevantDocs.length === 0) {
    throw new Error("relevantDocs must not be empty");
  }
}

export function recallAtk(
  k: number,
  relevantDocs: string[],
  retrievedDocs: string[],
): number {
  assertNonEmpty(relevantDocs);

  const topKDocs = retrievedDocs.slice(0, k);
  const hits = topKDocs.filter((doc) => relevantDocs.includes(doc));
  return hits.length / relevantDocs.length;
}

export function mrr(relevantDocs: string[], retrievedDocs: string[]): number {
  assertNonEmpty(relevantDocs);

  for (let i = 0; i < retrievedDocs.length; i++) {
    if (relevantDocs.includes(retrievedDocs[i])) {
      return 1 / (i + 1);
    }
  }
  return 0;
}

function dcg(relevances: number[], k: number): number {
  let sum = 0;
  for (let i = 0; i < Math.min(k, relevances.length); i++) {
    sum += relevances[i] / Math.log2(i + 2);
  }
  return sum;
}

// `relevant` maps note id -> grade (0-3), exactly as in queries.json.
export function ndcg(
  k: number,
  relevant: Record<string, number>,
  retrievedDocs: string[],
): number {
  // What the retriever actually returned, as grades. A doc with no label
  // is treated as not relevant (grade 0).
  const relevances = retrievedDocs.map((id) => relevant[id] ?? 0);

  // The best possible ordering comes from the labels, not from what was
  // retrieved: all the graded docs, highest grade first. dcg() cuts it at k.
  const idealRelevances = Object.values(relevant).sort((a, b) => b - a);
  const idealDcg = dcg(idealRelevances, k);
  if (idealDcg === 0) {
    throw new Error("relevant must contain at least one graded document");
  }

  return dcg(relevances, k) / idealDcg;
}

// Share of the query's keywords that appear in the retrieved notes' text.
export function keywordCoverage(
  keywords: string[],
  retrievedTexts: string[],
): number {
  if (keywords.length === 0) {
    throw new Error("keywords must not be empty");
  }

  // One lowercase string, so "appears in any retrieved text" is one includes().
  const haystack = retrievedTexts.join("\n").toLowerCase();
  const found = keywords.filter((keyword) =>
    haystack.includes(keyword.toLowerCase()),
  );
  return found.length / keywords.length;
}
