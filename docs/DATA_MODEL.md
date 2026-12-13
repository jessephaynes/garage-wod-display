# CarlProd data model

CarlProd remains private. Keep actual performance, profiles, equipment inventories, operational data and exports inside the authorized workspace. The only publication interface today is the validated workout prescription. See [data governance](SECURITY.md#data-governance) for the public, shareable and strictly private classifications.

Each tab has a managed header row. Operational dates are `YYYY-MM-DD` in America/Chicago. Event timestamps are UTC ISO 8601. ISO date and JSON cells are literal text. Identifiers are stable lowercase ASCII starting with a letter or digit, with digits, underscores and hyphens, up to 80 characters.

| Tab | Keys and records |
| --- | --- |
| `Settings` | `key` → `value`. Defaults are `schema_version=1`, `default_equipment_profile=garage`, and `lookback_days=[2,7,30,90]`. |
| `EquipmentProfiles` | `profile_id`, `profile_json`, `updated_at`. A profile JSON can hold a name, description and location context. Initialization seeds an empty Garage profile. |
| `Equipment` | `equipment_id` within `profile_id`, `equipment_json`, `updated_at`. JSON contains `id`, `name`, `capabilities`, optional `specs`, `quantity` and `loads`. Discrete loads have `capability`, `value` and `unit`. |
| `Athlete` | `profile_id`, `profile_json`, `updated_at`. Maintain the private current profile using one owner-managed row. Suggested fields include goals, constraints and training preferences. |
| `Movements` | `movement_id`, `movement_json`, `updated_at`. Canonical JSON contains `id`, `name`, `patterns`, `muscleGroups`, `alternatives` and optional `notes`. |
| `Queue` | Literal `request_json` in column A. The script fills `request_id`, `status`, `attempts`, `next_attempt_at`, `processed_at` and `message`. |
| `Workouts` | `workout_id` + `revision`, Chicago `date`, unique `request_id`, `kind`, `status`, `created_at`, `updated_at`, `payload_json`. For a structured plan, the payload stores public `display` and private `context`. Imported legacy sessions store original source, extraction and review flags here. |
| `Results` | `result_id`, performed `date`, unique `request_id`, `created_at` and `payload_json`. Reference an exact workout revision or supply an external session title. Corrections append with `supersedesId`. |
| `StrengthRecords` | `record_id`, measurement `date`, unique `request_id`, `created_at` and `payload_json`. Can link a result. Preserve dating, unit, rep count and estimate method. |
| `CoachContext` | Derived `lookback_days`, `as_of_date`, `generated_at` and `summary_json`. One row per configured window. The source tabs remain authoritative. |
| `OpsLog` | UTC `timestamp`, `event`, `request_id`, sanitized `message`. Contains codes and outcomes for operational recovery. |

## Equipment and movement classification

Each movement declares one or more equipment options. An option lists capabilities required together. For example, a back squat option might require both `barbell` and `rack`. The option can name a `loadCapability` for comparing available discrete loads. An empty capability list represents a bodyweight or no-equipment option. A movement can have several options, such as dumbbell or kettlebell for a goblet squat. If no load list exists for an otherwise compatible option, Carl must check available loading conversationally. The equipment model checks capability presence and specified discrete loads. It does not calculate plate combinations, multi-athlete inventory allocation or mechanical suitability.

Classify movements with one or more patterns (`squat`, `hinge`, `lunge`, `push`, `pull`, `carry`, `core`, `locomotion`, `jump`, `mobility`, `other`) and muscle groups (`legs`, `posterior-chain`, `back`, `shoulders`, `chest`, `arms`, `core`, `full-body`). Reference the exact canonical ID and name when publishing. Use `context.profileId` for a saved profile or `context.temporaryEquipment` for a one-request travel inventory. Supplying neither selects the configured Garage profile. Temporary equipment is stored with the private revision and leaves the persistent inventory intact.

## Results and history

`Workouts.status` describes plan/publication state (`planned`, `published`, `superseded`, or `unconfirmed_historical`). User-reported completion is separate and links to a historical or current revision via `workoutId` and `workoutRevision`. Consult active results for `completed`, `partially_completed` and `skipped`. An unreported planned or published workout has unknown completion. The default lookbacks are inclusive Chicago calendar windows ending today. They count only explicitly reported movements and volume, include linked plan formats and benchmark IDs where available, and surface results missing movement or duration details. Recovery/scaling/feedback stay in source result rows. Equipment utilization counts unambiguous capability classifications. The coach can read the source tabs for detailed result, benchmark, recovery and strength history. When a summary reaches the cell-size limit, it directs the coach to source records for that window.

## Initialization and migration

Run `initializeCarlProd` as the automation account. It preflights every managed tab, then adds missing tabs and headers, freezes the header on changed tabs, and seeds missing settings and the empty garage profile. Existing compatible prefixes can gain columns where those columns have no content. Existing cells and non-Carl tabs are preserved. An incompatible header or schema version stops initialization before changes. Test migrations from a copy first. For a future semantic schema change, write a version-specific additive migration and verification before changing `schema_version`. Use the same script project and its lock around maintenance. Reserve queue status columns and journal tabs for the script, and do not sort, delete or move queue rows while the trigger is running. A normal integration only appends rows.

See the [workout and request contract](WORKOUT_SCHEMA.md), [legacy import steps](LEGACY_IMPORT.md) and [staging fixture](../tests/fixtures/staging.json).
