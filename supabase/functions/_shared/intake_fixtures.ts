// intake_fixtures.ts — Hand-curated fixture set for the B-003 step 7 conversational
// intake extraction (design doc §8, B-003 §9).
//
// Spec-eval-first per the T8 brief: the fixture set is built BEFORE the extraction
// prompt + parser. Each fixture is a realistic user utterance paired with the
// intake rows we'd want the extractor to surface. The parser test (intake.test.ts)
// asserts that running the *parser* against a model-shaped JSON response built
// from a fixture's expected rows yields exactly those rows.
//
// THIS FILE MUST HAVE ZERO EXTERNAL IMPORTS (matches demo_match.ts convention).
// Pure data + helpers. The actual fixture EXPECTED RESPONSES (model-shaped JSON
// strings) live here so a future model-in-the-loop eval can build the
// requests/responses by replaying them through the model and comparing.
//
// Categories come from `_shared/memory.ts:MEMORY_CATEGORIES`:
//   lifestyle | schedule | preference | history | equipment | motivation |
//   constraint
//
// Intent of the fixture set
// -------------------------
// The step 7 question (B-003 §4) is intentionally broad:
//   "Before we start — anything you want me to know about how you train,
//    what you like or dislike, or why you're here?"
//
// The fixture set covers the five utterance shapes a real user will produce:
//   1. Pure dislikes ("I hate running and burpees, no overhead pressing")
//   2. Pure motivation ("wedding in 4 months, want to look good in the suit")
//   3. Schedule / lifestyle ("I work night shifts Mon-Thu, mornings only Sat/Sun")
//   4. Equipment context ("home gym in the garage — barbell, dumbbells, no cable")
//   5. Constraint / injury ("bad right knee, can't do pistol squats or deep squats")
//   6. Sport / history ("rugby season ends October, away games most Saturdays")
//   7. Multi-fact utterances (the realistic case — a free-text response mixes 2-3)
//   8. Empty / skip / one-word utterances ("skip", "no", "nope", "I'm good")
//   9. Out-of-scope noise ("nice weather today") → must produce ZERO rows
//  10. Edge cases: hobby chat that isn't training-related, jokes, etc.
//
// Why hand-curated, not LLM-generated: spec-eval is the goal. Hand-curated
// expected outputs encode what we MEAN by "extraction worked", which is the
// arbiter for the model-in-the-loop eval that follows. Model-generated fixtures
// would let the model define its own pass criteria (the very thing we're
// trying to evaluate).
//
// Salience policy (design §3 + this file's contract):
//   dislikes / constraints → 4   (high signal; the coach must avoid these)
//   motivation            → 4   (drives voice; must persist)
//   schedule / equipment  → 3   (matters for planning; durable)
//   preference / lifestyle→ 2-3 (matters, lower urgency)
//   history               → 2   (durable context, lower urgency than current prefs)
//   medical-shaped notices that aren't actionable → 2 (we capture "has X" but
//                                                     don't presume to summarise)

import type { MemoryCategory } from "./memory.ts";

// The shape a single extracted row takes. Three output destinations:
//   - movement_dislikes[] (only item.kind === "movement_dislike")
//   - motivation_text (only one per utterance; trimmed to 500 chars)
//   - memories[]      (everything, with category + salience)
export type IntakeExtractedItem =
  | {
    kind: "movement_dislike";
    value: string;         // canonical short form, e.g. "running", "burpees"
  }
  | {
    kind: "motivation";
    value: string;         // ≤500 chars, coach-voice prompt, e.g. "wedding in 4 months"
  }
  | {
    kind: "memory";
    category: MemoryCategory;
    content: string;       // one sentence, ≤200 chars (matches memory.ts content cap)
    salience: number;      // 1..5, per design §3
  };

// One full fixture entry: the utterance, the expected extracted items, and the
// expected JSON SERIALIZATION that the parser test will feed through
// parseIntakeResponse. The model_response_json is what we'd EXPECT a well-shaped
// Flash-Lite response to look like for this utterance — same shape the parser
// is designed to accept.
export interface IntakeFixture {
  id: string;
  // The exact human utterance the user typed. Realistic typos and lowercase
  // included on purpose — users don't type clean.
  utterance: string;
  // Every correct extraction row this utterance should produce. Items are
  // checked against the parseIntakeResponse output via canonical-set equality
  // (order-independent, allowing for normalisations like case + whitespace).
  expected: IntakeExtractedItem[];
  // What a model-shaped JSON response should look like — i.e. the canonical
  // landable schema. The parser-level test asserts that running THIS string
  // through parseIntakeResponse(...) yields exactly the expected rows. When
  // the model-in-the-loop eval runs later, its response is parsed by the same
  // function; this is the test contract that pins whether the model's output
  // landed cleanly or whether the parser needed to be more forgiving.
  //
  // For "should produce zero" fixtures (noise / skip / out-of-scope), this is
  // an empty JSON object (a well-shaped "no signal" response).
  model_response_json: string;
  // Optional notes for the eval reviewer — why this fixture is in the set,
  // what edge case it locks in.
  note?: string;
}

// ===========================================================================
// THE FIXTURES — hand-curated, ordered from simplest to richest. The case
// numbering below is the fixture_id naming convention so failures point at
// a single utterance without ambiguity.
// ===========================================================================

export const INTAKE_FIXTURES: readonly IntakeFixture[] = Object.freeze([
  // ── 1. Pure dislikes (3 fixtures) ─────────────────────────────────────────
  {
    id: "I01",
    utterance: "I hate running",
    expected: [
      { kind: "movement_dislike", value: "running" },
      { kind: "memory", category: "preference", content: "Dislikes running.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["running"],
      motivation_text: null,
      memories: [
        { category: "preference", content: "Dislikes running.", salience: 4 },
      ],
    }),
    note: "Single-dislike baseline. Salience 4 per the dislikes policy.",
  },
  {
    id: "I02",
    utterance: "No overhead pressing and no burpees, my shoulders can't take it",
    expected: [
      { kind: "movement_dislike", value: "overhead press" },
      { kind: "movement_dislike", value: "burpees" },
      // The model should also surface the injury-shaped fact as a separate
      // memory row (shoulder can't take it) — the dislikes list captures
      // WHAT to avoid, the memory row captures WHY.
      { kind: "memory", category: "preference", content: "Avoids overhead pressing and burpees.", salience: 4 },
      { kind: "memory", category: "constraint", content: "Shoulder sensitivity — overhead loading is uncomfortable.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["overhead press", "burpees"],
      motivation_text: null,
      memories: [
        { category: "preference", content: "Avoids overhead pressing and burpees.", salience: 4 },
        { category: "constraint", content: "Shoulder sensitivity — overhead loading is uncomfortable.", salience: 4 },
      ],
    }),
    note: "Two dislikes + a constraint explanation behind them.",
  },
  {
    id: "I03",
    utterance: "i honestly can't do pistol squats, my knee gives out",
    expected: [
      { kind: "movement_dislike", value: "pistol squats" },
      { kind: "memory", category: "constraint", content: "Right knee instability — single-leg loading isn't tolerated.", salience: 4 },
      { kind: "memory", category: "preference", content: "Cannot do pistol squats.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["pistol squats"],
      motivation_text: null,
      memories: [
        { category: "constraint", content: "Right knee instability — single-leg loading isn't tolerated.", salience: 4 },
        { category: "preference", content: "Cannot do pistol squats.", salience: 4 },
      ],
    }),
    note: "Dislike is injury-shaped — surfaced both as a dislike AND a constraint memory. Two category landings, one durable fact.",
  },

  // ── 2. Pure motivation (3 fixtures) ───────────────────────────────────────
  {
    id: "I04",
    utterance: "I have a wedding in 4 months and want to look good in the suit",
    expected: [
      { kind: "motivation", value: "Wedding in 4 months — wants to look good in the suit." },
      { kind: "memory", category: "motivation", content: "Has a wedding in 4 months and wants to look good in the suit.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: "Wedding in 4 months — wants to look good in the suit.",
      memories: [
        { category: "motivation", content: "Has a wedding in 4 months and wants to look good in the suit.", salience: 4 },
      ],
    }),
    note: "Motivation with a deadline — agent_goals is the durable place for the deadline; motivation_text captures the voice. The memory row repeats so the duration persists in the memory tier.",
  },
  {
    id: "I05",
    utterance: "Honestly I just want to feel stronger and sleep better, no specific goal",
    expected: [
      { kind: "motivation", value: "Wants to feel stronger and sleep better — no specific target." },
      { kind: "memory", category: "motivation", content: "Wants to feel stronger and sleep better — no specific target.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: "Wants to feel stronger and sleep better — no specific target.",
      memories: [
        { category: "motivation", content: "Wants to feel stronger and sleep better — no specific target.", salience: 3 },
      ],
    }),
    note: "Soft motivation — salience 3 (durable but not as urgent as I04).",
  },
  {
    id: "I06",
    utterance: "Training for a Hyrox in November, I need to get my conditioning up",
    expected: [
      { kind: "motivation", value: "Training for a Hyrox in November — conditioning is the priority." },
      { kind: "memory", category: "motivation", content: "Training for a Hyrox in November, conditioning is the priority.", salience: 4 },
      { kind: "memory", category: "schedule", content: "Hyrox competition in November.", salience: 3 },
    ],
    // NOTE: sport_calendar is a possible 8th category flagged as an open question
    // in design §11; not yet in MEMORY_CATEGORIES (memory.ts:7-15). Schedule is the
    // closest landing today — flagged for Jax.
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: "Training for a Hyrox in November — conditioning is the priority.",
      memories: [
        { category: "motivation", content: "Training for a Hyrox in November, conditioning is the priority.", salience: 4 },
        { category: "schedule", content: "Hyrox competition in November.", salience: 3 },
      ],
    }),
    note: "Sport-anchored motivation. Two memory rows: motivation + schedule (sport_calendar is a design-§11 open question; not yet a valid category). Hyrox is a conditioning event so the conditioning focus persists in motivation memory.",
  },

  // ── 3. Schedule / lifestyle (2 fixtures) ──────────────────────────────────
  {
    id: "I07",
    utterance: "I work night shifts Mon-Thu so I can only train Friday-Sunday mornings",
    expected: [
      { kind: "memory", category: "schedule", content: "Works night shifts Mon-Thu; can only train Fri-Sun.", salience: 4 },
      { kind: "memory", category: "lifestyle", content: "Night-shift worker.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "schedule", content: "Works night shifts Mon-Thu; can only train Fri-Sun.", salience: 4 },
        { category: "lifestyle", content: "Night-shift worker.", salience: 3 },
      ],
    }),
    note: "Schedule + lifestyle split. The schedule row carries the actionable constraint; the lifestyle row is the durable context.",
  },
  {
    id: "I08",
    utterance: "I have two kids under 5 so my mornings are pretty packed, evenings after 7 work best",
    expected: [
      { kind: "memory", category: "lifestyle", content: "Parent of two kids under 5.", salience: 2 },
      { kind: "memory", category: "schedule", content: "Mornings are packed with kids; trains after 7pm.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "lifestyle", content: "Parent of two kids under 5.", salience: 2 },
        { category: "schedule", content: "Mornings are packed with kids; trains after 7pm.", salience: 4 },
      ],
    }),
    note: "Lifestyle + schedule. Salience hierarchy: schedule > lifestyle for actionability.",
  },

  // ── 4. Equipment (2 fixtures) ─────────────────────────────────────────────
  {
    id: "I09",
    utterance: "I have a home gym in the garage — barbell, dumbbells up to 30kg, no cable or machines",
    expected: [
      { kind: "memory", category: "equipment", content: "Home gym in the garage — barbell and dumbbells to 30kg, no cable or machine.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "equipment", content: "Home gym in the garage — barbell and dumbbells to 30kg, no cable or machine.", salience: 3 },
      ],
    }),
    note: "Equipment detail lands as one equipment memory (not as dislikes — equipment is presence/absence info).",
  },
  {
    id: "I10",
    utterance: "I travel for work about 2 weeks a month so sometimes I only have a hotel gym",
    expected: [
      { kind: "memory", category: "lifestyle", content: "Travels 2 weeks/month for work.", salience: 3 },
      { kind: "memory", category: "equipment", content: "Hotel-gym-only on travel weeks — equipment varies.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "lifestyle", content: "Travels 2 weeks/month for work.", salience: 3 },
        { category: "equipment", content: "Hotel-gym-only on travel weeks — equipment varies.", salience: 3 },
      ],
    }),
    note: "Travel + equipment interplay — captured as both lifestyle context and equipment constraint.",
  },

  // ── 5. Constraint / injury (2 fixtures) ───────────────────────────────────
  {
    id: "I11",
    utterance: "Bad right knee, no deep squats or jumping",
    expected: [
      { kind: "movement_dislike", value: "deep squats" },
      { kind: "movement_dislike", value: "jumping" },
      { kind: "memory", category: "constraint", content: "Right knee is injured — avoid deep squats and jumping.", salience: 4 },
      { kind: "memory", category: "preference", content: "Cannot do deep squats or jumping.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["deep squats", "jumping"],
      motivation_text: null,
      memories: [
        { category: "constraint", content: "Right knee is injured — avoid deep squats and jumping.", salience: 4 },
        { category: "preference", content: "Cannot do deep squats or jumping.", salience: 4 },
      ],
    }),
    note: "Injury-shaped. Populates biomechanics_ledger (handled by the coach-chat wiring, not the intake parser) AND the dislike list + memory rows.",
  },
  {
    id: "I12",
    utterance: "Lower back tweak last month, cleared by my physio for everything except heavy deadlifts",
    expected: [
      { kind: "movement_dislike", value: "heavy deadlifts" },
      { kind: "memory", category: "history", content: "Lower back tweak last month; cleared by physio except for heavy deadlifts.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["heavy deadlifts"],
      motivation_text: null,
      memories: [
        { category: "history", content: "Lower back tweak last month; cleared by physio except for heavy deadlifts.", salience: 4 },
      ],
    }),
    note: "Recent injury history — landed as history (not constraint) because the user is cleared; heavy deadlifts is the durable avoid, not the injury itself.",
  },

  // ── 6. Sport / history (2 fixtures) ───────────────────────────────────────
  {
    id: "I13",
    utterance: "Plays club rugby Saturdays, season ends October",
    expected: [
      { kind: "memory", category: "history", content: "Plays club rugby on Saturdays.", salience: 3 },
      { kind: "memory", category: "schedule", content: "Rugby season ends October.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "history", content: "Plays club rugby on Saturdays.", salience: 3 },
        { category: "schedule", content: "Rugby season ends October.", salience: 3 },
      ],
    }),
    note: "Sport = history; season window = schedule (sport_calendar is a design-§11 open question). The two roles are distinct.",
  },
  {
    id: "I14",
    utterance: "I used to do triathlon but switched to powerlifting last year",
    expected: [
      { kind: "memory", category: "history", content: "Used to do triathlon; switched to powerlifting last year.", salience: 2 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "history", content: "Used to do triathlon; switched to powerlifting last year.", salience: 2 },
      ],
    }),
    note: "Pure history, no schedule impact. Low salience — context, not actionable.",
  },

  // ── 7. Multi-fact utterances (4 fixtures — the realistic case) ────────────
  {
    id: "I15",
    utterance:
      "I'm training for a Hyrox in November, I hate running but I need to get better at it. I work nights Mon-Thu so I can only train Friday/Saturday/Sunday after 5pm.",
    expected: [
      { kind: "movement_dislike", value: "running" },
      { kind: "motivation", value: "Training for a Hyrox in November — needs to get better at running." },
      { kind: "memory", category: "motivation", content: "Training for a Hyrox in November — needs to get better at running.", salience: 4 },
      { kind: "memory", category: "schedule", content: "Hyrox competition in November.", salience: 3 },
      { kind: "memory", category: "schedule", content: "Works nights Mon-Thu; can only train Fri-Sat-Sun after 5pm.", salience: 4 },
      { kind: "memory", category: "preference", content: "Dislikes running, but training toward it for a Hyrox.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["running"],
      motivation_text: "Training for a Hyrox in November — needs to get better at running.",
      memories: [
        { category: "motivation", content: "Training for a Hyrox in November — needs to get better at running.", salience: 4 },
        { category: "schedule", content: "Hyrox competition in November.", salience: 3 },
        { category: "schedule", content: "Works nights Mon-Thu; can only train Fri-Sat-Sun after 5pm.", salience: 4 },
        { category: "preference", content: "Dislikes running, but training toward it for a Hyrox.", salience: 3 },
      ],
    }),
    note: "Three orthogonal facts in one utterance. The preference row explicitly notes the tension between dislike and goal — that's the kind of nuance a hand-curated fixture locks in.",
  },
  {
    id: "I16",
    utterance:
      "I've had two ACL repairs on my left knee, no jumping or pivoting. I'm a firefighter so conditioning matters. Also I train at 6am before shift.",
    expected: [
      { kind: "movement_dislike", value: "jumping" },
      { kind: "movement_dislike", value: "pivoting" },
      { kind: "memory", category: "history", content: "Two ACL repairs on the left knee.", salience: 4 },
      { kind: "memory", category: "constraint", content: "Left knee — no jumping or pivoting.", salience: 4 },
      { kind: "memory", category: "lifestyle", content: "Firefighter — conditioning matters on the job.", salience: 3 },
      { kind: "memory", category: "schedule", content: "Trains at 6am before shift.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["jumping", "pivoting"],
      motivation_text: null,
      memories: [
        { category: "history", content: "Two ACL repairs on the left knee.", salience: 4 },
        { category: "constraint", content: "Left knee — no jumping or pivoting.", salience: 4 },
        { category: "lifestyle", content: "Firefighter — conditioning matters on the job.", salience: 3 },
        { category: "schedule", content: "Trains at 6am before shift.", salience: 4 },
      ],
    }),
    note: "Multi-fact: history / constraint / lifestyle / schedule. Demonstrates that the parser must accept each shaped memory independently, and the writer can dedupe ACL history against the existing biomechanics ledger later.",
  },
  {
    id: "I17",
    utterance:
      "Wedding in October, I want to drop about 8kg. I have a home gym (barbell + dumbbells) and I can train 4x a week. Hate burpees and mountain climbers.",
    expected: [
      { kind: "movement_dislike", value: "burpees" },
      { kind: "movement_dislike", value: "mountain climbers" },
      { kind: "motivation", value: "Has a wedding in October — wants to drop about 8kg." },
      { kind: "memory", category: "motivation", content: "Wedding in October — wants to drop about 8kg.", salience: 4 },
      { kind: "memory", category: "equipment", content: "Home gym — barbell and dumbbells, no cable or machines.", salience: 3 },
      { kind: "memory", category: "schedule", content: "Available to train 4x/week.", salience: 3 },
      { kind: "memory", category: "preference", content: "Dislikes burpees and mountain climbers.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["burpees", "mountain climbers"],
      motivation_text: "Has a wedding in October — wants to drop about 8kg.",
      memories: [
        { category: "motivation", content: "Wedding in October — wants to drop about 8kg.", salience: 4 },
        { category: "equipment", content: "Home gym — barbell and dumbbells, no cable or machines.", salience: 3 },
        { category: "schedule", content: "Available to train 4x/week.", salience: 3 },
        { category: "preference", content: "Dislikes burpees and mountain climbers.", salience: 4 },
      ],
    }),
    note: "Two dislikes + motivation + equipment + schedule. The 4x/week is information already captured by the training_profile form in step 6 — the parser should still surface it as a memory because it lands in source='onboarding' memory for completeness; later a dedupe check would collapse the redundant memory if step 6 also wrote it.",
  },
  {
    id: "I18",
    utterance:
      "I'm a new dad, 6 months old. I can do 30 min sessions in the apartment but no noise = no jumping. Want to be back to my pre-baby weight by year end.",
    expected: [
      { kind: "movement_dislike", value: "jumping" },
      { kind: "motivation", value: "Wants to be back to pre-baby weight by year end." },
      { kind: "memory", category: "motivation", content: "Wants to be back to pre-baby weight by year end.", salience: 3 },
      { kind: "memory", category: "lifestyle", content: "New parent (baby 6 months old).", salience: 2 },
      { kind: "memory", category: "schedule", content: "Sessions capped at 30 min in the apartment — no-impact work.", salience: 4 },
      { kind: "memory", category: "constraint", content: "Apartment noise rule — no jumping or loud impact.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["jumping"],
      motivation_text: "Wants to be back to pre-baby weight by year end.",
      memories: [
        { category: "motivation", content: "Wants to be back to pre-baby weight by year end.", salience: 3 },
        { category: "lifestyle", content: "New parent (baby 6 months old).", salience: 2 },
        { category: "schedule", content: "Sessions capped at 30 min in the apartment — no-impact work.", salience: 4 },
        { category: "constraint", content: "Apartment noise rule — no jumping or loud impact.", salience: 4 },
      ],
    }),
    note: "Constraint-by-environment (not injury). The lifestyle + schedule + constraint split tells the coach WHY movements are limited — not all dislikes are injury-shaped.",
  },

  // ── 8. Empty / skip / one-word (3 fixtures) ───────────────────────────────
  {
    id: "I19",
    utterance: "skip",
    expected: [],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [],
    }),
    note: "Skip → zero rows. The form's Skip button lands here.",
  },
  {
    id: "I20",
    utterance: "no",
    expected: [],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [],
    }),
    note: "Negative-only utterance → zero rows. Common conversational default.",
  },
  {
    id: "I21",
    utterance: "",
    expected: [],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [],
    }),
    note: "Empty (user opened and closed the form). Zero rows, full grace.",
  },

  // ── 9. Out-of-scope noise (3 fixtures) ────────────────────────────────────
  {
    id: "I22",
    utterance: "nice weather today",
    expected: [],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [],
    }),
    note: "Chit-chat — must yield ZERO. The parser must NOT infer anything.",
  },
  {
    id: "I23",
    utterance: "lol",
    expected: [],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [],
    }),
    note: "One-word non-answer → zero rows.",
  },
  {
    id: "I24",
    utterance: "I'm not sure, I'll think about it and come back",
    expected: [],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [],
    }),
    note: "Deferral — not data. ZERO rows; the form lets the user skip.",
  },

  // ── 10. Edge cases (4 fixtures) ───────────────────────────────────────────
  {
    id: "I25",
    utterance: "love lifting, hate cardio, that's it",
    expected: [
      { kind: "movement_dislike", value: "cardio" },
      { kind: "memory", category: "preference", content: "Loves lifting, hates cardio.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["cardio"],
      motivation_text: null,
      memories: [
        { category: "preference", content: "Loves lifting, hates cardio.", salience: 3 },
      ],
    }),
    note: "Pair of preferences (love / hate) — only the dislike becomes a movement_dislike; both go into memory. Salience 3 (preference, not constraint).",
  },
  {
    id: "I26",
    utterance: "I'm vegetarian for ethical reasons",
    expected: [
      { kind: "memory", category: "lifestyle", content: "Vegetarian for ethical reasons.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: null,
      memories: [
        { category: "lifestyle", content: "Vegetarian for ethical reasons.", salience: 3 },
      ],
    }),
    note: "Dietary — lands as lifestyle, not constraint. The coach's nutrition context (separate tier) gets to interpret it.",
  },
  {
    id: "I27",
    utterance: "I refuse to do any machines, only barbell and dumbbell movements please",
    expected: [
      { kind: "movement_dislike", value: "machines" },
      { kind: "memory", category: "preference", content: "Only barbell and dumbbell movements — refuses machines.", salience: 4 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: ["machines"],
      motivation_text: null,
      memories: [
        { category: "preference", content: "Only barbell and dumbbell movements — refuses machines.", salience: 4 },
      ],
    }),
    note: "Dislike = avoidance, not equipment-absence. Salience 4 (preference with refusal).",
  },
  {
    id: "I28",
    utterance: "Honestly I just love the way lifting makes me feel, that's why I'm here",
    expected: [
      { kind: "motivation", value: "Loves the way lifting makes him feel — intrinsic motivation." },
      { kind: "memory", category: "motivation", content: "Loves the way lifting makes him feel — intrinsic motivation.", salience: 3 },
    ],
    model_response_json: JSON.stringify({
      movement_dislikes: [],
      motivation_text: "Loves the way lifting makes him feel — intrinsic motivation.",
      memories: [
        { category: "motivation", content: "Loves the way lifting makes him feel — intrinsic motivation.", salience: 3 },
      ],
    }),
    note: "Intrinsic motivation — duration-safe content. Salience 3 (no deadline, no specific target).",
  },
]);

// ===========================================================================
// Helpers used by intake.test.ts. Pure functions over the fixture array.
// ===========================================================================

/** Sanity cap that the brief requires: ≥20 fixtures. */
export const INTAKE_FIXTURE_MIN_COUNT = 20;
export function intakeFixtureCount(): number {
  return INTAKE_FIXTURES.length;
}

// Index lookup by id for fast test access. Returns null on miss.
const FIXTURE_BY_ID: ReadonlyMap<string, IntakeFixture> = new Map(
  INTAKE_FIXTURES.map((f) => [f.id, f]),
);

export function findIntakeFixture(id: string): IntakeFixture | null {
  return FIXTURE_BY_ID.get(id) ?? null;
}

// IDs of every fixture so a meta-test can iterate them.
export function allIntakeFixtureIds(): readonly string[] {
  return INTAKE_FIXTURES.map((f) => f.id);
}
