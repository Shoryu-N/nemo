import type {ContextCandidate} from "../../src/contextSelection/types";
import projectorCalibrationConversation from
  "./projectorCalibrationConversation.json";
import recencyComparisonConversation from
  "./recencyComparisonConversation.json";
import mmrLaunchConversation from "./mmrLaunchConversation.json";
import prfComparisonConversation from "./prfComparisonConversation.json";
import prfQueryDriftConversation from
  "./prfQueryDriftConversation.json";

function message(
  id: string,
  chronologicalIndex: number,
  text: string,
): ContextCandidate {
  const isAlice = chronologicalIndex % 2 === 0;

  return {
    id,
    chronologicalIndex,
    createdAtMillis: Date.UTC(2026, 0, 1 + chronologicalIndex),
    senderId: isAlice ? "alice" : "bob",
    senderName: isAlice ? "Alice" : "Bob",
    text,
  };
}

/**
 * The important second message sits outside the latest-20 Baseline window.
 * It shares multiple terms with the final three query messages.
 */
export const lexicalMatchFixture: ContextCandidate[] =
  projectorCalibrationConversation.map(({id, text}, index) => (
    message(id, index, text)
  ));

/**
 * The old message is conceptually related to the recent topic but deliberately
 * shares no lexical terms, demonstrating BM25's synonym limitation.
 */
export const lexicalMismatchFixture: ContextCandidate[] = [
  message(
    "older-automobile-detail",
    0,
    "Automobile maintenance quotation archived cabinet seven.",
  ),
  ...Array.from({length: 20}, (_, index) => message(
    `mismatch-neutral-${String(index + 1).padStart(2, "0")}`,
    index + 1,
    `Unrelated research memo ${index + 1}.`,
  )),
  message("mismatch-anchor-car", 21, "Please locate our car service price."),
  message(
    "mismatch-anchor-folder",
    22,
    "Which folder holds that vehicle expense?",
  ),
  message(
    "mismatch-anchor-deadline",
    23,
    "Can you find it before lunch?",
  ),
];

/**
 * Constructed functional fixture for comparing Method A and Method B. It is
 * not evidence that either method is generally superior.
 */
export const recencyComparisonFixture: ContextCandidate[] =
  recencyComparisonConversation.map((fixtureMessage, index) => ({
    id: fixtureMessage.id,
    chronologicalIndex: index,
    createdAtMillis: Date.parse(fixtureMessage.createdAt),
    senderId: fixtureMessage.senderId as "alice" | "bob",
    senderName: fixtureMessage.senderId === "alice" ? "Alice" : "Bob",
    text: fixtureMessage.text,
  }));

export const mmrComparisonFixture: ContextCandidate[] =
  mmrLaunchConversation.map((fixtureMessage, index) => ({
    id: fixtureMessage.id,
    chronologicalIndex: index,
    createdAtMillis: Date.parse(fixtureMessage.createdAt),
    senderId: fixtureMessage.senderId as "alice" | "bob",
    senderName: fixtureMessage.senderId === "alice" ? "Alice" : "Bob",
    text: fixtureMessage.text,
  }));

export const mmrExpectedFactIds = [
  "launch_date",
  "venue",
  "equipment_delivery",
  "technical_requirement",
  "responsible_team",
  "access_instruction",
  "backup_power",
  "safety_contact",
] as const;

export const mmrFixtureMetadata = new Map(
  mmrLaunchConversation.map(({id, factId, redundancyGroup}) => [id, {
    factId,
    redundancyGroup,
  }]),
);

function explicitFixtureMessage(
  fixtureMessage: {
    id: string;
    senderId: string;
    text: string;
    createdAt: string;
  },
  index: number,
): ContextCandidate {
  return {
    id: fixtureMessage.id,
    chronologicalIndex: index,
    createdAtMillis: Date.parse(fixtureMessage.createdAt),
    senderId: fixtureMessage.senderId as "alice" | "bob",
    senderName: fixtureMessage.senderId === "alice" ? "Alice" : "Bob",
    text: fixtureMessage.text,
  };
}

export const prfComparisonFixture: ContextCandidate[] =
  prfComparisonConversation.map(explicitFixtureMessage);

export const prfQueryDriftFixture: ContextCandidate[] =
  prfQueryDriftConversation.map(explicitFixtureMessage);

export const prfBridgeTargetMessageId = "prf-target-invoice-location";
export const prfBridgeAtomicFactIds = [
  "invoice_location_blue_archive_cabinet",
] as const;

export const prfBridgeFixtureMetadata = new Map(
  prfComparisonConversation.map(({id, relevance, atomicFactId, role}) => [
    id,
    {relevance, atomicFactId, role},
  ]),
);

export const prfDriftFixtureMetadata = new Map(
  prfQueryDriftConversation.map(({
    id,
    relevance,
    atomicFactId,
    driftGroup,
    role,
  }) => [id, {
    relevance,
    atomicFactId,
    driftGroup,
    role,
  }]),
);
