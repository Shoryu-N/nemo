# Capstone Project Specification

## 1. Document Purpose

This document defines the Capstone extension of the completed AI-Assisted Chat
Study Project. It is the primary specification for Capstone work alongside
`AGENTS.md`, `docs/PROJECT_SPEC.md`, and the recorded Phase 3 test cases.

The Study Project remains the behavioral and security baseline. A requirement in
this document takes precedence only where it explicitly extends or changes that
baseline.

## 2. Background and Problem Statement

The application is a small academic chat prototype built with React,
TypeScript, Vite, Firebase Anonymous Authentication, Cloud Firestore, Cloud
Functions for Firebase v2, and the OpenAI API. Users explicitly request an AI
summary, important-information extraction, and one editable suggested reply.

The Study Project sends the latest 20 valid messages to the AI provider. This
bounded window is simple and predictable, but information outside that window
cannot influence the result. The Capstone investigates whether explainable,
algorithm-based context selection can retrieve useful older messages without
using embedding services or another AI API.

Context selection and final language-model generation are separate stages.
Retrieving a message does not guarantee a better summary or reply, and lexical
selection can miss relevant messages that use different wording. Improvements
in information retention, summary quality, and reply relevance are hypotheses
that require experimental evidence.

## 3. Objectives and Research Questions

The Capstone will implement and compare:

1. **Baseline:** latest 20 valid messages.
2. **Method A:** BM25 lexical relevance selection.
3. **Method B:** BM25 plus recency scoring.
4. **Method C:** BM25 plus recency scoring and Maximal Marginal Relevance
   (MMR).
5. **Method D:** BM25 plus MMR, without recency scoring.
6. **Method E:** BM25 plus classical pseudo-relevance feedback (PRF).

Methods A-D form a controlled four-arm comparison. Separating Method B's
recency component from Methods C and D's diversity component allows the study
to attribute observed selection differences to recency, diversity, or their
combination instead of changing both factors in one comparison.

Method E is a separate classical, model-free query-expansion investigation. It
uses the strongest first-stage BM25 messages as pseudo-relevant feedback,
extracts document-weighted TF-IDF expansion terms, and performs a second BM25
ranking. It does not use recency or MMR.

Iteration 1 asks whether BM25-based selection can retrieve messages that are
lexically relevant to the current topic from a larger bounded history while
maintaining a context budget comparable to the baseline.

Iteration 1 does not claim that BM25 is semantically aware or that it improves
AI output quality.

Iteration 2 completed a literature review of BM25 extensions and alternatives
and produced the revised experimental design above. Iteration 3 implements
Methods B-E incrementally. Methods B-E are now implemented and enabled.

## 4. Preserved Study Project Baseline

The following behavior remains unchanged:

- One fixed room named `main`.
- Exactly two display identities, Alice and Bob.
- Firebase Anonymous Authentication.
- Text-only messages with existing validation and Security Rules.
- One callable `analyzeConversation` Cloud Function.
- Server-side-only OpenAI credentials.
- Exact application result shape: `summary`, `importantInformation`, and
  `suggestedReply`.
- Separate Alice/Bob drafts and AI-analysis state.
- Stale analysis invalidation when the conversation changes.
- Suggestions are advisory, editable, and never sent automatically.
- The user must explicitly click Send.

The Baseline strategy remains the latest 20 valid messages, in chronological
order, with no BM25 processing.

## 5. Iteration Status and Scope

### 5.1 Iteration 1 -- Completed

Iteration 1 added:

- An independently testable BM25 implementation in TypeScript.
- A backend strategy selector supporting `baseline` and `bm25`.
- A frontend selector for those two enabled strategies.
- A BM25 candidate pool containing at most the latest 100 valid messages.
- Privacy-safe measurements for selection behavior.
- Deterministic fictional fixtures and development/test diagnostics.
- Automated unit and integration coverage.
- A correction so the frontend displays the latest 100 messages in
  chronological order rather than the oldest 100.

### 5.2 Iteration 2 -- Completed

Iteration 2 reviewed alternatives and extensions to BM25 and revised the
research design to separate recency scoring from diversity-based selection.
It made no production context-selection strategy change.

### 5.3 Iteration 3 -- In Progress

Method B adds BM25 score normalization, exponential timestamp-based recency, a
recency-specific deterministic fixture, explainable local diagnostics, and
focused tests. Methods C and D add shared lexical TF-IDF cosine similarity, one
shared greedy MMR selector, an MMR-specific deterministic fixture, and
iterative fixture-only diagnostics. Method E adds deterministic two-stage BM25
PRF, a successful lexical-bridge fixture, an adverse query-drift fixture, and
stage-specific diagnostics. All four methods are implemented and exposed in
the backend and frontend.

Embeddings, external retrieval APIs, trained retrieval models, and persistent
long-term AI memory remain excluded.

## 6. Context-Selection Architecture

The callable processing flow is:

```text
authenticated callable request
  -> exact input validation
  -> bounded Firestore candidate retrieval
  -> pure context-selection module
  -> privacy-safe measurements
  -> existing AI provider
  -> existing structured-output validation
```

Firestore access, selection algorithms, AI-provider integration, and frontend
state remain separate. Pure selection modules accept already validated message
candidates and do not import Firebase or OpenAI code.

The callable request is:

```ts
{
  replyAs: "alice" | "bob";
  strategy:
    | "baseline"
    | "bm25"
    | "bm25_recency"
    | "bm25_recency_mmr"
    | "bm25_mmr"
    | "bm25_prf";
}
```

Both fields are required and unexpected fields are rejected. Unknown future
strategy names remain invalid. Ranking parameters are internal and are not
accepted from clients. The callable response retains the exact Study Project
result shape and does not expose selection diagnostics.

## 7. Candidate Retrieval

### 7.1 Baseline

The backend retrieves at most the latest 20 Firestore message documents for the
Baseline strategy. Valid messages are restored to chronological order and sent
without BM25 scoring.

### 7.2 BM25-Based Methods

The backend retrieves at most the latest 100 Firestore message documents for
Methods A-E. This is a bounded research window, not unbounded memory.
Invalid records, including records without a valid Firestore timestamp, are
excluded using backend validation.

Firestore results use creation time plus document ID for deterministic ordering
when timestamps are equal. Each valid candidate receives a stable chronological
ordinal before it enters the pure selector.

## 8. Method A: BM25 Specification

### 8.1 Retrieval Objective

The latest three valid messages form the lexical query and are reserved as
conversation anchors. This intentionally prioritizes older messages related to
the current topic. It may differ from preserving information that is globally
important to the whole conversation but unrelated to the latest wording.

### 8.2 Ranking Unit

Individual messages are ranked. This keeps Method A explainable and isolates the
effect of BM25. It can separate an older message from an adjacent question or
answer; that is a documented limitation for evaluation.

### 8.3 Normalization and Tokenization

Text is normalized with Unicode NFKC, converted to lowercase, and split into
Unicode letter/number sequences. Punctuation and whitespace are separators.
There is no stemming, stop-word list, embedding generation, or external API.

The approach is suitable for the existing fictional English-language test
scope. It is not a Japanese morphological analyzer and may tokenize languages
without whitespace poorly.

### 8.4 Scoring

Method A uses:

```text
IDF(t) = ln(1 + (N - df(t) + 0.5) / (df(t) + 0.5))

score(D,Q) = sum over unique query terms t of:
  IDF(t) *
  (tf(t,D) * (k1 + 1)) /
  (tf(t,D) + k1 * (1 - b + b * |D| / averageDocumentLength))
```

Iteration 1 parameters are `k1 = 1.2` and `b = 0.75`. These are fixed,
documented defaults rather than tuned experimental results.

### 8.5 Anchors and Selection Budget

The latest three messages are reserved before any older ranked message. They
are never removed to make room for an older candidate.

The selection has two limits:

- At most 20 messages.
- An approximate token budget equal to the estimated context tokens of the
  Baseline latest-20 window for the same candidate history.

The estimate uses the consistently formatted sender/message character count and
approximately four characters per token. It is explicitly an approximation,
not an exact OpenAI token count. Exact provider usage should be recorded during
formal evaluation when available.

After reserving anchors, older positive-scoring messages are considered in BM25
rank order and selected only if they fit the remaining estimated budget. A
ranked message that cannot fit is skipped; anchors remain selected. Remaining
space is backfilled with the most recent unselected messages that fit. This
backfill is an edge-case policy, not a recency component added to BM25 scores.

### 8.6 Edge Cases

- Empty history returns the existing deterministic empty-conversation result.
- Histories containing 20 or fewer valid messages retain all messages.
- An empty tokenized query falls back to the Baseline latest-20 selection.
- No positive BM25 match falls back to the Baseline latest-20 selection.
- Missing query terms contribute zero.
- Exact score ties use chronological ordinal and then message ID.
- The final selected set is restored to chronological order before AI use.

Method A remains BM25-only. Its scores, ranking behavior, and selection results
are not altered by enabling Method B.

## 9. Method B: BM25 Plus Recency Specification

### 9.1 Purpose

Method B tests whether an explicit recency signal helps prefer a newer relevant
revision over an older message with comparable lexical relevance. It does not
treat recency as relevance: a message must have a positive BM25 score before it
is eligible for combined-score selection.

### 9.2 Normalization and Recency

For eligible historical candidate `d`:

```text
normalizedBM25(d) = BM25(d) / maxBM25
recency(d) = 2 ^ (-ageDays(d) / halfLifeDays)
combinedScore(d) =
  alpha * normalizedBM25(d) + (1 - alpha) * recency(d)
```

`maxBM25` is the highest BM25 score among the historical candidates for the
current query. A zero maximum produces normalized scores of zero without
division by zero. `ageDays` is measured relative to the latest valid
conversation-message timestamp, not wall-clock time, so identical histories
produce identical results. Future-dated candidates are treated as age zero;
invalid timestamps or decay parameters contribute no recency score.

The provisional defaults are `alpha = 0.75` and `halfLifeDays = 7`. These are
configurable internal TypeScript parameters and experimental starting values,
not optimized or empirically validated values. They are not client inputs.

### 9.3 Selection Behavior

Method B uses Method A's latest-three query construction, 100-message candidate
bound, 20-message cap, estimated Baseline token budget, anchor reservation,
fallback/backfill policy, and chronological output restoration. Only positive
BM25 candidates are ranked by the combined score. Therefore a recent
lexically irrelevant message cannot displace a relevant ranked candidate solely
through recency. Exact ties use BM25 score, chronological ordinal, and message
ID for deterministic resolution.

## 10. Methods C and D: Shared MMR Specification

### 10.1 Dependency-Free Lexical Similarity

Methods C and D build TF-IDF vectors for the same complete set of eligible
historical candidate documents in each selection operation. They reuse Method
A's tokenizer and use sparse term-weight maps:

```text
TF(t, d) = count(t, d)
IDF(t) = ln((N + 1) / (DF(t) + 1)) + 1
TFIDF(t, d) = TF(t, d) * IDF(t)

cosine(a, b) = dot(a, b) / (norm(a) * norm(b))
```

`N` is the historical-candidate corpus size and `DF(t)` is the number of those
documents containing `t`. Corpus statistics, sparse vectors, and the symmetric
pairwise similarity matrix are computed once per selection operation where
practical. A zero-magnitude vector has similarity zero, and floating-point
results are clamped to `[0, 1]`. This is lexical similarity, not semantic
equivalence; no embedding model, external service, or retrieval dependency is
used.

### 10.2 Greedy MMR Selection

Both methods call the same iterative selector:

```text
MMR(d) = lambda * relevance(d)
  - (1 - lambda) * maxSimilarity(d, selectedHistorical)
```

The provisional default is `lambda = 0.7`. It is an internal typed parameter
for ablation tests, not a callable/frontend parameter, and is an experimental
starting value rather than an optimized result. Invalid internal lambda values
fall back safely to the default.

The selector begins with no selected historical message, so the first
redundancy penalty is zero. After every selection it recomputes each remaining
candidate's penalty against all previously selected historical messages and
uses the maximum pairwise similarity. A negative MMR score is still eligible:
selection is relative. Parent relevance order resolves exact score ties, and
duplicate message IDs cannot be selected.

The latest three query messages remain mandatory anchors, but do not enter the
similarity penalty. This prevents a historical message from being penalized
merely for sharing the current query terms. Only historical candidates with a
positive original BM25 score enter the primary MMR pool. The existing
20-message limit, Baseline-derived estimated token budget, oversized-candidate
handling, recent backfill, no-match fallback, and final chronological ordering
apply to both methods without strategy-specific exceptions.

### 10.3 Method C: BM25 + Recency + MMR

Method C passes Method B's unchanged combined score to MMR:

```text
relevanceC(d) = 0.75 * normalizedBM25(d) + 0.25 * recency(d)
MMR_C(d) = 0.7 * relevanceC(d)
  - 0.3 * maxSimilarity(d, selectedHistorical)
```

The BM25 defaults remain `k1 = 1.2`, `b = 0.75`; the recency half-life remains
seven days. No additional normalization is applied to Method B's combined
score.

### 10.4 Method D: BM25 + MMR Without Recency

Method D passes normalized BM25 to the same MMR selector:

```text
relevanceD(d) = BM25(d) / maxBM25
MMR_D(d) = 0.7 * relevanceD(d)
  - 0.3 * maxSimilarity(d, selectedHistorical)
```

Method D has no exponential decay, recency-weighted relevance, or implicit
timestamp bonus. It still shares the common latest-three anchors and recent
backfill policy; those bounded-context policies are not scoring signals.

## 11. Method E: BM25 Plus Pseudo-Relevance Feedback

### 11.1 Purpose and First Stage

Method E tests whether the conversation itself can supply lexical bridge terms
that recover an older relevant message with no direct overlap with the latest
three-message query. The original query, tokenizer, BM25 parameters, candidate
window, and latest-three anchors are exactly Method A's.

First-stage BM25 ranks all historical candidates using only the original query.
The first three positive-scoring candidates are treated as pseudo-relevant
feedback documents. A non-positive candidate never becomes a feedback document;
if fewer than three are positive, Method E uses only those available.

### 11.2 Expansion-Term Extraction

Expansion candidates are calculated across the selected feedback documents:

```text
TF(t, d) = count(t, d) / messageTokenCount(d)
IDF(t) = ln((N + 1) / (DF(t) + 1)) + 1
feedbackWeight(d) = 1 / firstStageRank(d)

expansionScore(t) = sum over feedback documents d of:
  feedbackWeight(d) * TF(t, d) * IDF(t)
```

`N` and `DF` use the complete historical-candidate corpus. Terms already in the
original query, common English stopwords, empty tokens, and one-character
tokens are excluded. Candidates are sorted by descending expansion score and
then lexicographically for deterministic ties. At most five unique expansion
terms are retained. This stopword list is intentionally small and local; term
selection is lexical and language-specific, not semantic or learned.

### 11.3 Second Stage and Eligibility

Method E scores each historical candidate twice: BM25 with the original query
and BM25 with only the selected expansion terms. Each score family is normalized
independently by its own maximum:

```text
finalScore(d) = 0.75 * normalizedOriginalBM25(d)
  + 0.25 * normalizedExpansionBM25(d)
```

The expansion weight `beta` is `0.25`; the original-query weight is `1 - beta`.
A candidate with zero original-query score but positive expansion-query score is
eligible, which is the intended lexical-bridge behavior. Final-score ties use
original BM25, chronological ordinal, and message ID. With `beta = 0`, ordering
and selection are exactly Method A.

Feedback count, expansion-term count, and beta are internal typed parameters,
not client inputs. Invalid internal values fall back to documented defaults.
No embedding, trained model, external retrieval service, recency score, or MMR
penalty is used.

### 11.4 Selection and Fallback Behavior

Method E reuses Method A's anchor reservation, 20-message cap,
Baseline-derived approximate token budget, oversized-candidate skipping,
recent backfill, final chronological ordering, and deterministic repeatability.
An empty original query or no positive first-stage match uses the existing
Baseline fallback. If feedback exists but produces no valid expansion term,
the expansion component is zero and the result is exactly Method A. An
expansion-only candidate remains subject to the same count and budget limits as
every other ranked candidate.

## 12. Frontend Strategy Behavior

The AI panel provides:

- `Baseline — Latest 20 Messages`
- `Method A — BM25`
- `Method B — BM25 + Recency`
- `Method C — BM25 + Recency + MMR`
- `Method D — BM25 + MMR`
- `Method E — BM25 + Pseudo-Relevance Feedback`

Baseline is the default. The selected strategy is included in every callable
request. Changing strategy clears displayed Alice and Bob analyses and errors
but does not clear either draft. Strategy changes are disabled while an
analysis request is active, and the existing request-version guard prevents an
invalidated result from appearing later.

Analysis and Use Reply continue to create no message. Only the existing Send
action writes a message.

## 13. Measurements and Diagnostic Visibility

Production structured logs may include only:

- strategy
- retrieved document count
- valid candidate count
- selected message count
- context-selection duration
- approximate selected-context tokens
- approximate Baseline-context tokens
- fallback category

Production logs must not contain raw message text, query terms, document IDs,
Firebase user IDs, credentials, or AI output.

Pure selector diagnostics are available only to tests and local development
fixtures. They expose fictional candidate IDs, BM25 scores, selected IDs, final
chronological IDs, budget skips, and fallback behavior. Recency diagnostics
also expose normalized BM25 score, age in days, recency score, combined score,
ranking position, and final inclusion. MMR diagnostics add the relevance input,
selection iteration, maximum similarity and responsible selected-message ID,
redundancy penalty, iteration-specific MMR score, MMR inclusion, and budget
skip. They are not returned by the callable or written to production logs.

Method E diagnostics additionally expose the original query terms, first-stage
ranking, selected feedback IDs, scored expansion-term candidates, selected
terms, the expanded-query representation, original and expansion BM25 scores,
both normalized components, final score, first- and second-stage ranks, final
inclusion, and expansion fallback. These details are fictional-fixture and
test-only data.

## 14. Testing and Acceptance Criteria

Automated tests cover tokenization, term frequency, IDF, document-length
normalization, relevance ranking, missing terms, empty queries, empty histories,
small candidate sets, deterministic ties, anchor preservation, budget behavior,
chronological restoration, Baseline preservation, callable validation, and
authentication.

Method B tests additionally cover exponential decay landmarks, invalid input,
BM25 normalization, combined ranking, deterministic ties, the positive-BM25
eligibility gate, alpha-one BM25 equivalence, anchors, budgets, chronological
output, callable validation, and frontend strategy availability.

Methods C and D add focused tests for the documented TF-IDF formula, cosine
symmetry and empty vectors, iterative greedy MMR, maximum-similarity penalties,
negative scores, duplicate IDs, deterministic ties, invalid lambda, count and
budget constraints, lambda-one parent-method equivalence, absence of a Method D
timestamp bonus, all anchors/fallbacks, strict callable validation, and all five
frontend options.

Method E tests additionally cover positive top-K feedback selection, fewer or
zero feedback documents, document-length-normalized TF, the specified IDF and
rank weighting, filtering and deterministic ties, separate score
normalization, expansion-only eligibility, beta-zero Method A equivalence,
empty expansion, no-initial-match fallback, count and token budgets, anchors,
chronology, repeatability, strict callable validation, and the sixth frontend
option.

A deterministic fictional fixture contains more than 20 messages. An important
older message outside the Baseline window shares lexical terms with the latest
three messages. The fixture must show that Baseline cannot select it while BM25
can, the anchors remain selected, final output is chronological, and repeated
runs agree.

A negative fixture contains conceptually related messages with no shared lexical
terms. It demonstrates that BM25 can miss relevant information because lexical
matching is not semantic similarity.

A separate deterministic recency fixture contains older and newer messages with
comparable lexical relevance, a revised fact, recent irrelevant messages, and
three anchors. It is a constructed functional test of expected ranking and
budget behavior, not evidence of general performance superiority.

The deterministic 36-message Orion Launch fixture defines eight reference
facts and explicit redundancy groups. It contains 12 repeated launch-date
confirmations, six repeated venue confirmations, complementary facts, old/new
revisions, three recent irrelevant messages, and three multi-fact anchors. Its
test assertions are based on the predefined annotations rather than inferred
from implementation output. The emulator-only `npm run seed:mmr` command is
deterministic, idempotent, loopback-restricted, production-credential guarded,
and refuses unrelated or conflicting room data.

The 29-message PRF Bridge fixture contains an older relevant invoice-location
fact with no original-query overlap and three first-stage car-repair feedback
messages that supply terms such as `automobile`, `service`, `invoice`, and
`archive`. Method A misses the old fact; Method E retrieves it through expansion.
The separate 29-message PRF Query Drift fixture intentionally places an
incidental Mercury-catalog topic in the strongest feedback documents. It tests
that PRF can amplify a misleading subtopic and reduce reference-fact coverage.
The existing lexical-mismatch fixture remains the no-positive-first-stage case,
where Method E must preserve Method A's fallback exactly. The emulator-only
`npm run seed:prf` command seeds the bridge fixture with the same deterministic,
idempotent, loopback-only, credential, unrelated-data, and conflict protections
as the other seeders.

The complete Study Project unit, Security Rules, integration, lint, and build
checks must continue to pass unless an assertion is intentionally updated for
the required callable contract.

## 15. Evaluation Methodology

Context selection will be evaluated separately from OpenAI generation using
fictional histories with reference relevant-message IDs and important-fact
annotations. Candidate datasets and budgets must be identical across compared
strategies where their definitions allow it.

Selection metrics may include precision, recall, F1, nDCG, and annotated-fact
retention at the 20-message budget. End-to-end evaluation will separately assess
summary factual coverage, important-information precision, suggested-reply
relevance, speaker perspective, hallucinations, latency, input/output tokens,
and estimated API cost.

The same OpenAI model, prompt, schema, and generation settings must be used
within an experimental comparison. Multiple generation runs may be required
because outputs can vary. Strategy labels should be hidden or randomized during
human review where practical.

No quality improvement will be claimed without measured evidence.

### 15.1 Current Constructed-Fixture Observations

For the Orion fixture, the estimated Baseline budget is 363 tokens. The
deterministic selector produced:

| Strategy | Messages | Est. tokens | Defined facts | Date repeats | Venue repeats | Mean pairwise lexical similarity |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 20 | 363 | 7 | 0 | 3 | 0.083 |
| Method A | 16 | 362 | 2 | 11 | 0 | 0.715 |
| Method B | 16 | 363 | 4 | 4 | 6 | 0.512 |
| Method C | 18 | 356 | 8 | 1 | 3 | 0.125 |
| Method D | 18 | 360 | 8 | 4 | 1 | 0.144 |
| Method E | 16 | 362 | 2 | 11 | 0 | 0.715 |

Defined-fact coverage counts unique predefined fact IDs among selected
historical messages. Redundancy counts are selected historical messages in the
fixture's named groups. Mean pairwise lexical similarity is the average TF-IDF
cosine over unordered selected-historical-message pairs. Lower similarity does
not itself demonstrate a better summary or reply.

On this constructed fixture, both MMR methods covered all eight defined facts
and reduced repeated evidence relative to Method A/B, but both also selected
the old Riverside and new Harbor venue revisions. This is a concrete temporal
consistency trade-off: diversity does not determine which statement is true or
current. Method E behaved like Method A on Orion because its selected expansion
terms did not bridge to additional reference facts. On the separate Aurora
recency fixture, Method A retained older Cedar Hall, Methods B and C retained
newer Harbor Hall, and Method D retained neither venue revision in the final
budget. Method D has no recency relevance component.
On the Projector Calibration fixture Methods A-E preserved the older projector
fact and all anchors. On the lexical-mismatch fixture Methods A-E all used the
no-positive-match fallback and still missed the synonym-only old fact.

The PRF Bridge fixture produced the following deterministic selection metrics:

| Strategy | Messages | Est. tokens | Relevant-message recall | Atomic-fact recall | Irrelevant selected |
| --- | ---: | ---: | ---: | ---: | ---: |
| Method A | 17 | 237 / 240 | 0.75 | 0 / 1 | 11 |
| Method E | 16 | 232 / 240 | 1.00 | 1 / 1 | 9 |

Method E selected the three predefined bridge messages as feedback and chose
`archive`, `automobile`, `invoice`, `service`, and `links` as expansion terms.
The old invoice-location target had zero original BM25, positive expansion BM25,
and was selected at second-stage rank four. This demonstrates the intended
mechanism on a constructed case; it is not evidence of general superiority.

The adverse PRF Query Drift fixture showed the opposite trade-off. Method A
selected no drift messages, retained 14 of 20 annotated relevant messages, and
covered 12 of 18 atomic facts. Method E expanded with `reviewed`, `catalog`,
`mercury`, `beside`, and `near`; it selected all six Mercury drift messages,
retained 7 of 20 relevant messages, and covered 5 of 18 atomic facts. PRF can
therefore amplify an incidental topic when its top-ranked documents are not
reliably relevant.

The earlier one-run manual recency comparison observed Baseline selecting
Harbor Hall in 3.85 seconds, Method A selecting Cedar Hall in 4.12 seconds, and
Method B selecting Harbor Hall in 3.99 seconds. Methods A/B both retained the
highly relevant 60-day-old message, selected 19 messages under the same
333-token estimate, kept all anchors, and excluded recent lexical irrelevance.
The preliminary manual constructed-case review found Method C complete and
temporally consistent on Orion, while Method D omitted the equipment-delivery
owner. These and the deterministic fixture results are preliminary observations,
not statistically validated performance or generated-output quality claims.
Method E was not live-called during implementation.

## 16. Technical Constraints and Limitations

- BM25 measures lexical relevance, not semantic similarity.
- Recency measures age, not truth, importance, or semantic relevance.
- TF-IDF cosine measures lexical similarity, not semantic equivalence.
- MMR diversity does not resolve contradiction or temporal truth.
- PRF assumes its strongest initial matches are relevant; misleading feedback
  can cause query drift and displace useful context.
- PRF expansion is lexical, uses a small English stopword list, and does not
  resolve synonymy when the original query has no positive match.
- The provisional alpha, half-life, lambda, feedback count, expansion-term
  count, and beta have not been optimized or validated.
- Synonyms and paraphrases can cause false negatives.
- Repeated terms and message length influence scores.
- Individual-message ranking can reduce conversational coherence.
- Current-topic retrieval can omit globally important but lexically unrelated
  information.
- The 100-message candidate bound can exclude older information.
- Character-based token estimates are approximate and language-dependent.
- Reading 100 candidates costs more than reading 20 candidates.
- The prototype and evaluation datasets remain small and fictional.
- The project is not production-ready and does not provide long-term AI memory.

## 17. Differences from the Original Study Project

Iteration 1 changes the callable input from `{ replyAs }` to the required
`{ replyAs, strategy }`, adds a larger bounded candidate read for BM25, adds a
frontend selector, introduces selection measurements and fixture-only
diagnostics, and corrects the frontend message window to the latest 100.

It does not change Firestore Security Rules, message writes, the AI output
contract, secret handling, supported users or rooms, or human control over
sending.

Iteration 3 adds `bm25_recency`, `bm25_recency_mmr`, and `bm25_mmr`; carries
valid message timestamps into the pure selector; and adds local-only recency
and iterative MMR diagnostics. It leaves the OpenAI model, prompt, structured
schema, and explicit user approval behavior unchanged.

Iteration 3 also adds `bm25_prf`, deterministic two-stage lexical expansion,
PRF diagnostics and fixtures, and a sixth selector option. It adds no external
service and does not change the OpenAI request or response contract.

## 18. Iterations and Milestones

### Iteration 1

**Completed:** Baseline, BM25, selector UI, validation, measurements,
deterministic fixtures, and regression testing.

### Iteration 2

**Completed:** literature review and revised controlled experimental design.

### Iteration 3

**In progress:** Methods B (BM25 + Recency), C (BM25 + Recency + MMR), D
(BM25 + MMR), and E (BM25 + PRF) are implemented, exposed, and automatically
verified. Method E remains part of Iteration 3; no Iteration 4 is introduced.

Deployment to Firebase Hosting or production Cloud Functions requires separate
explicit approval.
