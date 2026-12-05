"""Run against a local static server with Playwright and Chromium installed."""
import argparse
import copy
import json
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

FIXTURE = Path(__file__).parent / "fixtures" / "staging.json"
WORKOUT = json.loads(FIXTURE.read_text(encoding="utf-8"))["request"]["payload"]["display"]
CHICAGO_DAY = datetime(2030, 11, 3, 5, 1, tzinfo=timezone.utc)


def exercise(browser, url, screenshots):
    today = copy.deepcopy(WORKOUT)
    tomorrow = {**today, "id": "next", "date": "2030-11-04", "title": "Tomorrow Circuit"}
    data = {"schemaVersion": 1, "workouts": [today, tomorrow]}
    errors = []
    page = browser.new_page(viewport={"width": 1440, "height": 900}, timezone_id="Asia/Tokyo")
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.clock.install(time=CHICAGO_DAY)
    page.route("**/data/schedule.json", lambda route: route.fulfill(json=data))
    assert page.goto(url).ok
    expect(page.get_by_role("heading", name="Steel Circuit")).to_be_visible()
    expect(page.get_by_text("Today’s workout", exact=True)).to_be_visible()
    expect(page.get_by_text("Sunday, November 3, 2030")).to_be_visible()
    expect(page.get_by_text("Tomorrow Circuit")).to_have_count(0)
    expect(page.get_by_role("heading", name="Coaching notes").first).to_be_visible()
    expect(page.get_by_text("5 × 6 · 35 lb")).to_be_visible()
    expect(page.get_by_text("Synthetic staging marker", exact=False)).to_have_count(0)
    expect(page.get_by_role("button", name="Show more workouts")).to_be_visible()
    if screenshots:
        page.screenshot(path=str(screenshots / "carl-tv.png"))

    page.clock.fast_forward(24 * 3600 * 1000 + 58 * 60000)
    expect(page.get_by_role("heading", name="Steel Circuit")).to_be_visible()
    page.clock.fast_forward("01:01")
    expect(page.get_by_role("heading", name="Tomorrow Circuit")).to_be_visible()

    page.set_viewport_size({"width": 390, "height": 844})
    expect(page.get_by_role("heading", name="Tomorrow Circuit")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    if screenshots:
        page.screenshot(path=str(screenshots / "carl-mobile.png"))
    archived = page.locator("#archive-list a").filter(has_text="Front Rack Grind")
    expect(archived).to_have_count(1)
    archived.click()
    expect(page.get_by_role("heading", name="Front Rack Grind")).to_be_visible()
    expect(page.locator("iframe")).to_have_attribute("sandbox", "")
    expect(page.frame_locator("iframe").get_by_role("heading", name="Part A — Warm-Up")).to_be_visible()
    assert not errors, errors
    page.close()
    print("PASS TV and mobile layouts, Chicago rollover, and sandboxed legacy navigation")


def exercise_fallbacks(browser, url):
    page = browser.new_page()
    page.clock.install(time=CHICAGO_DAY)
    workouts = [copy.deepcopy(WORKOUT)]
    workouts[0]["title"] = "Fixture &lt;img src=x&gt;"
    feed = {"schemaVersion": 1, "workouts": workouts}
    broken = False

    def respond(route):
        if broken:
            route.fulfill(status=503)
        else:
            route.fulfill(json=feed)

    page.route("**/data/schedule.json", respond)
    assert page.goto(url).ok
    expect(page.get_by_role("heading", name="Fixture &lt;img src=x&gt;")).to_be_visible()
    expect(page.locator("#workout img")).to_have_count(0)
    broken = True
    page.clock.fast_forward("01:01")
    expect(page.get_by_role("heading", name="Fixture &lt;img src=x&gt;")).to_be_visible()
    expect(page.get_by_text("Refresh delayed.", exact=False)).to_be_visible()
    broken = False
    feed["workouts"] = []
    page.clock.fast_forward("01:01")
    expect(page.get_by_role("heading", name="No workout scheduled")).to_be_visible()
    feed["workouts"] = [{**WORKOUT, "title": "<b>Invalid Markup</b>"}]
    assert page.reload().ok
    expect(page.get_by_role("heading", name="Workout unavailable")).to_be_visible()
    expect(page.get_by_role("heading", name="Workout archive")).to_be_visible()
    page.close()
    print("PASS safe text rendering, offline retention, empty state, and invalid schedule fallback")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", nargs="?", default="http://127.0.0.1:3000/display/")
    parser.add_argument("--chromium", default="/usr/bin/chromium")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium)
        exercise(browser, args.url, args.screenshots)
        exercise_fallbacks(browser, args.url)
        browser.close()


if __name__ == "__main__":
    main()
