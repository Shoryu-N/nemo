import {describe, expect, it} from "vitest";
import {rankCandidatesByBm25} from
  "../../src/contextSelection/bm25";
import {
  defaultPrfParameters,
  extractExpansionTerms,
  rankCandidatesByPrf,
  selectFeedbackDocuments,
} from "../../src/contextSelection/prf";
import type {ContextCandidate} from
  "../../src/contextSelection/types";

function message(
  id: string,
  chronologicalIndex: number,
  text: string,
): ContextCandidate {
  return {
    id,
    chronologicalIndex,
    createdAtMillis: chronologicalIndex,
    senderId: "alice",
    senderName: "Alice",
    text,
  };
}

const bridgeCandidates = [
  message(
    "bridge",
    0,
    "car repair car repair automobile service invoice archive",
  ),
  message("target", 1, "automobile service invoice blue cabinet"),
  message("competitor", 2, "car repair appointment confirmed"),
  message("unrelated", 3, "garden watering completed"),
];

describe("pseudo-relevance feedback", () => {
  it("uses only the top-K positive initial candidates", () => {
    const initial = rankCandidatesByBm25(bridgeCandidates, ["car", "repair"]);
    const feedback = selectFeedbackDocuments(initial, 1);

    expect(feedback).toHaveLength(1);
    expect(feedback[0].candidate.id).toBe("bridge");
    expect(feedback.every(({score}) => score > 0)).toBe(true);
  });

  it("handles fewer than K positive candidates and zero matches", () => {
    const oneMatch = rankCandidatesByBm25(bridgeCandidates, ["appointment"]);
    const noMatches = rankCandidatesByBm25(bridgeCandidates, ["spaceship"]);

    expect(selectFeedbackDocuments(oneMatch, 3).map(
      ({candidate}) => candidate.id,
    )).toEqual(["competitor"]);
    expect(selectFeedbackDocuments(noMatches, 3)).toEqual([]);
  });

  it("extracts deterministic, filtered, unique expansion terms", () => {
    const feedback = rankCandidatesByBm25(
      bridgeCandidates,
      ["car", "repair"],
    ).slice(0, 1);
    const first = extractExpansionTerms(
      bridgeCandidates,
      feedback,
      ["car", "repair"],
      5,
    );
    const second = extractExpansionTerms(
      bridgeCandidates,
      feedback,
      ["car", "repair"],
      5,
    );

    expect(first).toEqual(second);
    expect(first.selectedTerms).toEqual(expect.arrayContaining([
      "automobile",
      "service",
      "invoice",
      "archive",
    ]));
    expect(first.selectedTerms).not.toContain("car");
    expect(first.selectedTerms).not.toContain("repair");
    expect(new Set(first.selectedTerms).size).toBe(first.selectedTerms.length);
    expect(first.selectedTerms).toHaveLength(4);
  });

  it("filters stopwords and favors rarer informative terms", () => {
    const corpus = [
      message("feedback", 0, "topic topic the rarecode common"),
      message("common-1", 1, "common memo"),
      message("common-2", 2, "common note"),
    ];
    const feedback = rankCandidatesByBm25(corpus, ["topic"]).slice(0, 1);
    const expansion = extractExpansionTerms(corpus, feedback, ["topic"], 5);
    const scores = new Map(expansion.candidateTerms.map(
      ({term, score}) => [term, score],
    ));

    expect(expansion.selectedTerms).not.toContain("the");
    expect(scores.get("rarecode")!).toBeGreaterThan(scores.get("common")!);
  });

  it("uses normalized TF, corpus IDF, and inverse feedback rank", () => {
    const corpus = [
      message("first", 0, "alpha alpha shared"),
      message("second", 1, "beta shared filler"),
      message("third", 2, "shared filler other"),
    ];
    const feedback = [
      {candidate: corpus[0], score: 2},
      {candidate: corpus[1], score: 1},
    ];
    const expansion = extractExpansionTerms(corpus, feedback, [], 5);
    const scores = new Map(expansion.candidateTerms.map(
      ({term, score}) => [term, score],
    ));
    const oneDocumentIdf = Math.log((corpus.length + 1) / (1 + 1)) + 1;

    expect(scores.get("alpha")).toBeCloseTo((2 / 3) * oneDocumentIdf);
    expect(scores.get("beta")).toBeCloseTo((1 / 2) * (1 / 3) *
      oneDocumentIdf);
    expect(scores.get("shared")).toBeCloseTo((1 / 3) +
      (1 / 2) * (1 / 3));
  });

  it("handles empty feedback text and Unicode without crashing", () => {
    const corpus = [
      message("empty", 0, "..."),
      message("unicode", 1, "整備 記録 café"),
    ];
    const feedback = [
      {candidate: corpus[0], score: 1},
      {candidate: corpus[1], score: 0.5},
    ];
    const expansion = extractExpansionTerms(corpus, feedback, [], 2);

    expect(expansion.selectedTerms).toHaveLength(2);
    expect(expansion.selectedTerms.every((term) => term.length > 0)).toBe(true);
  });

  it("keeps expansion within its configured limit", () => {
    const feedback = rankCandidatesByBm25(
      bridgeCandidates,
      ["car", "repair"],
    ).slice(0, 1);
    const expansion = extractExpansionTerms(
      bridgeCandidates,
      feedback,
      ["car", "repair"],
      2,
    );

    expect(expansion.selectedTerms).toHaveLength(2);
  });

  it("normalizes scores and recovers expansion-only matches", () => {
    const result = rankCandidatesByPrf(
      bridgeCandidates,
      ["car", "repair"],
    );
    const target = result.rankedCandidates.find(
      ({candidate}) => candidate.id === "target",
    )!;

    expect(Math.max(...result.rankedCandidates.map(
      ({normalizedOriginalScore}) => normalizedOriginalScore,
    ))).toBeCloseTo(1);
    expect(Math.max(...result.rankedCandidates.map(
      ({normalizedExpansionScore}) => normalizedExpansionScore,
    ))).toBeCloseTo(1);
    expect(target.originalBm25Score).toBe(0);
    expect(target.expansionBm25Score).toBeGreaterThan(0);
    expect(target.finalPrfScore).toBeGreaterThan(0);
  });

  it("makes beta zero reproduce Method A ranking", () => {
    const methodA = rankCandidatesByBm25(
      bridgeCandidates,
      ["car", "repair"],
    );
    const methodE = rankCandidatesByPrf(
      bridgeCandidates,
      ["car", "repair"],
      {...defaultPrfParameters, beta: 0},
    );

    expect(methodE.rankedCandidates.map(({candidate}) => candidate.id))
      .toEqual(methodA.map(({candidate}) => candidate.id));
  });

  it("makes empty expansion reproduce Method A ranking", () => {
    const methodA = rankCandidatesByBm25(
      bridgeCandidates,
      ["car", "repair"],
    );
    const methodE = rankCandidatesByPrf(
      bridgeCandidates,
      ["car", "repair"],
      {...defaultPrfParameters, expansionTermCount: 0},
    );

    expect(methodE.selectedExpansionTerms).toEqual([]);
    expect(methodE.expansionFallback).toBe("no_valid_expansion_terms");
    expect(methodE.rankedCandidates.map(({candidate}) => candidate.id))
      .toEqual(methodA.map(({candidate}) => candidate.id));
  });

  it("falls back when feedback contains no valid new terms", () => {
    const candidates = [
      message("first", 0, "car repair the"),
      message("second", 1, "car repair and"),
    ];
    const methodA = rankCandidatesByBm25(candidates, ["car", "repair"]);
    const methodE = rankCandidatesByPrf(candidates, ["car", "repair"]);

    expect(methodE.feedbackDocumentIds).toEqual(["first", "second"]);
    expect(methodE.selectedExpansionTerms).toEqual([]);
    expect(methodE.expansionFallback).toBe("no_valid_expansion_terms");
    expect(methodE.rankedCandidates.map(({candidate}) => candidate.id))
      .toEqual(methodA.map(({candidate}) => candidate.id));
  });

  it("handles zero score maxima and no initial match safely", () => {
    const result = rankCandidatesByPrf(bridgeCandidates, ["spaceship"]);

    expect(result.feedbackDocumentIds).toEqual([]);
    expect(result.selectedExpansionTerms).toEqual([]);
    expect(result.expansionFallback).toBe("no_positive_initial_match");
    expect(result.rankedCandidates.every((candidate) => (
      candidate.normalizedOriginalScore === 0 &&
      candidate.normalizedExpansionScore === 0 &&
      candidate.finalPrfScore === 0
    ))).toBe(true);
  });

  it("does not automatically outrank strong original relevance", () => {
    const result = rankCandidatesByPrf(
      bridgeCandidates,
      ["car", "repair"],
    );

    expect(result.rankedCandidates[0].candidate.id).toBe("bridge");
    expect(result.rankedCandidates.findIndex(
      ({candidate}) => candidate.id === "target",
    )).toBeGreaterThan(0);
  });

  it("is deterministic and falls back safely for invalid parameters", () => {
    const parameters = {
      feedbackDocumentCount: -1,
      expansionTermCount: Number.NaN,
      beta: 2,
    };
    const first = rankCandidatesByPrf(
      bridgeCandidates,
      ["car", "repair"],
      parameters,
    );
    const second = rankCandidatesByPrf(
      bridgeCandidates,
      ["car", "repair"],
      parameters,
    );

    expect(first).toEqual(second);
    expect(first.parameters).toEqual(defaultPrfParameters);
  });
});
