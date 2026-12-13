# Workout and queue contract v1

The executable validator is [display/model.js](../display/model.js). The Apps Script queue uses the same copy. [The staging fixture](../tests/fixtures/staging.json) has a multi-section workout, private context and synthetic equipment. Every request is a single literal JSON string cell, up to 42,000 characters.

## Request envelope

```json
{
  "schemaVersion": 1,
  "requestId": "synthetic-recovery-r1",
  "kind": "publish_workout",
  "payload": {
    "display": {
      "schemaVersion": 1,
      "id": "synthetic-recovery",
      "revision": 1,
      "date": "2030-12-06",
      "title": "Easy aerobic session",
      "sections": [
        {
          "title": "Easy aerobic work",
          "type": "recovery",
          "format": "aerobic",
          "durationSeconds": 1500,
          "movements": [{ "movementId": "row", "name": "Row", "intensity": "Conversational pace" }],
          "pacing": "Keep the effort steady."
        }
      ]
    },
    "context": { "profileId": "garage", "plannedMinutes": 25 }
  }
}
```

- `publish_workout` saves a private revision and makes it eligible on its scheduled Chicago date. `save_workout` uses the same payload and stores a private draft. To publish a saved draft, submit a new `publish_workout` request with the same workout ID and date and the next revision.
- `record_result` accepts `id`, performed `date` and `status`. Include `workoutId` and `workoutRevision` together for a linked workout, or `externalTitle` for an external result. Optional fields include `benchmarkId`, `minutes`, `timeSeconds`, `rounds`, `reps`, `scaling`, `feedback`, `recovery`, and `supersedesId`. Actual `movements[]` can contain `movementId`, `substitutedFor`, `sets`, `reps`, `weight` and `notes`. Repeat movement entries when set prescriptions differ. Skipped results carry no actual performance values.
- `record_strength` accepts `id`, `movementId`, `date`, `kind`, and `load`. Kinds are `personal_record`, `measured_1rm` and `estimated_1rm`. The latter requires a `method`. Optional fields are `reps`, `resultId` and `notes`. Measurements and estimates are separate new rows and do not update any historical measurement.
- `import_legacy` uses the offline tool's private request format. IDs are based on the original file date, and payloads carry `source`, `title`, `sections`, `review` and `status: "unconfirmed_historical"`. Extracted prescription values are strings from the source and have no inferred precision.

Each new operation needs a new stable `requestId`. A retry of the same operation must reuse the original ID and content. An accepted request ID cannot be reassigned to new content. A new workout starts at revision 1. All sections for a day share one workout, and all revisions keep its date fixed. Use one row per day for multi-day plans. A request can arrive today or in the future. Results and strength events must describe today or the past.

## Public display fields

| Level | Fields |
| --- | --- |
| Workout | Required `schemaVersion: 1`, `id`, `revision`, `date`, `title`, `sections`. Optional `focus`. |
| Section | Required `title` and `type`, plus one or more `instructions` or `movements`. May include `format`, `goal`, `stimulus`, `pacing`, `intent`, and prescription fields. |
| Movement | Required `movementId` and canonical `name`. May include any prescription field. |
| Prescription | Positive integers `sets`, `reps`, `rounds`, `calories`, `durationSeconds`, `timeCapSeconds`, `intervalSeconds`. `restSeconds` can be zero. `weight` takes `{value,unit}` in `lb` or `kg`. `distance` takes `{value,unit}` in `m`, `km`, `mi` or `ft`. `percent` is numeric, `optional` is boolean. `intensity`, `scaling` and `notes` are text. `substitutions` is an array of text options. |

Section types are `warm-up`, `strength`, `skill`, `conditioning`, `accessory`, `recovery`, `cool-down` and `custom`. Formats are `amrap`, `emom`, `for-time`, `intervals`, `chipper`, `strength`, `aerobic`, `recovery`, `for-quality` and `custom`. Section order and per-section movement order follow the arrays. A workout can contain up to 16 sections, each with up to 40 movements and 24 instruction lines. The public workout is capped at 18,000 serialized characters. Express complex ladders, games standards and mixed intervals with additional sections or plain instructions. Use canonical movement entries when equipment validation and history aggregation matter. Extra keys, angle brackets, control characters, and unsupported schema versions are rejected.

The optional private `context` supports `profileId` or `temporaryEquipment`, `benchmarkId`, `cycleId`, `cycleWeek`, `plannedMinutes` and `privateNotes`. Keep actual weights, performance, history-derived private notes, raw identifiers and personal facts outside the public display fields. The validator rejects recognizable email addresses, private service links and common credential formats in display text. Review every display field for disclosure that patterns cannot recognize, including medical details and results embedded in ordinary prose. Use relative intensity or generic loads if a personal prescription should remain private. See [data governance](SECURITY.md#data-governance).

## Queue state

An appended row has blank status until processed. Terminal states are `saved`, `published`, `superseded`, `rejected` and `failed`. `scheduled` holds a future publication with no GitHub calls. `retry` waits until the recorded UTC retry time. An unchanged publication returns `published` from the existing public file, including after a response times out after the commit. `published` means GitHub accepted the schedule revision or already contained it. Verify Pages propagation separately. A revision accepted while a prior one is pending prevents that prior revision from being published later.
