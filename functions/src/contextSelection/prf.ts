import {
  normalizeBm25Scores,
  rankCandidatesByBm25,
  tokenize,
  type RankedCandidate,
} from "./bm25";
import type {
  ContextCandidate,
  PrfExpansionFallback,
} from "./types";

export const defaultPrfParameters = {
  feedbackDocumentCount: 3,
  expansionTermCount: 5,
  beta: 0.25,
} as const;

export type PrfParameters = {
  feedbackDocumentCount: number;
  expansionTermCount: number;
  beta: number;
};

export type PrfExpansionTerm = {
  term: string;
  score: number;
};

export type PrfRankedCandidate = {
  candidate: ContextCandidate;
  originalBm25Score: number;
  expansionBm25Score: number;
  normalizedOriginalScore: number;
  normalizedExpansionScore: number;
  finalPrfScore: number;
  firstStageRankingPosition: number;
  secondStageRankingPosition: number;
};

export type PrfRankingResult = {
  originalQueryTerms: string[];
  initialRankedCandidates: RankedCandidate[];
  feedbackDocumentIds: string[];
  candidateExpansionTerms: PrfExpansionTerm[];
  selectedExpansionTerms: string[];
  expandedQueryTerms: string[];
  rankedCandidates: PrfRankedCandidate[];
  expansionFallback: PrfExpansionFallback;
  parameters: PrfParameters;
};

const commonEnglishStopwords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "but", "by",
  "can", "could", "did", "do", "does", "for", "from", "had", "has",
  "have", "he", "her", "hers", "him", "his", "how", "i", "if", "in",
  "into", "is", "it", "its", "may", "me", "my", "no", "not", "of",
  "on", "or", "our", "ours", "please", "she", "should", "so", "than",
  "that", "the", "their", "theirs", "them", "then", "there", "these",
  "they", "this", "those", "to", "us", "was", "we", "were", "what",
  "when", "where", "which", "who", "why", "will", "with", "would",
  "you", "your", "yours",
]);

/**
 * Runs a deterministic, two-stage classical pseudo-relevance-feedback
 * experiment. Feedback documents are assumed relevant for expansion only;
 * they are not treated as ground-truth relevant.
 */
export function rankCandidatesByPrf(
  candidates: ContextCandidate[],
  originalQueryTerms: string[],
  parameters: PrfParameters = defaultPrfParameters,
): PrfRankingResult {
  const safeParameters = sanitizeParameters(parameters);
  const initialRankedCandidates = rankCandidatesByBm25(
    candidates,
    originalQueryTerms,
  );
  const feedbackDocuments = selectFeedbackDocuments(
    initialRankedCandidates,
    safeParameters.feedbackDocumentCount,
  );
  const expansion = extractExpansionTerms(
    candidates,
    feedbackDocuments,
    originalQueryTerms,
    safeParameters.expansionTermCount,
  );
  const expansionFallback = feedbackDocuments.length === 0 ?
    "no_positive_initial_match" :
    expansion.selectedTerms.length === 0 ?
      "no_valid_expansion_terms" : "none";
  const rankedCandidates = buildSecondStageRanking(
    candidates,
    initialRankedCandidates,
    expansion.selectedTerms,
    safeParameters.beta,
  );

  return {
    originalQueryTerms: [...originalQueryTerms],
    initialRankedCandidates,
    feedbackDocumentIds: feedbackDocuments.map(
      ({candidate}) => candidate.id,
    ),
    candidateExpansionTerms: expansion.candidateTerms,
    selectedExpansionTerms: expansion.selectedTerms,
    expandedQueryTerms: [
      ...originalQueryTerms,
      ...expansion.selectedTerms,
    ],
    rankedCandidates,
    expansionFallback,
    parameters: safeParameters,
  };
}

/** Selects at most K positive first-stage results as pseudo-relevant. */
export function selectFeedbackDocuments(
  initialRankedCandidates: RankedCandidate[],
  feedbackDocumentCount: number,
): RankedCandidate[] {
  const safeCount = sanitizeNonnegativeInteger(
    feedbackDocumentCount,
    defaultPrfParameters.feedbackDocumentCount,
  );

  return initialRankedCandidates
    .filter(({score}) => score > 0)
    .slice(0, safeCount);
}

/**
 * Scores feedback terms using rank-weighted TF-IDF. Normalized term frequency
 * is raw count divided by the feedback message's token count.
 */
export function extractExpansionTerms(
  corpus: ContextCandidate[],
  feedbackDocuments: RankedCandidate[],
  originalQueryTerms: string[],
  expansionTermCount: number,
): {candidateTerms: PrfExpansionTerm[]; selectedTerms: string[]} {
  const safeTermCount = sanitizeNonnegativeInteger(
    expansionTermCount,
    defaultPrfParameters.expansionTermCount,
  );
  const tokenizedCorpus = corpus.map(({id, text}) => ({
    id,
    tokens: tokenize(text),
  }));
  const corpusTokensById = new Map(
    tokenizedCorpus.map(({id, tokens}) => [id, tokens]),
  );
  const documentFrequencies = buildDocumentFrequencies(tokenizedCorpus);
  const originalTerms = new Set(originalQueryTerms);
  const termScores = new Map<string, number>();

  feedbackDocuments.forEach(({candidate}, index) => {
    const tokens = corpusTokensById.get(candidate.id) ?? [];

    if (tokens.length === 0) {
      return;
    }

    const rankWeight = 1 / (index + 1);
    const termFrequencies = countTerms(tokens);

    for (const [term, termFrequency] of termFrequencies) {
      if (!isValidExpansionTerm(term, originalTerms)) {
        continue;
      }

      const normalizedTermFrequency = termFrequency / tokens.length;
      const documentFrequency = documentFrequencies.get(term) ?? 0;
      const inverseDocumentFrequency = Math.log(
        (corpus.length + 1) / (documentFrequency + 1),
      ) + 1;
      const contribution = rankWeight * normalizedTermFrequency *
        inverseDocumentFrequency;

      termScores.set(term, (termScores.get(term) ?? 0) + contribution);
    }
  });

  const candidateTerms = [...termScores]
    .map(([term, score]) => ({term, score}))
    .sort(compareExpansionTerms);

  return {
    candidateTerms,
    selectedTerms: candidateTerms
      .slice(0, safeTermCount)
      .map(({term}) => term),
  };
}

function buildSecondStageRanking(
  candidates: ContextCandidate[],
  initialRankedCandidates: RankedCandidate[],
  expansionTerms: string[],
  beta: number,
): PrfRankedCandidate[] {
  const normalizedOriginal = normalizeBm25Scores(initialRankedCandidates);
  const expansionRankedCandidates = expansionTerms.length > 0 ?
    rankCandidatesByBm25(candidates, expansionTerms) :
    initialRankedCandidates.map(({candidate}) => ({candidate, score: 0}));
  const normalizedExpansion = normalizeBm25Scores(
    expansionRankedCandidates,
  );
  const originalById = new Map(normalizedOriginal.map((ranked, index) => [
    ranked.candidate.id,
    {...ranked, firstStageRankingPosition: index + 1},
  ]));
  const expansionById = new Map(normalizedExpansion.map((ranked) => [
    ranked.candidate.id,
    ranked,
  ]));

  return candidates
    .map((candidate) => {
      const original = originalById.get(candidate.id);
      const expansion = expansionById.get(candidate.id);
      const normalizedOriginalScore = original?.normalizedScore ?? 0;
      const normalizedExpansionScore = expansion?.normalizedScore ?? 0;

      return {
        candidate,
        originalBm25Score: original?.score ?? 0,
        expansionBm25Score: expansion?.score ?? 0,
        normalizedOriginalScore,
        normalizedExpansionScore,
        finalPrfScore: (1 - beta) * normalizedOriginalScore +
          beta * normalizedExpansionScore,
        firstStageRankingPosition:
          original?.firstStageRankingPosition ?? candidates.length,
        secondStageRankingPosition: 0,
      };
    })
    .sort(comparePrfCandidates)
    .map((rankedCandidate, index) => ({
      ...rankedCandidate,
      secondStageRankingPosition: index + 1,
    }));
}

function buildDocumentFrequencies(
  documents: {tokens: string[]}[],
): Map<string, number> {
  const frequencies = new Map<string, number>();

  for (const {tokens} of documents) {
    for (const term of new Set(tokens)) {
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    }
  }

  return frequencies;
}

function countTerms(tokens: string[]): Map<string, number> {
  const frequencies = new Map<string, number>();

  for (const term of tokens) {
    frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  }

  return frequencies;
}

function isValidExpansionTerm(
  term: string,
  originalQueryTerms: ReadonlySet<string>,
): boolean {
  return term.length > 1 &&
    !originalQueryTerms.has(term) &&
    !commonEnglishStopwords.has(term);
}

function compareExpansionTerms(
  left: PrfExpansionTerm,
  right: PrfExpansionTerm,
): number {
  if (right.score !== left.score) {
    return right.score - left.score;
  }

  return left.term.localeCompare(right.term);
}

function comparePrfCandidates(
  left: Omit<PrfRankedCandidate, "secondStageRankingPosition">,
  right: Omit<PrfRankedCandidate, "secondStageRankingPosition">,
): number {
  if (right.finalPrfScore !== left.finalPrfScore) {
    return right.finalPrfScore - left.finalPrfScore;
  }

  if (right.originalBm25Score !== left.originalBm25Score) {
    return right.originalBm25Score - left.originalBm25Score;
  }

  if (
    left.candidate.chronologicalIndex !==
    right.candidate.chronologicalIndex
  ) {
    return left.candidate.chronologicalIndex -
      right.candidate.chronologicalIndex;
  }

  return left.candidate.id.localeCompare(right.candidate.id);
}

function sanitizeParameters(parameters: PrfParameters): PrfParameters {
  return {
    feedbackDocumentCount: sanitizeNonnegativeInteger(
      parameters.feedbackDocumentCount,
      defaultPrfParameters.feedbackDocumentCount,
    ),
    expansionTermCount: sanitizeNonnegativeInteger(
      parameters.expansionTermCount,
      defaultPrfParameters.expansionTermCount,
    ),
    beta: Number.isFinite(parameters.beta) &&
      parameters.beta >= 0 && parameters.beta <= 1 ?
      parameters.beta : defaultPrfParameters.beta,
  };
}

function sanitizeNonnegativeInteger(value: number, fallback: number): number {
  return Number.isInteger(value) && value >= 0 ? value : fallback;
}
