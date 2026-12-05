import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from tools import extract_legacy

ROOT = Path(__file__).resolve().parents[1]


class LegacyExtraction(unittest.TestCase):
    def test_nested_shells_notes_aliases_names_and_units(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "2026-03-07.html"
            path.write_text("""
                <title>WOD: 2026-03-07 — Sample Team Workout</title>
                <html><body><div class="wod-content"><html><head>
                <style>h2 { color: blue }</style></head><body>
                <h1>Today's WOD</h1><div class='section'>
                <h2>Work</h2><p>3 rounds</p><h3>Window One</h3>
                <ol><li><b>Front squats</b>: 5×3 @ 75–80% (120 lb)</li>
                <li>12/10 calories Echo Bike or 250 m Row</li></ol>
                <div class='notes'><p><strong>Coach:</strong> Pace it &amp; breathe.</p></div>
                <script>bad();</script></div></body></html></div></body></html>
            """, encoding="utf-8")
            result = extract_legacy.extract(path, ["Sample Team Workout", "Prior Draft"])
        self.assertEqual(result["source"], "wods/2026-03-07.html")
        self.assertEqual(result["id"], "legacy-2026-03-07")
        self.assertEqual(result["status"], "unconfirmed_historical")
        self.assertEqual(result["title"], "Sample Team Workout")
        self.assertIn("conflicting_title_sources", result["review"])
        self.assertIn("nested_section", result["review"])
        section = result["sections"][0]
        self.assertEqual(section["lines"][2]["movementIds"], ["front-squat"])
        self.assertEqual(section["lines"][2]["prescription"],
                         {"sets": "5", "reps": "3", "percent": "75–80%", "weight": "120 lb"})
        self.assertEqual(section["lines"][3]["movementIds"], ["bike", "row"])
        self.assertEqual(section["notes"], ["Coach: Pace it & breathe."])
        self.assertNotIn("bad()", json.dumps(result))

    def test_empty_fragment_is_flagged_without_fabricating_movements(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "2026-01-15.html"
            path.write_text("<h2>Unnamed program</h2>", encoding="utf-8")
            result = extract_legacy.extract(path, [])
        self.assertIn("missing_title", result["review"])
        self.assertIn("missing_section_content", result["review"])
        self.assertEqual(result["sections"][0]["lines"], [])

    def test_archive_import_is_repeatable_and_all_rows_pass_queue_validation(self):
        first, summary, index = extract_legacy.export(ROOT)
        second, _, _ = extract_legacy.export(ROOT)
        self.assertEqual(first, second)
        self.assertEqual(summary["archiveFiles"], len(index))
        self.assertEqual(summary["archiveOptions"], 69)
        self.assertEqual(summary["reviewCounts"]["duplicate_archive_options"], 3)
        self.assertEqual(len({item["requestId"] for item in first}), len(first))
        script = """
          const fs = require('node:fs');
          const queue = require('./apps-script/Queue');
          for (const req of JSON.parse(fs.readFileSync(0, 'utf8'))) queue.parseRequest(JSON.stringify(req));
        """
        subprocess.run(["node", "-e", script], cwd=ROOT, input=json.dumps(first), text=True, check=True)
        with (ROOT / "display/data/legacy.json").open() as data:
            self.assertEqual(json.load(data), index)
