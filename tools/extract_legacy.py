#!/usr/bin/env python3
"""Extract private queue requests from legacy workout HTML without executing it."""
import argparse
from collections import Counter
from datetime import date
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import unicodedata

ARCHIVE_NAME = re.compile(r"\d{4}-\d{2}-\d{2}\.html")
VOID = frozenset("area base br col embed hr img input link meta param source track wbr".split())
IGNORE = frozenset({"script", "style", "iframe", "template", "noscript"})
BLOCKS = frozenset({"title", "h1", "h2", "h3", "h4", "li", "p"})
ALIASES = {
    "abmat-sit-up": r"ab\s?mat sit ups?",
    "air-squat": r"air squats?",
    "back-squat": r"back squats?",
    "bench-press": r"bench press",
    "bike": r"(?:echo|assault) bike|bike erg|air bike",
    "box-jump": r"box jumps?(?! overs?)",
    "box-jump-over": r"box jump overs?",
    "box-step-over": r"box step overs?",
    "burpee": r"burpees?(?! box)",
    "chest-to-bar": r"chest to bar(?: pull ups?)?|c2b",
    "clean-and-jerk": r"clean(?:s)? (?:and )?jerks?",
    "deadlift": r"deadlifts?",
    "double-under": r"double unders?|du(?:s)?",
    "front-squat": r"front squats?",
    "ghd-sit-up": r"ghd sit ups?",
    "handstand-walk": r"handstand walks?",
    "jump-rope": r"jump rope|single unders?",
    "kettlebell-swing": r"(?:kb|kettlebell) swings?",
    "power-clean": r"power cleans?",
    "power-snatch": r"power snatches?|power snatch",
    "pull-up": r"(?:strict |kipping )?pull ups?",
    "push-jerk": r"push jerks?",
    "push-press": r"push press(?:es)?",
    "push-up": r"push ups?",
    "ring-dip": r"ring dips?",
    "ring-row": r"ring rows?",
    "romanian-deadlift": r"(?:romanian deadlifts?|rdls?)",
    "row": r"echo row|rowerg|row(?:ing)?",
    "run": r"run(?:ning)?",
    "sandbag-clean": r"(?:sandbag|sb) cleans?",
    "ski": r"ski(?:\s?erg)?",
    "snatch": r"snatches?|snatch",
    "split-jerk": r"split jerks?",
    "squat-clean": r"squat cleans?",
    "strict-press": r"strict press(?:es)?",
    "thruster": r"thrusters?",
    "toes-to-bar": r"toes to bar|ttb",
    "walking-lunge": r"walking lunges?",
    "wall-ball": r"wall balls?",
    "wall-walk": r"wall walks?",
}
MATCHERS = {key: re.compile(r"\b(?:" + value + r")\b") for key, value in ALIASES.items()}
NUM = r"\d+(?:\.\d+)?"
AMOUNT = rf"{NUM}(?:\s*[-–—/]\s*{NUM})?"
PRESCRIPTIONS = {
    "rounds": re.compile(rf"\b({AMOUNT}\s*rounds?)\b", re.I),
    "duration": re.compile(rf"\b({AMOUNT}[\s-]*(?:minutes?|min|seconds?|secs?|s))\b", re.I),
    "calories": re.compile(rf"\b({AMOUNT}\s*cal(?:ories|s)?)\b", re.I),
    "distance": re.compile(rf"\b({AMOUNT}\s*(?:km|mi|m|meters?|ft|feet))\b", re.I),
    "weight": re.compile(rf"\b({AMOUNT}\s*(?:lbs?|kgs?))\b", re.I),
    "percent": re.compile(rf"\b({AMOUNT}\s*%)"),
    "reps": re.compile(rf"\b({AMOUNT}\s*reps?)\b", re.I),
    "sets": re.compile(rf"\b({AMOUNT}\s*sets?)\b", re.I),
}
SET_REPS = re.compile(rf"\b({AMOUNT})\s*[×x]\s*({AMOUNT})(?![:\d])", re.I)
LEADING = re.compile(rf"^({AMOUNT})\s+([\w-]+)")


def plain(value):
    return " ".join(value.split()).strip()


class WorkoutParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.blocks = []

    def handle_starttag(self, tag, attrs):
        classes = dict(attrs).get("class") or ""
        notes = "notes" in classes.split() or any(frame[2] for frame in self.stack)
        hidden = tag in IGNORE or any(frame[3] for frame in self.stack)
        if tag == "br":
            self.handle_data(" ")
        if tag not in VOID:
            if tag in {"li", "p"} and self.stack and self.stack[-1][0] == tag:
                self.handle_endtag(tag)
            self.stack.append((tag, [], notes, hidden))

    def handle_data(self, data):
        if self.stack and self.stack[-1][3]:
            return
        for tag, parts, _, _ in self.stack:
            if tag in BLOCKS:
                parts.append(data)

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            if self.stack[index][0] == tag:
                while len(self.stack) > index:
                    node, parts, notes, hidden = self.stack.pop()
                    value = plain("".join(parts))
                    if node in BLOCKS and value and not hidden:
                        self.blocks.append((node, value, notes))
                break

    def close(self):
        super().close()
        while self.stack:
            self.handle_endtag(self.stack[-1][0])


class ArchiveParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.titles = {}
        self.active = None

    def handle_starttag(self, tag, attrs):
        path = dict(attrs).get("value") or ""
        if tag == "option" and path.startswith("wods/") and ARCHIVE_NAME.fullmatch(path[5:]):
            self.active = path[5:-5]
            self.parts = []

    def handle_data(self, data):
        if self.active:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "option" and self.active:
            title = re.sub(r"\s+\(\d{2}-\d{2}-\d{4}\)$", "", plain("".join(self.parts))).strip().rstrip(":")
            self.titles.setdefault(self.active, []).append(title)
            self.active = None


def movement_ids(line):
    normalized = re.sub(r"[‐‑–—-]", " ", unicodedata.normalize("NFKC", line.casefold()))
    matches = sorted(
        (match.start(), -len(match[0]), key, match.end())
        for key, pattern in MATCHERS.items()
        for match in pattern.finditer(normalized)
    )
    selected = []
    end = 0
    for start, _, key, stop in matches:
        if start >= end:
            if key not in selected:
                selected.append(key)
            end = stop
    return selected


def extract_line(line):
    moves = movement_ids(line)
    prescription = {}
    for field, matcher in PRESCRIPTIONS.items():
        match = matcher.search(line)
        if match:
            prescription[field] = match[1]
    sets_reps = SET_REPS.search(line)
    if sets_reps:
        prescription.update(sets=sets_reps[1], reps=sets_reps[2])
    leading = LEADING.match(line)
    unit_found = any(key in prescription for key in ("duration", "calories", "distance", "rounds", "sets"))
    if leading and moves and not unit_found and "reps" not in prescription:
        prescription["reps"] = leading[1]
    result = {"text": line, "movementIds": moves}
    if prescription:
        result["prescription"] = prescription
    return result


def extract(path, archive_titles):
    day = date.fromisoformat(path.stem).isoformat()
    parser = WorkoutParser()
    parser.feed(path.read_text(encoding="utf-8-sig"))
    parser.close()
    wrapper_title = next((value.split(" — ", 1)[1].strip().rstrip(":") for tag, value, _ in parser.blocks
                          if tag == "title" and value.startswith(f"WOD: {day} — ")), "")
    document_title = next((value.split(" — ", 1)[1] for tag, value, _ in parser.blocks
                           if tag == "h1" and value.casefold().startswith("today's wod — ")), "")
    candidates = [value for value in [wrapper_title, *archive_titles, document_title] if value]
    title = candidates[0] if candidates else day
    review = set()
    if not candidates:
        review.add("missing_title")
    if len({name.casefold().rstrip(":") for name in candidates}) > 1:
        review.add("conflicting_title_sources")
    if len(archive_titles) > 1:
        review.add("duplicate_archive_options")
    if not archive_titles:
        review.add("missing_archive_option")
    sections = []
    current = None
    for tag, value, notes in parser.blocks:
        if tag == "h2":
            current = {"title": value, "lines": [], "notes": []}
            sections.append(current)
        elif tag in {"h3", "h4", "li", "p"}:
            if current is None:
                current = {"title": "Unlabeled section", "lines": [], "notes": []}
                sections.append(current)
                review.add("unlabeled_section")
            if notes:
                current["notes"].append(value)
            else:
                current["lines"].append(extract_line(value))
                if tag in {"h3", "h4"}:
                    review.add("nested_section")
    if not sections or any(not s["lines"] for s in sections):
        review.add("missing_section_content")
    lines = [line for section in sections for line in section["lines"]]
    if not any(line["movementIds"] for line in lines):
        review.add("no_recognized_movements")
    if any(len(line["movementIds"]) > 1 or re.search(r"\d+\s*/\s*\d+", line["text"]) for line in lines):
        review.add("alternatives_or_multiple_prescriptions")
    if any("reps" in line.get("prescription", {}) and not line["movementIds"] for line in lines):
        review.add("unmapped_rep_line")
    return {"id": f"legacy-{day}", "date": day, "title": title, "source": f"wods/{path.name}",
            "status": "unconfirmed_historical", "sections": sections, "review": sorted(review)}


def export(root):
    parser = ArchiveParser()
    listing = root / "archive_list.txt"
    if listing.is_file():
        parser.feed(listing.read_text(encoding="utf-8"))
    paths = sorted(path for path in (root / "wods").glob("*.html") if ARCHIVE_NAME.fullmatch(path.name))
    records = [extract(path, parser.titles.get(path.stem, [])) for path in paths]
    requests = [{"schemaVersion": 1, "requestId": record["id"], "kind": "import_legacy", "payload": record} for record in records]
    summary = {
        "archiveFiles": len(records),
        "archiveOptions": sum(map(len, parser.titles.values())),
        "sections": sum(len(item["sections"]) for item in records),
        "recognizedMovementLines": sum(bool(line["movementIds"]) for item in records for section in item["sections"] for line in section["lines"]),
        "flaggedRecords": sum(bool(item["review"]) for item in records),
        "reviewCounts": dict(sorted(Counter(reason for item in records for reason in item["review"]).items())),
        "orphanedArchiveOptions": sorted(set(parser.titles) - {item["date"] for item in records}),
        "manualReview": [{"date": item["date"], "source": item["source"], "issues": item["review"]} for item in records if item["review"]],
    }
    index = [{"date": item["date"], "title": item["title"]} for item in reversed(records)]
    return requests, summary, index


def main():
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    options.add_argument("--output", type=Path, help="Private directory for import JSONL and review report")
    options.add_argument("--display-index", type=Path, help="Optional public index of the existing titles and dates")
    args = options.parse_args()
    requests, summary, index = export(args.root)
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
        with (args.output / "legacy-queue.jsonl").open("w", encoding="utf-8") as output:
            for request in requests:
                row = json.dumps(request, ensure_ascii=False, separators=(",", ":"))
                if len(row) > 42000:
                    raise ValueError(f"Review oversized legacy record {request['requestId']}")
                output.write(row + "\n")
        (args.output / "legacy-review.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    if args.display_index:
        args.display_index.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
