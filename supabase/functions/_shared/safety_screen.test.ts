// Unit tests for the deterministic condition safety screen (safety_screen.ts).
//
// Live-fire origin (2026-07-14): a 3.5-month-postpartum tester with diastasis
// recti (severity 'note' in biomechanics_ledger) received a STANDARD PLANK and
// KETTLEBELL SWINGS. These tests pin the deterministic floor that prevents it.
//
// Pure offline test — zero imports in the module under test.
// Run: deno test --no-config supabase/functions/_shared/safety_screen.test.ts

import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  detectConditions,
  screenCard,
  screenExercises,
  type LedgerRowForScreen,
  type ScreenCondition,
} from "./safety_screen.ts";

const conds = (...c: ScreenCondition[]) => new Set<ScreenCondition>(c);
const ex = (...names: string[]) => names.map((name) => ({ name }));
const removedNames = (r: { name: string }[]) => r.map((x) => x.name);

// ── detectConditions ──────────────────────────────────────────────────────────

Deno.test("safety_screen.detectConditions - diastasis at severity 'note' detects postpartum_core (live-fire row)", () => {
  const rows: LedgerRowForScreen[] = [{
    body_part: "Core",
    description: "Diastasis recti, 3.5 months postpartum",
    severity: "note",
    status: "active",
  }];
  const c = detectConditions(rows);
  assert(c.has("postpartum_core"));
  assertEquals(c.size, 1);
});

Deno.test("safety_screen.detectConditions - pelvic floor / c-section / prolapse / post-partum variants all detect", () => {
  for (const desc of ["pelvic floor weakness", "recovering from c-section", "C section 8 weeks ago", "mild prolapse", "post-partum return to training", "caesarean delivery"]) {
    const c = detectConditions([{ description: desc, status: "active" }]);
    assert(c.has("postpartum_core"), `expected postpartum_core for "${desc}"`);
  }
});

Deno.test("safety_screen.detectConditions - pregnancy detects, and postpartum text does NOT set pregnancy", () => {
  const preg = detectConditions([{ description: "pregnant, second trimester", status: "active" }]);
  assert(preg.has("pregnancy"));
  const pp = detectConditions([{ description: "postpartum core rebuild", status: "active" }]);
  assert(!pp.has("pregnancy"));
  assert(pp.has("postpartum_core"));
});

Deno.test("safety_screen.detectConditions - osteoporosis / osteopenia / bone density variants detect", () => {
  for (const desc of ["diagnosed osteoporosis", "osteopenia on last scan", "low bone density", "reduced bone mineral density"]) {
    const c = detectConditions([{ description: desc, status: "active" }]);
    assert(c.has("osteoporosis"), `expected osteoporosis for "${desc}"`);
  }
});

Deno.test("safety_screen.detectConditions - restriction field text counts too", () => {
  const c = detectConditions([{ body_part: "Core", restriction: "postpartum — no anterior core loading", status: "active" }]);
  assert(c.has("postpartum_core"));
});

Deno.test("safety_screen.detectConditions - missing status counts as active; resolved rows do NOT count", () => {
  const noStatus = detectConditions([{ description: "diastasis recti" }]);
  assert(noStatus.has("postpartum_core"));
  const resolved = detectConditions([{ description: "diastasis recti", status: "resolved" }]);
  assertEquals(resolved.size, 0);
});

Deno.test("safety_screen.detectConditions - empty / null / garbage input → empty set", () => {
  assertEquals(detectConditions([]).size, 0);
  assertEquals(detectConditions(null).size, 0);
  assertEquals(detectConditions(undefined).size, 0);
  assertEquals(detectConditions([{ description: "sore hamstring", status: "active" }]).size, 0);
});

Deno.test("safety_screen.detectConditions - multiple conditions accumulate across rows", () => {
  const c = detectConditions([
    { description: "diastasis recti", status: "active" },
    { description: "osteopenia", status: "active", severity: "note" },
  ]);
  assert(c.has("postpartum_core"));
  assert(c.has("osteoporosis"));
});

// ── screenExercises: postpartum core bans ─────────────────────────────────────

Deno.test("safety_screen - plank variants banned for postpartum_core (the live-fire miss)", () => {
  const { allowed, removed } = screenExercises(
    conds("postpartum_core"),
    ex("Plank", "Standard Plank", "RKC Plank", "Long-Lever Plank", "Weighted Plank", "Front Plank"),
  );
  assertEquals(allowed.length, 0);
  assertEquals(removed.length, 6);
  assert(removed.every((r) => r.reason.length > 0 && r.reason.includes("safety rule")));
});

Deno.test("safety_screen - side plank is EXEMPT (allowed)", () => {
  const { allowed, removed } = screenExercises(
    conds("postpartum_core"),
    ex("Side Plank", "side-plank hold", "Side Planks"),
  );
  assertEquals(removed.length, 0);
  assertEquals(allowed.length, 3);
});

Deno.test("safety_screen - anterior-core movements banned for postpartum_core", () => {
  const names = [
    "Mountain Climbers", "Crunches", "Sit-Ups", "Situps", "V-Ups",
    "Hanging Leg Raise", "Hollow Hold", "Hollow Rock", "Ab Wheel Rollout",
    "Ab Rollout", "Toes-to-Bar", "Dragon Flag",
  ];
  const { allowed, removed } = screenExercises(conds("postpartum_core"), ex(...names));
  assertEquals(allowed.length, 0, `still allowed: ${allowed.map((a) => a.name).join(", ")}`);
  assertEquals(removed.length, names.length);
});

Deno.test("safety_screen - kettlebell swing variants banned for postpartum_core (the conditioning live-fire miss)", () => {
  const { allowed, removed } = screenExercises(
    conds("postpartum_core"),
    ex("Kettlebell Swing", "Light Kettlebell Swings", "KB Swing", "Russian Swings", "American Swing"),
  );
  assertEquals(allowed.length, 0);
  assertEquals(removed.length, 5);
});

Deno.test("safety_screen - plain 'swing' does NOT match: arm swings / leg swings stay allowed", () => {
  const { allowed, removed } = screenExercises(
    conds("postpartum_core"),
    ex("Arm Swings", "Leg Swings", "Golf Swing Practice"),
  );
  assertEquals(removed.length, 0);
  assertEquals(allowed.length, 3);
});

Deno.test("safety_screen - ballistic/impact work banned for postpartum_core", () => {
  const names = [
    "Burpees", "Box Jump", "Depth Jumps", "Broad Jump",
    "Jump Squats", "Jumping Lunges", "Jump Rope", "Bounding",
    "Sprints", "Running Intervals", "Run Intervals",
  ];
  const { allowed, removed } = screenExercises(conds("postpartum_core"), ex(...names));
  assertEquals(allowed.length, 0, `still allowed: ${allowed.map((a) => a.name).join(", ")}`);
  assertEquals(removed.length, names.length);
});

Deno.test("safety_screen - walking stays allowed for postpartum_core", () => {
  const { allowed, removed } = screenExercises(
    conds("postpartum_core"),
    ex("Incline Treadmill Walk", "Walking Lunges", "Farmer Carry", "Brisk Walk 20 min"),
  );
  assertEquals(removed.length, 0);
  assertEquals(allowed.length, 4);
});

Deno.test("safety_screen - pregnancy gets the same anterior-core/ballistic bans", () => {
  const { removed } = screenExercises(
    conds("pregnancy"),
    ex("Plank", "Crunches", "Kettlebell Swing", "Burpees", "Sprints"),
  );
  assertEquals(removed.length, 5);
  const { removed: sideOk } = screenExercises(conds("pregnancy"), ex("Side Plank"));
  assertEquals(sideOk.length, 0);
});

// ── screenExercises: osteoporosis bans + separation ───────────────────────────

Deno.test("safety_screen - osteoporosis bans loaded spinal flexion + impact", () => {
  const names = ["Crunches", "Sit-Ups", "GHD Sit-Up", "Jefferson Curl", "Good Morning", "Box Jump", "Depth Jump", "Bounding", "Jump Rope"];
  const { allowed, removed } = screenExercises(conds("osteoporosis"), ex(...names));
  assertEquals(allowed.length, 0, `still allowed: ${allowed.map((a) => a.name).join(", ")}`);
  assertEquals(removed.length, names.length);
});

Deno.test("safety_screen - osteoporosis does NOT ban planks or kettlebell swings (condition separation)", () => {
  const { allowed, removed } = screenExercises(
    conds("osteoporosis"),
    ex("Plank", "Kettlebell Swing", "Mountain Climbers", "Burpees"),
  );
  assertEquals(removed.length, 0);
  assertEquals(allowed.length, 4);
});

Deno.test("safety_screen - postpartum_core does NOT ban osteoporosis-only movements (good mornings, jefferson curl, GHD)", () => {
  const { allowed, removed } = screenExercises(
    conds("postpartum_core"),
    ex("Good Morning", "Jefferson Curl", "GHD Back Extension"),
  );
  assertEquals(removed.length, 0);
  assertEquals(allowed.length, 3);
});

Deno.test("safety_screen - combined conditions union their bans", () => {
  const { removed } = screenExercises(
    conds("postpartum_core", "osteoporosis"),
    ex("Plank", "Good Morning", "Goblet Squat"),
  );
  assertEquals(removedNames(removed).sort(), ["Good Morning", "Plank"]);
});

// ── No-condition pass-through (zero behavior change for healthy users) ────────

Deno.test("safety_screen - NO conditions → everything passes through untouched (deep-equal)", () => {
  const input = [
    { name: "Plank", prescription: "3x60s", log_type: "time" },
    { name: "Kettlebell Swing", prescription: "3x15", log_type: "reps" },
    { name: "Crunches", prescription: "3x20" },
  ];
  const { allowed, removed } = screenExercises(new Set<ScreenCondition>(), input);
  assertEquals(removed, []);
  assertEquals(allowed, input); // deep-equal: identical content, order preserved
  const card = { type: "strength", title: "Core Day", exercises: input };
  const res = screenCard(new Set<ScreenCondition>(), card);
  assertEquals(res.removed, []);
  assertEquals(res.card, card);
});

Deno.test("safety_screen - unrelated conditions leave a normal card untouched (deep-equal)", () => {
  const input = [{ name: "Goblet Squat" }, { name: "Bent-Over Row" }, { name: "Side Plank" }];
  const { allowed, removed } = screenExercises(conds("postpartum_core", "pregnancy", "osteoporosis"), input);
  assertEquals(removed, []);
  assertEquals(allowed, input);
});

// ── screenCard ────────────────────────────────────────────────────────────────

Deno.test("safety_screen.screenCard - partial strip keeps the card with survivors + removed[]", () => {
  const card = {
    type: "strength",
    title: "Full Body",
    exercises: [{ name: "Goblet Squat" }, { name: "Standard Plank" }, { name: "Ring Row" }],
  };
  const res = screenCard(conds("postpartum_core"), card);
  assert(res.card !== null);
  assertEquals((res.card!.exercises as { name: string }[]).map((e) => e.name), ["Goblet Squat", "Ring Row"]);
  assertEquals(removedNames(res.removed), ["Standard Plank"]);
  assert(res.removed[0].reason.length > 0);
});

Deno.test("safety_screen.screenCard - ALL exercises removed → card null, removals listed", () => {
  const card = {
    type: "conditioning",
    title: "Engine",
    exercises: [{ name: "Kettlebell Swing" }, { name: "Burpees" }, { name: "Sprints" }],
  };
  const res = screenCard(conds("postpartum_core"), card);
  assertEquals(res.card, null);
  assertEquals(res.removed.length, 3);
});

Deno.test("safety_screen.screenCard - garbage exercises array tolerated", () => {
  const res = screenCard(conds("postpartum_core"), { type: "strength", exercises: "not-an-array" });
  assertEquals(res.removed, []);
  assert(res.card !== null);
});

Deno.test("safety_screen - exercises with no usable name are kept (never invent a removal)", () => {
  const input = [{ name: "" }, { foo: "bar" } as { name?: unknown }, { name: "Plank" }];
  const { allowed, removed } = screenExercises(conds("postpartum_core"), input);
  assertEquals(allowed.length, 2);
  assertEquals(removedNames(removed), ["Plank"]);
});

Deno.test("safety_screen - case-insensitive matching", () => {
  const { removed } = screenExercises(conds("postpartum_core"), ex("PLANK", "kettlebell swing", "Mountain CLIMBERS"));
  assertEquals(removed.length, 3);
});

Deno.test("safety_screen - word boundaries: 'plankton row' style partials do not match banned words", () => {
  // \bplanks?\b requires a word boundary after plank/planks — 'plankton' has none.
  const { removed } = screenExercises(conds("postpartum_core"), ex("Plankton Row", "Crunchy Carry"));
  assertEquals(removed.length, 0);
});
