# Carl 2.0 architecture

Carl composes a structured prescription in ChatGPT, then appends one string cell to the private CarlProd queue. A five-minute Apps Script trigger accepts, stores and processes requests. When a scheduled date arrives in America/Chicago, the publisher writes the display fields to GitHub. The TV reads a static GitHub Pages site and selects the exact Chicago date.

```text
WOD Display Project or migrated Carl plugin
  ├─ Read private profiles, catalog, CoachContext and source records
  └─ Append literal request JSON → CarlProd Queue
                                    ↓ five-minute Apps Script trigger
                             Validate → store private receipt
                                    ↓ eligible publish requests
                            GitHub Contents API with file SHA
                                    ↓ GitHub Pages
                            /display/ → Fully Kiosk
```

## Boundaries and decisions

- Google owns the spreadsheet and script. The dedicated automation Google account owns the trigger. Publishing uses an independently scoped GitHub credential for this repository. The pipeline adds no hosting, paid API or service dependency.
- The script journals accepted requests before publishing and flushes Sheets first. The processor holds a script lock, accepts one structured workout ID per day and enforces sequential revisions. The GitHub write includes the current file SHA so concurrent writes can be retried without dropping another date.
- Queue results for publication are distinct from workout completion. Private receipts contain exact accepted payloads. A completed, partially completed or skipped state comes from explicit result records. Corrections append a new record referencing the prior result.
- Future publications wait in CarlProd until midnight Chicago time. The TV also requires an exact date match and refreshes every minute, on visibility changes, upon reconnect and at midnight. If a request is due at midnight, the new workout appears after the next trigger and Pages propagation. At first load without data, the board shows an unavailable state and retries. After a failed refresh, it uses the last valid in-memory schedule for the current date.
- The public JSON retains the latest published revision per date. The private journal and Git history preserve earlier revisions. The Archive view indexes legacy workouts by date through a public titles-only index and rebuilds their workout sections with Carl styling. Each entry links to its original HTML file. The display route can be verified without changing the legacy home page or Fully Kiosk configuration.
- GitHub receives only the validated `payload.display` object. The allowlist applies at every nesting level and the renderer uses text nodes. Authors must also keep private information out of display wording. Free text cannot be classified reliably into public and private facts by a validator.

## Integration verification

- GitHub reported that Pages is built from `main` at the repository root. The baseline commit was verified against remote `main`. The Contents API documents repository-scoped Contents write permission and the current file SHA for an update. GitHub explains that pushes to the configured source publish the site and that pushes using a workflow's `GITHUB_TOKEN` do not trigger a branch-based Pages build. The Apps Script token and resulting build need a live cutover smoke test. [Contents API](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents) · [Pages source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- Google documents that API requests and script executions do not fire installable edit triggers. Time-driven triggers run as their creator. The Sheets API supports atomic appends using `AppendCellsRequest` with a literal `stringValue` and is the contract for the adapter or connector action. [Apps Script triggers](https://developers.google.com/apps-script/guides/triggers/installable) · [Sheets append request](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/request#appendcellsrequest)
- The owner reported verified ChatGPT spreadsheet access. This Codex environment exposed a Sheets batch-update action capable of expressing a literal append. OpenAI documents Google Sheets actions under the Google Drive app and makes them subject to account, surface, and authorization. The tool contract and documentation establish a candidate route. An actual append from the WOD Display Project or migrated Carl plugin, using the automation account, requires the staging test. [Google Drive app setup](https://help.openai.com/en/articles/10929079-google-drive-app-and-setup-in-chatgpt) · [Connected apps](https://help.openai.com/en/articles/11487775-connected-apps-in-chatgpt)
- OpenAI lists December 11, 2026 as the standard custom GPT retirement date and documents a migration flow whose connected apps require separate authorization. Original custom actions do not transfer automatically. Use the existing WOD Display Project for the first staging test and use the migrated private plugin if its needed actions are available. Confirm the account-specific notice. [Custom GPT migration FAQ](https://help.openai.com/en/articles/20001519-custom-gpt-retirement-and-migration-faq)

## If the connector cannot append

Try the existing automation account in the WOD Display Project and then the migrated private plugin if the owner already has plugin access. Test capability in the intended interface, including confirmation prompts and an actual append. If both lack a usable write action, use the same validated queue through a literal pasted cell in private Sheets as the zero-cost interim fallback. The trigger still owns all downstream publishing. The fallback requires one manual write and therefore cannot satisfy unattended conversational publishing. Keep the existing integration during verification. Revisit an authenticated adapter only if the normal ChatGPT surfaces cannot append and the owner approves the added integration.

## Legacy audit and recovery

The baseline is commit [ef82fcc](https://github.com/jessephaynes/garage-wod-display/commit/ef82fccbc518065dd8a78e14cc215f33c6d4628d), also marked locally as `carl-legacy-baseline`. The original site requires static HTML and web fonts. Generation ran in GitHub Actions using shell commands and the archive style tool used Python. There was no project package manager or automated test suite.

| Legacy behavior | Replacement |
| --- | --- |
| Dispatch payload fields embedded directly in a shell script with write access | Bounded JSON validated in Apps Script and written through a fixed REST path |
| Raw AI HTML embedded in the current and archive pages | Strict workout contract and DOM text rendering |
| Date-named files overwritten and repeated list options appended | Immutable private revisions and unique schedule selection by ID and date |
| Last incoming workout became the home page | Chicago date selection independent of publication order |
| Styling copied into archives and mass-rewritten by a second workflow | Shared styles, local font and static display assets |

Both active legacy workflows are retained for coexistence and recovery. Retiring them remains a production cutover decision. The repository still serves historical HTML, so the legacy content and any information it already contains should be treated as public. Do not add results, inferred strength data or athlete records to it. See the [import audit](LEGACY_IMPORT.md) and [deployment runbook](DEPLOYMENT.md).
