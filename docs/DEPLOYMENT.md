# Staging, deployment and recovery

## Prepare staging under the automation identity

1. In the existing automation Google account, create a blank private staging spreadsheet and a separate bound Apps Script project from **Extensions → Apps Script**. Keep both private and keep Carl separate from other automations. Reserve the production workbook for the approved cutover. No Apps Script web app deployment is required.
2. Run `tools/package-apps-script.sh` locally. In the script editor, create the six resulting script files (`Model`, `Coach`, `Queue`, `Store`, `GitHub`, `Main`) and copy the matching `.gs` contents. In **Project Settings**, show the manifest and replace its contents with the packaged `appsscript.json`. The account authorizes Sheets, outbound HTTPS requests and trigger management.
3. Create a staging Git branch from this feature branch under the existing repository, for example `carl-stage`. Keep GitHub Pages pointed at its current source. Any data written to a branch of this public repository is public. Use synthetic examples only. Bootstrap the branch with the checked-in empty `display/data/schedule.json`.
4. Create a fine-grained GitHub token owned by an existing identity that can write to this repository, limited to the selected repository with **Contents: read and write**. GitHub automatically includes read-only metadata. Set a suitable expiration and rotate in Script Properties. GitHub documents limits for fine-grained PATs used by outside collaborators. If the automation identity cannot issue a repository-scoped write token for this personal repo, use a token of the existing GitHub repository owner, scoped to this repository and stored in the automation-owned script. Repository access changes need owner approval. [GitHub token configuration and limitations](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
5. Add the following entries in **Apps Script → Project Settings → Script properties**. Restrict script project editor access because editors can read these values.

   | Property | Staging value |
   | --- | --- |
   | `CARL_SPREADSHEET_ID` | Staging Sheet ID between `/d/` and the next slash in the Sheet URL |
   | `CARL_GITHUB_REPO` | `jessephaynes/garage-wod-display` |
   | `CARL_GITHUB_BRANCH` | Staging branch name, for example `carl-stage` |
   | `CARL_GITHUB_TOKEN` | The repository-scoped token |
   | `CARL_MODE` | `staging` |

6. Run `initializeCarlProd` once and authorize from the existing automation account. Confirm the managed tabs and the garage profile. Seed staging from the [synthetic fixture](../tests/fixtures/staging.json). For each `equipment[]` entry put its `id` in `Equipment!A`, `garage` in B, the minified entry object in C, and a UTC timestamp in D. For each `movements[]` entry put its `id` in `Movements!A`, the minified entry object in B, and a UTC timestamp in C. Run `installCarlTrigger` as that same account and confirm there is one five-minute `processCarlQueue` clock trigger.
7. In the WOD Display Project, enable the Google Drive app if present and select the existing automation Google account. Start a private chat in the Project. Ask it to read the profile, equipment and movement catalog from staging, then append the fixture request with its date changed to today in Chicago. Use [the connector instructions](#connector-append-and-verification). Use the migrated private Carl plugin as the alternative ChatGPT interface if its app permissions allow the same operations. Complete any confirmation the ChatGPT surface requires.
8. Wait for the scheduled trigger. Check that the Queue reports `published`, Workouts contains one accepted revision, and the staging branch shows one schedule commit. Inspect the JSON for the private synthetic marker, results and identifiers, which must remain in staging Sheets. Verify the staging branch content in a local serve of that branch. An unchanged retry should produce zero new GitHub writes. Submit a same-date revision and a future workout. Verify the new same-date revision and the future row's `scheduled` status. Log a synthetic result and verify that only the private tabs change. Confirm the trigger runs through the account's Apps Script **Executions** and review `OpsLog`.

## Connector append and verification

The app needs access to both read ranges and append a literal row. Tell Carl to use the sheet's real numeric Queue tab ID obtained from spreadsheet metadata and the private spreadsheet's ID obtained through the authorized connection. If the app exposes Google Sheets batch updates, this is the API shape for appending one cell. Serialize the entire v1 request to the string value. The example placeholders are illustrative.

```json
{
  "requests": [{
    "appendCells": {
      "sheetId": 123,
      "rows": [{
        "values": [{
          "userEnteredValue": { "stringValue": "<serialized v1 request>" }
        }]
      }],
      "fields": "userEnteredValue"
    }
  }]
}
```

A connector action that supports `spreadsheets.values.append` with `valueInputOption=RAW` can also append to `Queue!A:A`. Have the chat read the resulting row and report its request ID. A successful ChatGPT response alone is insufficient evidence. For a weekly plan, append one row per workout in order and report each request ID. Reread status before claiming publication. If the account offers read access only, follow the [fallback](ARCHITECTURE.md#if-the-connector-cannot-append).

For ongoing coaching, put these working instructions in the private WOD Display Project or migrated plugin with the CarlBackup equipment and training preferences.

> Read the default profile, inventory, catalog, CoachContext and relevant Results, StrengthRecords and Workouts before programming. Use recent reported exposure, recovery and upcoming sessions to vary programming or to justify intentional repetition. Ask when a session's result or recovery is missing and relevant. Use the garage profile by default. Model travel equipment as a temporary profile in the request. Confirm scores from the user before logging them. Use Chicago dates, stable request IDs and exact workout revisions. Keep actual performance, private measurements and sensitive notes in the private workbook. Submit display-safe prescriptions and confirm queue outcomes. Pending and scheduled requests are distinct from publication. Publication is distinct from a completed workout.

## Production cutover, after owner approval

1. Confirm the staging gates and back up CarlProd and the legacy system. Preserve the baseline commit and current Fully Kiosk URL. ChatGPT coordinates private migration from CarlBackup. Seed the actual garage inventory, movement catalog, athlete profile and legacy strength history privately.
2. Merge the reviewed PR to main only after approval. Verify the configured Pages source and that the new route and empty structured schedule are served. Set up the production Apps Script project as in staging, using production CarlProd, `CARL_MODE=production`, and the confirmed Pages branch (`main`). Install and verify a single trigger under the automation account.
3. Publish a display-safe smoke workout from the intended ChatGPT surface. Verify the accepted row, schedule commit, public JSON and served page. Check the new URL in Fully Kiosk after a sleep/wake cycle and after reload. Set the kiosk start URL to [the Carl display route](https://jessephaynes.github.io/garage-wod-display/display/) only after verification. Test a future date, a revision and an empty day. Allow for the five-minute trigger interval, GitHub's publication delay and the display's one-minute refresh.
4. After a short coexistence period, obtain approval to disable Pipedream and the legacy GitHub dispatch workflow and retire the archive-style workflow. Retain the archived HTML and baseline.

## Operations and rollback

- For `rejected`, read the Queue message and submit corrected content with a new request ID. For a correct request in `retry`, allow up to six attempts per row with exponential backoff (5, 10, 20, 40 and up to 60 minutes). The trigger handles twelve eligible rows per run and stops beginning new work near four minutes.
- For `failed`, repair the reported configuration or remote error first. For a retry of the same accepted operation, append the original literal JSON with the same request ID. Keep the prior row as the failure record. If the public schedule is inconsistent, use Git history to restore a validated file before replaying. Never delete the private journal to fix a deployment.
- A `planned` Workouts row can coexist with a publication failure. Check the Queue for the request's current publication state. If an accepted prescription needs adjusting, submit the next revision. If a retry finds a newer accepted publication for that same workout, it reports `superseded`.
- The public schedule is bounded below the GitHub Contents API's 1 MB threshold. Monitor its growth over time. If it reaches the limit, plan an owner-approved move of older public dates to a separate retained archive and update archive lookup before replaying. CarlProd retains full private history.
- If release rollback is needed, reselect the legacy Fully Kiosk URL, stop the Carl clock trigger with owner approval, and revert the production merge or offending schedule commit as appropriate. Keep the spreadsheet and private logs. The preserved [baseline](https://github.com/jessephaynes/garage-wod-display/commit/ef82fccbc518065dd8a78e14cc215f33c6d4628d) can be checked out or bundled from a clone with `git tag carl-legacy-baseline ef82fccbc518065dd8a78e14cc215f33c6d4628d` and `git bundle create carl-legacy-baseline.bundle carl-legacy-baseline`.
