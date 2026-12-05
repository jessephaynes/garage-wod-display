# Working on Carl

Carl programs garage workouts from private training history and publishes the daily prescription to a read-only TV display.

- Preserve the archived HTML and the legacy rollback commit. Keep the legacy route and workflows available until the owner approves cutover.
- Keep CarlProd, personal records, actual results, athlete profiles and equipment inventories private. Use synthetic data for code, fixtures, logs supplied for review and staging publication. Store credential values and spreadsheet identifiers in Apps Script Properties. Use the existing automation identity where the service supports it.
- Keep the workout model versioned and flexible. Validate queue inputs and explicitly project the public fields. Build display content with text nodes. Treat a published prescription as planned training until the user reports a result.
- Use America/Chicago for calendar decisions and ISO UTC timestamps for events. Keep identifiers stable, additions repeatable, accepted revisions immutable and migrations additive.
- Keep all packaged `.gs` code, including the shared display model, compatible with the Google Apps Script V8 runtime. Use ES2018 syntax as a conservative project baseline. Keep Node and browser APIs out of Apps Script execution paths and use Google services for server-side date formatting, encoding and HTTP. Run the packaged compatibility regression test and distinguish local checks from verification in a staging Apps Script project.
- Prefer standard libraries and straightforward code. Run `node --test tests/*.test.js` and `python3 -m unittest discover -s tests` before submission. Use staging data and a staging GitHub branch for live tests.
- Make routine design, implementation, testing and draft PR decisions independently. Follow [deployment](docs/DEPLOYMENT.md) for staging and rollback. The owner approves new accounts or costs, destructive data changes, ownership transfers, expanded permissions, production deployment and disabling existing integrations.
