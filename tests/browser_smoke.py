"""Run against a local static server with Playwright and Chromium installed."""
import argparse
import copy
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

FIXTURE = Path(__file__).parent / "fixtures" / "staging.json"
WORKOUT = json.loads(FIXTURE.read_text(encoding="utf-8"))["request"]["payload"]["display"]
CHICAGO_DAY = datetime(2030, 11, 3, 5, 1, tzinfo=timezone.utc)
TV = {"width": 1920, "height": 1080}


def exercise(browser, url, screenshots):
    today = copy.deepcopy(WORKOUT)
    today["sections"][2]["movements"].append({"movementId": "bike", "name": "Bike", "calories": 12})
    tomorrow = {**today, "id": "next", "date": "2030-11-04", "title": "Tomorrow Circuit"}
    data = {"schemaVersion": 1, "workouts": [today, tomorrow]}
    errors = []
    requests = []
    page = browser.new_page(viewport=TV, timezone_id="Asia/Tokyo")
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(request.url))
    page.clock.install(time=CHICAGO_DAY)
    page.route("**/data/schedule.json", lambda route: route.fulfill(json=data))
    assert page.goto(url).ok
    expect(page.get_by_role("heading", name="Steel Circuit")).to_be_visible()
    expect(page.locator("#today-link")).to_have_attribute("aria-current", "page")
    expect(page.locator("#board-date")).to_have_attribute("datetime", "2030-11-03")
    expect(page.get_by_text("Tomorrow Circuit")).to_have_count(0)
    expect(page.get_by_text("Stimulus ·")).to_be_visible()
    expect(page.get_by_text("5 × 6 · 35 lb")).to_be_visible()
    expect(page.get_by_text("14 min AMRAP")).to_be_visible()
    expect(page.get_by_text("12 cal Bike")).to_be_visible()
    expect(page.get_by_text("Synthetic staging marker", exact=False)).to_have_count(0)
    expect(page.locator("#archive-view")).to_be_hidden()
    assert not any(request.endswith("/data/legacy.json") for request in requests)
    warmup, strength, metcon, accessory = [card.bounding_box() for card in page.locator(".section-card").all()]
    assert warmup["y"] == strength["y"] and warmup["x"] < strength["x"]
    assert metcon["width"] == accessory["width"] and metcon["width"] > 2 * warmup["width"]
    assert accessory["y"] + accessory["height"] <= TV["height"]
    capture(page, screenshots, "carl-today-structured")

    page.locator("#archive-link").focus()
    page.keyboard.press("Enter")
    expect(page.get_by_role("heading", name="Workout archive")).to_be_visible()
    expect(page.locator("#archive-view")).to_be_focused()
    expect(page.locator("#workout-view")).to_be_hidden()
    expect(page.locator("#archive-list li")).to_have_count(8)
    expect(page.locator("#archive-list a").first).to_contain_text("Steel Circuit")
    expect(page.get_by_text("Tomorrow Circuit")).to_have_count(0)
    capture(page, screenshots, "carl-archive")
    page.get_by_role("button", name="Show more workouts").click()
    expect(page.locator("#archive-list li")).to_have_count(16)
    expect(page.locator("#archive-list a").nth(8)).to_be_focused()

    page.locator("#archive-list a").first.click()
    expect(page.get_by_role("heading", name="Steel Circuit")).to_be_visible()
    expect(page.get_by_text("Sunday, November 3, 2030")).to_be_visible()
    expect(page.locator("#archive-link")).to_have_attribute("aria-current", "page")
    page.go_back()
    expect(page.get_by_role("heading", name="Workout archive")).to_be_visible()
    page.locator("#archive-list a").filter(has_text="Front Rack Grind").click()
    expect(page.get_by_role("heading", name="Front Rack Grind")).to_be_visible()
    expect(page.get_by_role("heading", name="Part A — Warm-Up")).to_be_visible()
    expect(page.get_by_text("70–75%", exact=True)).to_be_visible()
    expect(page.get_by_role("link", name="Original workout")).to_have_attribute("href", "../wods/2026-08-24.html")
    expect(page.get_by_text("Back to Main Page", exact=False)).to_have_count(0)
    expect(page.locator("iframe")).to_have_count(0)
    capture(page, screenshots, "carl-legacy")

    page.locator("#today-link").click()
    expect(page.get_by_role("heading", name="Steel Circuit")).to_be_visible()

    page.clock.fast_forward(24 * 3600 * 1000 + 58 * 60000)
    expect(page.get_by_role("heading", name="Steel Circuit")).to_be_visible()
    page.clock.fast_forward("01:01")
    expect(page.get_by_role("heading", name="Tomorrow Circuit")).to_be_visible()

    page.set_viewport_size({"width": 390, "height": 844})
    expect(page.get_by_role("heading", name="Tomorrow Circuit")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    cards = page.locator(".section-card")
    assert cards.nth(0).bounding_box()["width"] == cards.nth(2).bounding_box()["width"]
    assert cards.nth(0).bounding_box()["y"] < cards.nth(1).bounding_box()["y"]
    assert not errors, errors
    page.close()
    print("PASS TV and mobile layouts, Chicago rollover, archive navigation, and historical workout cards")


def exercise_fallbacks(browser, url, screenshots):
    page = browser.new_page(viewport=TV)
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
    expect(page.locator("#archive-view")).to_be_hidden()
    capture(page, screenshots, "carl-today-empty")
    page.get_by_role("link", name="Browse archive").click()
    expect(page.get_by_role("heading", name="Workout archive")).to_be_visible()
    page.locator("#today-link").click()
    feed["workouts"] = [{**WORKOUT, "title": "<b>Invalid Markup</b>"}]
    assert page.reload().ok
    expect(page.get_by_role("heading", name="Workout unavailable")).to_be_visible()
    page.locator("#archive-link").click()
    expect(page.get_by_role("heading", name="Workout archive")).to_be_visible()
    page.route("**/wods/2026-08-24.html", lambda route: route.fulfill(status=404))
    page.locator("#archive-list a").filter(has_text="Front Rack Grind").click()
    expect(page.get_by_text("The original workout is available via the link above.")).to_be_visible()
    expect(page.get_by_role("link", name="Original workout")).to_be_visible()
    page.close()
    print("PASS safe text rendering, offline retention, empty state, and invalid schedule fallback")


def exercise_varied_workout(browser, url):
    wide = copy.deepcopy(WORKOUT)
    first, second, metcon, last = wide["sections"]
    metcon["title"] = "Sustained intervals across multiple stations"
    metcon["instructions"] = ["Alternate starting stations and rest between intervals."]
    movement = metcon["movements"][0]
    movement.update(name="A long movement name that must wrap on a narrow screen",
                    durationSeconds=75, intervalSeconds=180, timeCapSeconds=240, restSeconds=0)
    wide["sections"] = [first, metcon, second, last]
    page = browser.new_page(viewport={"width": 320, "height": 760})
    page.clock.install(time=CHICAGO_DAY)
    page.route("**/data/schedule.json", lambda route: route.fulfill(json={"schemaVersion": 1, "workouts": [wide]}))
    assert page.goto(url).ok
    expect(page.get_by_text("1:15 · 4 min cap · Every 3 min · Rest 0 sec")).to_be_visible()
    expect(page.locator(".section-card")).to_have_count(4)
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    page.set_viewport_size(TV)
    cards = page.locator(".section-card")
    assert cards.first.bounding_box()["width"] == cards.nth(2).bounding_box()["width"]
    page.goto(url + "?date=2026-07-18")
    expect(page.get_by_role("heading", name=re.compile("Window 2"))).to_be_visible()
    page.close()
    print("PASS alternate section order, long prescriptions, and historical subheadings")


def capture(page, screenshots, name):
    if screenshots:
        page.evaluate("document.fonts.ready")
        page.screenshot(path=str(screenshots / (name + ".png")), full_page=True)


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
        exercise_fallbacks(browser, args.url, args.screenshots)
        exercise_varied_workout(browser, args.url)
        browser.close()


if __name__ == "__main__":
    main()
