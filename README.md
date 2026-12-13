# Carl · Garage WOD

Carl 2.0 keeps equipment, training history and results in private Google Sheets. A scheduled Apps Script queue publishes structured prescriptions to the TV board at `/display/`. The original garage home page and archive remain available during staging.

- [Architecture and audit](docs/ARCHITECTURE.md)
- [CarlProd data model](docs/DATA_MODEL.md)
- [Workout and queue contract](docs/WORKOUT_SCHEMA.md)
- [Staging, authentication and cutover](docs/DEPLOYMENT.md)
- [Data governance, pre-commit checks and pre-production audit](docs/SECURITY.md)
- [Legacy import and review](docs/LEGACY_IMPORT.md)
- [Roadmap](docs/ROADMAP.md)

## Develop locally

Run `node --test tests/*.test.js` and `python3 -m unittest discover -s tests`. Set `CARL_GITLEAKS=gitleaks` with Gitleaks on `PATH` to include the scanner regression. For browser checks, serve the checkout on loopback with `python3 -m http.server 3000 --bind 127.0.0.1` and run `python3 tests/browser_smoke.py` with Chromium and Python Playwright available. The browser checks inject synthetic workouts.

Run `tools/package-apps-script.sh` to prepare the manifest and Apps Script files using the same validator as the display.
