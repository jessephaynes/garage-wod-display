# Legacy archive audit and import

The extractor reads the surviving 66 dated HTML files from November 11, 2025 through August 24, 2026. It finds 262 sections and 775 lines with recognized movement names. The archive dropdown has 69 entries for 66 unique dates, with no orphaned paths. The HTML includes nested full-page wrappers, plain fragments, single- and double-quoted section classes, list and paragraph instructions, and nested conditioning headings.

| Review issue | Records |
| --- | ---: |
| Alternatives or more than one prescription in the same line | 53 |
| A rep-bearing line without a normalized movement | 48 |
| Conflicting titles across document or archive sources | 9 |
| Duplicate date in the archive dropdown | 3 |
| Nested interval headings flattened into ordered section lines | 1 |

A total of 63 records carry at least one review flag. Some flags can apply to several lines of the same record. The extractor preserves full lines, title and original date/path. Ranges and alternatives remain literal. A name match indicates recognizable wording and may also cover instructions or substitutions. Extracted values never count as actual results.

Review the duplicate-date entries first. Both title variants for May 24 and July 27, 2026 point to the same surviving filename. July 18, 2026 has repeated entries and nested interval headings. The [baseline](https://github.com/jessephaynes/garage-wod-display/commit/ef82fccbc518065dd8a78e14cc215f33c6d4628d) history includes earlier file revisions. Use `git log -- wods/YYYY-MM-DD.html` to locate older versions and inspect the required source before importing any separate session.

## Repeatable import

1. Run `python3 tools/extract_legacy.py --output .carl-private/legacy`. Inspect `legacy-review.json` for exact dates and paths. Review source HTML when a flag affects interpretation. Only the titles-only display index is generated into a tracked location when explicitly passing `--display-index display/data/legacy.json`.
2. After verifying the staging workbook, append each approved JSON line as a literal string to column A on Queue. Batch appends can use the [literal connector request](DEPLOYMENT.md#connector-append-and-verification) or the private spreadsheet UI using plain-text cells. Review logs and row counts after the queue drains.
3. The stable request and record ID is `legacy-YYYY-MM-DD`. An identical import is safe to repeat. If it changes an already accepted legacy record, it is rejected for review. Corrections to private history require an intentional migration with a source reference. Confirm completion only when the user explicitly reports it and submit a separate result.
