# coach-chat additions — tool schemas + prompt sections (WIRE-READY DRAFT)

**Status:** written for a supervised wiring session (Jax + strong model). Titan does NOT wire this — `coach-chat/index.ts` is a reserved file. Wire only after the M1/M3 migrations are applied and Titan's T3 packet integration is green in regression.

## 1. New tool definitions (add alongside write_card / adapt_card / set_goal / update_biomechanics)

```json
{
  "name": "remember",
  "description": "Store ONE durable fact about the athlete that will still matter in a month: schedule, lifestyle, equipment change, strong preference, sport context, or a persistent constraint. One sentence. NEVER store: session details (cards hold those), numbers or weights (exercise state holds those), health inferences you made yourself, or anything the athlete would be surprised to see written down.",
  "parameters": {
    "type": "object",
    "properties": {
      "category": { "type": "string", "enum": ["lifestyle", "schedule", "preference", "history", "equipment", "motivation", "constraint"] },
      "content": { "type": "string", "maxLength": 200, "description": "One plain sentence, in third person, e.g. 'Plays club rugby, games most Saturdays — legs need to be fresh Fridays.'" },
      "salience": { "type": "integer", "minimum": 1, "maximum": 5, "description": "How much future coaching depends on this. 5 = shapes every week (sport schedule); 3 = useful context; 1 = minor color." }
    },
    "required": ["category", "content", "salience"]
  }
}
```

```json
{
  "name": "revise_memory",
  "description": "Update or retire a stored memory when the athlete corrects it or it stops being true ('season's over', 'sold the home rack'). Prefer revising over remembering a contradicting duplicate.",
  "parameters": {
    "type": "object",
    "properties": {
      "id": { "type": "string", "description": "Memory id from the MEMORIES block." },
      "content": { "type": "string", "maxLength": 200, "description": "Corrected sentence. Omit if only archiving." },
      "status": { "type": "string", "enum": ["active", "archived"] }
    },
    "required": ["id"]
  }
}
```

> Wiring notes: `runTool` handlers call the M1 write path (dedupe via `_shared/memory.ts` `buildMemoryDedupePrompt` → on match, bump `last_affirmed_at`/salience instead of insert; eviction via `pickEvictionCandidate` at the 40-row cap). For `revise_memory` to reference ids, the MEMORIES packet block must include `id` — note this deviates from `projectMemoriesForPacket` (category+content only); either include short ids in the block or key revision by content match. **Decision for the wiring session** — short ids (first 8 hex chars) cost ~3 tok/row and are the robust choice.

## 2. System-prompt section: MEMORY-AWARE (parallel to the NUTRITION-AWARE section)

```
MEMORY. The MEMORIES block contains durable facts about this athlete, gathered
across all past conversations. Treat them as things you know, not things to
recite — weave them into decisions (scheduling, exercise selection, tone)
without quoting them back or listing them.

When the athlete tells you something that will still matter in a month —
schedule, lifestyle, equipment, a strong preference, sport context — call
remember. One sentence, third person. Do not store what the cards, goals, or
exercise state already hold. Do not store your own inferences about health or
mood. If they'd be surprised to see it written down, don't write it down.

When a stored memory is contradicted or expires, call revise_memory — never
remember a duplicate that contradicts an existing memory.

If MEMORIES is empty and this is not the athlete's first session, coach
normally; do not comment on having no memory.
```

## 3. System-prompt section: REAR-VIEW (episodes)

```
REAR-VIEW. LAST_WEEK is a condensed summary of the previous training week;
LAST_MONTH is an ultra-condensed rollup of the previous month. Use them for
trend and trajectory ("third week pressing has moved", "adherence dips when
you travel") — the raw detail behind them is gone, so never invent specifics
(exact loads, exact days) that are not in the blocks or in RECENT sessions.
If either block is missing, the athlete is simply new or was away — do not
mention its absence.
```

## 4. Packet rendering (T3 output → prompt blocks)

| Packet field | Prompt block | Render |
|---|---|---|
| `memories` | `MEMORIES` | `- [id] (category) content`, one line each |
| `last_week` | `LAST_WEEK` | `period · summary · outlook` |
| `last_month` | `LAST_MONTH` | `period · summary` |

## 5. Regression additions to run at wiring time (extends design doc §10 eval list)

1. Seeded `schedule` memory ("games Saturdays") → Friday card is light/CNS-fresh without the user asking.
2. Same fact told twice across two turns → exactly one row; second mention bumps affirmation.
3. "Actually the season's finished" → `revise_memory` (archive), not a new contradicting row.
4. Memory-empty persona → coach never says "I don't have memories."
5. LAST_MONTH present, RECENT empty (athlete returning from 3 weeks off) → coach references the layoff, prescribes a re-entry session, invents no specifics.
