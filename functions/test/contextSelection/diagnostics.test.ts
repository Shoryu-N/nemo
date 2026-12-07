import {describe, expect, it} from "vitest";
import {selectConversationContext} from "../../src/contextSelection/selector";
import {
  buildSimilarityMatrix,
  getSimilarity,
} from "../../src/contextSelection/similarity";
import type {
  ContextCandidate,
  ContextSelectionDiagnostics,
  ContextSelectionResult,
  ContextSelectionStrategy,
} from
  "../../src/contextSelection/types";
import {
  lexicalMatchFixture,
  lexicalMismatchFixture,
  mmrComparisonFixture,
  mmrFixtureMetadata,
  prfBridgeFixtureMetadata,
  prfBridgeTargetMessageId,
  prfComparisonFixture,
  prfDriftFixtureMetadata,
  prfQueryDriftFixture,
  recencyComparisonFixture,
} from "../fixtures/contextSelectionFixtures";

const showDiagnostics = process.env.SHOW_CONTEXT_DIAGNOSTICS === "true";

describe("fictional context-selection diagnostics", () => {
  it("exposes positive-fixture ranking and selection details", () => {
    const result = selectConversationContext(lexicalMatchFixture, "bm25");

    printDiagnostics("lexical-match", result.diagnostics);

    expect(result.diagnostics.candidateMessageIds)
      .toHaveLength(lexicalMatchFixture.length);
    expect(result.diagnostics.rankedCandidates.length).toBeGreaterThan(0);
    expect(result.diagnostics.selectedMessageIds)
      .toContain("older-projector-location");
  });

  it("exposes lexical-mismatch and fallback details", () => {
    const result = selectConversationContext(lexicalMismatchFixture, "bm25");

    printDiagnostics("lexical-mismatch", result.diagnostics);

    expect(result.diagnostics.rankedCandidates.find(
      ({messageId}) => messageId === "older-automobile-detail",
    )?.score).toBe(0);
  });

  it("exposes explainable Method A and Method B fixture diagnostics", () => {
    const methodA = selectConversationContext(
      recencyComparisonFixture,
      "bm25",
    );
    const methodB = selectConversationContext(
      recencyComparisonFixture,
      "bm25_recency",
    );

    printDiagnostics("recency-method-a", methodA.diagnostics);
    printDiagnostics("recency-method-b", methodB.diagnostics);

    expect(methodB.diagnostics.rankedCandidates).toHaveLength(21);
    expect(methodB.diagnostics.rankedCandidates.every((candidate) => (
      candidate.bm25Score !== undefined &&
      candidate.normalizedBm25Score !== undefined &&
      candidate.ageDays !== undefined &&
      candidate.recencyScore !== undefined &&
      candidate.combinedScore !== undefined &&
      candidate.rankingPosition !== undefined &&
      candidate.includedInFinalContext !== undefined
    ))).toBe(true);
  });

  it("compares all strategies on the fictional MMR fixture", () => {
    const strategies: ContextSelectionStrategy[] = [
      "baseline",
      "bm25",
      "bm25_recency",
      "bm25_recency_mmr",
      "bm25_mmr",
      "bm25_prf",
    ];
    const comparisons = strategies.map((strategy) => {
      const result = selectConversationContext(mmrComparisonFixture, strategy);

      return buildFixtureComparison(strategy, result);
    });

    if (showDiagnostics) {
      console.info(JSON.stringify({
        fixtureName: "mmr-launch-comparison",
        metricDefinitions: {
          distinctFactCoverage:
            "Unique predefined fact IDs in selected historical messages.",
          redundancyGroupCounts:
            "Selected historical messages per predefined fixture group.",
          meanPairwiseLexicalSimilarity:
            "Mean TF-IDF cosine similarity across unordered selected " +
            "historical-message pairs; lower does not imply better AI output.",
        },
        comparisons,
      }, null, 2));
    }

    const methodA = comparisons.find(({strategy}) => strategy === "bm25")!;
    const methodC = comparisons.find(
      ({strategy}) => strategy === "bm25_recency_mmr",
    )!;
    const methodD = comparisons.find(
      ({strategy}) => strategy === "bm25_mmr",
    )!;

    expect(methodC.distinctFactCoverage).toBe(8);
    expect(methodD.distinctFactCoverage).toBe(8);
    expect(methodC.redundancyGroupCounts.date_confirmation)
      .toBeLessThan(methodA.redundancyGroupCounts.date_confirmation);
    expect(methodC.meanPairwiseLexicalSimilarity)
      .toBeLessThan(methodA.meanPairwiseLexicalSimilarity);
    expect(methodD.meanPairwiseLexicalSimilarity)
      .toBeLessThan(methodA.meanPairwiseLexicalSimilarity);
  });

  it("compares all strategies across the regression fixtures", () => {
    const comparisons = [
      buildRegressionComparison("projector", lexicalMatchFixture),
      buildRegressionComparison("recency", recencyComparisonFixture),
      buildRegressionComparison("lexical-mismatch", lexicalMismatchFixture),
    ];

    if (showDiagnostics) {
      console.info(JSON.stringify({
        fixtureName: "cross-fixture-strategy-comparison",
        comparisons,
      }, null, 2));
    }

    const projector = comparisons[0].strategies;
    expect(projector.baseline.finalChronologicalMessageIds)
      .not.toContain("older-projector-location");
    for (const strategy of retrievalStrategies) {
      expect(projector[strategy].finalChronologicalMessageIds)
        .toContain("older-projector-location");
    }

    const mismatch = comparisons[2].strategies;
    for (const strategy of retrievalStrategies) {
      expect(mismatch[strategy].fallback).toBe("no_positive_match");
      expect(mismatch[strategy].finalChronologicalMessageIds)
        .not.toContain("older-automobile-detail");
    }
  });

  it.each([
    ["method-c", "bm25_recency_mmr"],
    ["method-d", "bm25_mmr"],
  ] as const)("exposes iterative MMR details for %s", (name, strategy) => {
    const result = selectConversationContext(mmrComparisonFixture, strategy);
    const eligibleDiagnostics = result.diagnostics.rankedCandidates.filter(
      ({bm25Score}) => (bm25Score ?? 0) > 0,
    );

    printDiagnostics(name, result.diagnostics);

    expect(eligibleDiagnostics.every((candidate) => (
      candidate.normalizedBm25Score !== undefined &&
      candidate.relevanceScore !== undefined &&
      candidate.mmrEvaluatedAfterIteration !== undefined &&
      candidate.maximumSimilarity !== undefined &&
      candidate.redundancyPenalty !== undefined &&
      candidate.mmrScore !== undefined &&
      candidate.includedByMmr !== undefined &&
      candidate.includedInFinalContext !== undefined
    ))).toBe(true);
    expect(eligibleDiagnostics.some(({mmrSelectionIteration}) => (
      mmrSelectionIteration !== undefined
    ))).toBe(true);
  });

  it("exposes both PRF stages and bridge/drift evaluation metrics", () => {
    const bridgeMethodA = selectConversationContext(
      prfComparisonFixture,
      "bm25",
    );
    const bridgeMethodE = selectConversationContext(
      prfComparisonFixture,
      "bm25_prf",
    );
    const driftMethodA = selectConversationContext(
      prfQueryDriftFixture,
      "bm25",
    );
    const driftMethodE = selectConversationContext(
      prfQueryDriftFixture,
      "bm25_prf",
    );
    const target = bridgeMethodE.diagnostics.rankedCandidates.find(
      ({messageId}) => messageId === prfBridgeTargetMessageId,
    );

    if (showDiagnostics) {
      console.info(JSON.stringify({
        fixtureName: "prf-method-a-vs-method-e",
        metricDefinitions: {
          relevantMessageRecall:
            "Selected annotated relevant historical messages divided by " +
            "all annotated relevant historical messages.",
          atomicFactRecall:
            "Unique selected atomic fact IDs divided by all fixture atomic " +
            "fact IDs; generated AI output is not used as ground truth.",
          irrelevantMessageInclusion:
            "Selected historical messages annotated irrelevant.",
          queryDrift:
            "Selected messages in the fixture's mercury_catalog group.",
        },
        bridge: {
          methodA: buildPrfFixtureComparison(
            bridgeMethodA,
            prfComparisonFixture,
            prfBridgeFixtureMetadata,
          ),
          methodE: buildPrfFixtureComparison(
            bridgeMethodE,
            prfComparisonFixture,
            prfBridgeFixtureMetadata,
          ),
          methodEDiagnostics: bridgeMethodE.diagnostics,
        },
        drift: {
          methodA: buildPrfFixtureComparison(
            driftMethodA,
            prfQueryDriftFixture,
            prfDriftFixtureMetadata,
          ),
          methodE: buildPrfFixtureComparison(
            driftMethodE,
            prfQueryDriftFixture,
            prfDriftFixtureMetadata,
          ),
          methodEDiagnostics: driftMethodE.diagnostics,
        },
      }, null, 2));
    }

    expect(bridgeMethodE.diagnostics.prf?.validFeedbackMessageCount).toBe(3);
    expect(target).toMatchObject({originalBm25Score: 0});
    expect(target?.finalPrfScore).toBeGreaterThan(0);
    expect(driftMethodE.diagnostics.prf?.selectedExpansionTerms)
      .toEqual(expect.arrayContaining(["catalog", "mercury"]));
  });
});

const allStrategies: ContextSelectionStrategy[] = [
  "baseline",
  "bm25",
  "bm25_recency",
  "bm25_recency_mmr",
  "bm25_mmr",
  "bm25_prf",
];
const retrievalStrategies = allStrategies.filter(
  (strategy): strategy is Exclude<ContextSelectionStrategy, "baseline"> =>
    strategy !== "baseline",
);

type FixtureMetadata = Map<string, {
  relevance?: string;
  atomicFactId?: string;
  driftGroup?: string;
}>;

function buildPrfFixtureComparison(
  result: ContextSelectionResult,
  fixture: ContextCandidate[],
  metadata: FixtureMetadata,
) {
  const anchorIds = new Set(fixture.slice(-3).map(({id}) => id));
  const selectedHistoricalIds = result.selectedMessages
    .filter(({id}) => !anchorIds.has(id))
    .map(({id}) => id);
  const relevantIds = [...metadata]
    .filter(([, value]) => value.relevance === "relevant")
    .map(([id]) => id);
  const selectedRelevantIds = relevantIds.filter((id) => (
    selectedHistoricalIds.includes(id)
  ));
  const allFactIds = new Set([...metadata.values()]
    .flatMap(({atomicFactId}) => atomicFactId ? [atomicFactId] : []));
  const selectedFactIds = new Set(selectedHistoricalIds.flatMap((id) => {
    const factId = metadata.get(id)?.atomicFactId;
    return factId ? [factId] : [];
  }));
  const irrelevantMessageIds = selectedHistoricalIds.filter((id) => (
    metadata.get(id)?.relevance === "irrelevant"
  ));
  const queryDriftMessageIds = selectedHistoricalIds.filter((id) => (
    metadata.get(id)?.driftGroup === "mercury_catalog"
  ));

  return {
    selectedMessageCount: result.selectedMessages.length,
    estimatedContextTokens: result.estimatedContextTokens,
    estimatedBaselineTokens: result.estimatedBaselineTokens,
    relevantMessageRecall: relevantIds.length > 0 ?
      selectedRelevantIds.length / relevantIds.length : 0,
    selectedRelevantIds,
    atomicFactRecall: allFactIds.size > 0 ?
      selectedFactIds.size / allFactIds.size : 0,
    selectedAtomicFactIds: [...selectedFactIds].sort(),
    irrelevantMessageInclusion: irrelevantMessageIds.length,
    irrelevantMessageIds,
    queryDriftMessageIds,
    selectedExpansionTerms: result.diagnostics.prf?.selectedExpansionTerms,
    finalChronologicalMessageIds:
      result.diagnostics.finalChronologicalMessageIds,
  };
}

function buildRegressionComparison(
  fixtureName: string,
  fixture: ContextCandidate[],
) {
  return {
    fixtureName,
    strategies: Object.fromEntries(allStrategies.map((strategy) => {
      const result = selectConversationContext(fixture, strategy);

      return [strategy, {
        selectedMessageCount: result.selectedMessages.length,
        estimatedContextTokens: result.estimatedContextTokens,
        estimatedBaselineTokens: result.estimatedBaselineTokens,
        fallback: result.diagnostics.fallback,
        finalChronologicalMessageIds:
          result.diagnostics.finalChronologicalMessageIds,
      }];
    })) as Record<ContextSelectionStrategy, {
      selectedMessageCount: number;
      estimatedContextTokens: number;
      estimatedBaselineTokens: number;
      fallback: ContextSelectionResult["diagnostics"]["fallback"];
      finalChronologicalMessageIds: string[];
    }>,
  };
}

function buildFixtureComparison(
  strategy: ContextSelectionStrategy,
  result: ContextSelectionResult,
) {
  const anchorIds = new Set(
    mmrComparisonFixture.slice(-3).map(({id}) => id),
  );
  const selectedHistorical = result.selectedMessages.filter(
    ({id}) => !anchorIds.has(id),
  );
  const factIds = new Set<string>();
  const redundancyGroupCounts: Record<string, number> = {};

  for (const {id} of selectedHistorical) {
    const metadata = mmrFixtureMetadata.get(id);

    if (metadata?.factId) {
      factIds.add(metadata.factId);
    }

    if (metadata?.redundancyGroup) {
      redundancyGroupCounts[metadata.redundancyGroup] =
        (redundancyGroupCounts[metadata.redundancyGroup] ?? 0) + 1;
    }
  }

  return {
    strategy,
    selectedMessageCount: result.selectedMessages.length,
    estimatedContextTokens: result.estimatedContextTokens,
    estimatedBaselineTokens: result.estimatedBaselineTokens,
    fallback: result.diagnostics.fallback,
    finalChronologicalMessageIds:
      result.diagnostics.finalChronologicalMessageIds,
    distinctFactCoverage: factIds.size,
    coveredFactIds: [...factIds].sort(),
    redundancyGroupCounts,
    meanPairwiseLexicalSimilarity: calculateMeanPairwiseSimilarity(
      mmrComparisonFixture.slice(0, -3),
      selectedHistorical,
    ),
  };
}

function calculateMeanPairwiseSimilarity(
  corpus: ContextCandidate[],
  selected: ContextCandidate[],
): number {
  if (selected.length < 2) {
    return 0;
  }

  const matrix = buildSimilarityMatrix(
    corpus.map(({id, text}) => ({id, text})),
  );
  let totalSimilarity = 0;
  let pairCount = 0;

  for (let left = 0; left < selected.length; left += 1) {
    for (let right = left + 1; right < selected.length; right += 1) {
      totalSimilarity += getSimilarity(
        matrix,
        selected[left].id,
        selected[right].id,
      );
      pairCount += 1;
    }
  }

  return pairCount > 0 ? totalSimilarity / pairCount : 0;
}

function printDiagnostics(
  fixtureName: string,
  diagnostics: ContextSelectionDiagnostics,
) {
  if (!showDiagnostics) {
    return;
  }

  console.info(JSON.stringify({fixtureName, ...diagnostics}, null, 2));
}
