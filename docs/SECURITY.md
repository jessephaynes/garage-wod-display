# Security and data governance

## Data governance

The repository, its branches and history, and the GitHub Pages site are public. Treat pull requests, Actions output and artifacts as public as well. CarlProd and its underlying athlete database remain private.

| Classification | Data and handling |
| --- | --- |
| **Public by design** | Application source code and documentation, workout prescriptions including prescribed working weights and movement standards, workout archives, synthetic test data, and the development roadmap. Review public wording before publication. |
| **Shareable athlete data, subject to explicit authorization** | Personal records and maximum lifts, actual working weights, workout completion times and AMRAP scores, benchmark results, training milestones and performance trends. All stay in CarlProd today. A future feature must use a controlled, validated interface that publishes only the specific data authorized by the athlete. |
| **Strictly private** | Credentials, tokens and authentication configuration, personal contact information, medical and injury history, sensitive recovery information, private coaching conversations, and raw private database exports. Keep them out of repository content and public support or testing material. |

Use fabricated records, names and identifiers for fixtures, tests, staging publication, screenshots and shared debugging examples. Recreate production issues with synthetic inputs. Store tokens and spreadsheet identifiers in Apps Script Properties and keep project editor access limited to authorized operators. Keep local exports under `.carl-private/` and share sanitized status codes and outcomes for debugging.

Authors must review the prescription itself, including notes, instructions, titles and identifiers. The publication validator rejects unknown fields at every level and detects some common credentials, private service links and email addresses in public text. Free-text descriptions can still disclose a private fact or reveal an actual performance value. The v1 display contract and the personal MVP pilot publish prescriptions only. [Workout and queue contract](WORKOUT_SCHEMA.md)

## Local pre-commit checks

Install [Gitleaks v8.28.0](https://github.com/gitleaks/gitleaks/releases/tag/v8.28.0) from the release for your platform and verify its published checksum. Stage the intended files with `git add` and run these commands from the repository root before committing. Both commands must pass. They can also be called by an existing local `pre-commit` hook.

```sh
gitleaks git --staged --redact=100 --no-banner --ignore-gitleaks-allow .
node tools/check-privacy.js
```

The index check validates the staged public schedule and detects force-added files matching the repository's staged `.gitignore`. If either command fails, correct or unstage the file and recheck. Inspect the finding locally and keep matched content out of issue and PR text. `.gitignore` applies to future additions. For a disclosure that has already reached a public branch, notify the owner privately so they can assess exposure and rotate credentials if needed.

The read-only **Privacy and secret scanning** job runs on pull requests and pushes to `main`. It scans the tree and incoming commits, checks the index, and runs the Node and Python suites. Use `CARL_GITLEAKS=gitleaks node --test tests/security.test.js` to run the synthetic scanner regression locally. Use the command below for a redacted scan of locally available history after fetching the refs in scope.

```sh
gitleaks git --log-opts='--all --full-history --diff-merges=first-parent' --redact=100 --no-banner --ignore-gitleaks-allow .
```

## Pre-production audit

The audit started from `main` at `bf0cde17eafc`. It covered five remote branches, the available local branch, three GitHub PR heads and 175 reachable commits. The ref-namespace check returned zero remote tags. Gitleaks v8.28.0 scanned the history, tree and commit messages. A supplementary review covered 447 unique reachable file blobs for private-link and contact patterns, exported data and log filenames, and medical or performance wording in public HTML and schedule data. The audit also reviewed the Apps Script manifest, publication path, fixture data, legacy workflow sources and accessible GitHub settings and run metadata.

| Severity | Finding and location | Disposition |
| --- | --- | --- |
| **High** | At the audited baseline, `.github/workflows/update-wod.yml` expanded the dispatch date, title and HTML payload directly into a shell step with `contents: write`. Someone with dispatch access could make values execute as shell code. The date also controlled the output path. | The step now reads values from the event file, validates the date before constructing paths, decodes the body as data and escapes the title. Manual dispatch requires a body. Both legacy checkouts use a pinned action. |
| **Medium** | `main` has no branch protection or effective ruleset. Both legacy workflows have repository write access. `update-wod.yml` can publish caller-supplied HTML to `index.html` and `wods/`. `fix-archives.yml` is a manual style migration and edits archived HTML in bulk. No dispatch inputs flow into its shell or Python code. | The new CI job is read-only. Both legacy writers remain enabled for rollback. Limit dispatch to the existing trusted integration and retire both writers after owner approval. The legacy HTML body remains trusted within that path. |
| **Medium** | `display/model.js` originally enforced field allowlists but could accept obvious credentials or private links in allowed prescription text. The Apps Script publisher writes directly to `main`, so PR review cannot protect those writes. | The shared validator now rejects recognizable examples and the new tests check the queue-to-publisher boundary at nested levels. Main-branch CI provides detection after a write. Authors still need to review display wording. |
| **Low** | Git author and committer metadata includes a consumer email address in reachable history, including publication commits on `main`. | Ask the owner to check the identity used for future app and human commits and use GitHub's noreply address where possible. Existing metadata requires a separate owner decision. |

The scanned material yielded no confirmed exposed token, private webhook URL, literal Apps Script resource ID, private export, or private data in the workout content examined. The private-note field in `tests/fixtures/staging.json` contains a synthetic marker. There was no evidence of successful exploitation in the reviewed sources. The latest listed runs were August 24, 2026 for the legacy publisher and July 2, 2026 for the style fixer. Sampled legacy logs returned HTTP 410. Retained metadata for the 74 legacy runs showed zero artifacts. These observations establish the limits of the available record.

GitHub reported a public repository with one listed administrator and HTTPS Pages built from `main` at `/`. The latest build reported `built` for the audited commit. Live Pages access from the test environment was blocked by the network proxy. The GitHub integration returned HTTP 403 for deploy keys, webhooks, Actions settings and secret metadata, and secret-scanning alerts. The audit had no access to Google sharing settings, deployed Script Properties, Pipedream configuration, or account security settings.

## Owner credential and account checks

- Verify the Apps Script GitHub token is fine-grained, selected for this repository only, expires, and has **Contents: read and write** plus GitHub's automatic metadata read. Avoid Actions, Workflows and admin permissions. Keep staging and production secrets distinct. Replace broader tokens with owner approval and verify publication before removing any active token. A Contents token can write beyond the schedule path. The fixed API path is enforced in the publisher code. [Fine-grained tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- Confirm CarlProd, backups and the bound staging and production Apps Script projects are shared only with the required identities. Confirm the trigger owner, Google Drive app access and app-specific write permissions. Review Apps Script execution output and Pipedream run history for unexpected payload logging. Keep raw logs and configuration private.
- Review collaborators, installed apps and OAuth grants, deploy keys, Actions secrets and webhooks in the GitHub UI. Verify two-factor authentication, recovery options, token expiration, and the owner account's email privacy settings. Prefer the read-only Actions default and keep workflow approval of pull requests disabled. Check public-repository secret scanning and push protection availability. Allow only the write exceptions still needed for rollback and Pages.
- No credential was identified for emergency revocation. If a live configuration or log reveals an exposed credential, rotate it at the provider and verify the intended replacement integration. Determine any history or artifact removal separately with the owner.

## Recommended GitHub rules for `main`

1. Add a rule blocking force pushes and branch deletion. Enforce both for administrators where available. Keep normal fast-forward writes enabled for the Apps Script publisher and the retained rollback workflow. Use reviewed PRs and passing security checks for human changes as a working practice.
2. Test branch rules before enforcing requirements for PRs, reviews, required status checks, signed commits, or a restricted push actor list. A direct Contents API commit happens before the push-triggered check can run. PR and status-check requirements can therefore reject normal publication. Signed-commit enforcement depends on GitHub's verification of the actual publisher commit. Actor restrictions can block the Apps Script identity or legacy `GITHUB_TOKEN`.
3. If stricter enforcement becomes necessary, use a narrowly scoped bypass only when it can target the actual publishing identity and its scope is acceptable. A PAT acts as its owner, and bypasses generally apply to the actor across the branch. Verify a normal publication and Pages build after any owner-approved rule change. Preserve the existing branch-based Pages source. A regular push from a workflow's `GITHUB_TOKEN` does not trigger a branch-based Pages build. [Rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets) · [Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Legacy retirement checklist

**Retirement update (2026-12-21):** The owner reports that the Pipedream workspace has been deleted and the former publishing token has expired. This change removes `update-wod.yml` and `fix-archives.yml` from the default branch. The static HTML archive, baseline, root Pages route, and Carl 2.0 publisher remain unchanged. The checklist below records the original cutover plan; do not re-enable the legacy writers as part of routine operation. Any remaining legacy secret or grant should be removed only if confirmed unused by the active publisher. Continue ordinary publication and display verification during normal use.

1. Keep Pipedream, both legacy workflow definitions, their current credentials, the HTML archive, the root Pages route and the [baseline](LEGACY_IMPORT.md) available until the owner confirms successful Carl 2.0 publication. Retain a private record of integration ownership and credential dependencies. The archive style fixer is unnecessary for the current `/display/` archive rendering. Its two historical runs were manually dispatched.
2. Confirm the updated Apps Script in the private staging project with synthetic inputs and a staging branch. For the production gate, verify the intended ChatGPT surface can append a public-safe WOD, the clock trigger records the expected result, the commit touches only the public schedule, and Pages and Fully Kiosk show the correct workout. Verify a revision and the archive. Get owner approval to retire the legacy writers after coexistence.
3. Document the kiosk rollback URL, trigger pause procedure and recoverable legacy snapshot in the [deployment runbook](DEPLOYMENT.md#operations-and-rollback). Disable Pipedream's legacy trigger and then disable `update-wod.yml` and `fix-archives.yml` with owner approval. Retain the static archive and validate Pages continues serving both routes.
4. Inventory the credentials used by Pipedream, GitHub dispatch and any former custom action. Have the owner revoke only legacy-only tokens, remove their Pipedream and GitHub secret bindings, and remove the retired webhook or app grants once dependencies have been checked. Review legacy log retention. Confirm the active Apps Script token still writes the schedule and that the retired trigger no longer runs. Remove obsolete workflow definitions in a separate reviewed PR after the retirement is confirmed.

## Verification and pilot readiness

- Node tests cover Apps Script V8 packaging with simulated Google services, queue processing, retries, schedule writes with SHA checks, staging isolation, and the public/private boundary. The synthetic security tests exercise forced-added exports, unauthorized fields and scanner redaction. Python tests cover legacy extraction and index integrity. Chromium smoke tests cover the TV and mobile display, Chicago rollover, navigation, fallback behavior and archive reads. Actionlint and shell parsing cover workflow syntax without running either legacy workflow.
- The hardening is ready for draft review and an owner-run staging check. Start the personal MVP pilot after deploying the updated package to the approved Apps Script project and confirming a write through the owner-approved publishing path through Pages and Fully Kiosk. Existing GitHub metadata shows a successful build before the hardening. The audit exercised no live write, credential, branch-rule, legacy workflow or deployment change.
