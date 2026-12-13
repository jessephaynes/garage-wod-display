const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const display = require('./fixtures/staging.json').request.payload.display;

const root = join(__dirname, '..');
const schedule = 'display/data/schedule.json';

function scratchRepo(t) {
  const repo = mkdtempSync(join(tmpdir(), 'carl-security-test-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', repo]);
  return repo;
}

function stage(repo, ...paths) {
  execFileSync('git', ['add', '-f', '--', ...paths], { cwd: repo });
}

test('the index check rejects forced-added private exports and unauthorized schedule content', t => {
  const repo = scratchRepo(t);
  const schedulePath = join(repo, schedule);
  const writeSchedule = workout => writeFileSync(schedulePath, JSON.stringify({ schemaVersion: 1, workouts: [workout] }));
  const check = () => spawnSync(process.execPath, [join(root, 'tools/check-privacy.js')], { cwd: repo, encoding: 'utf8' });
  copyFileSync(join(root, '.gitignore'), join(repo, '.gitignore'));
  mkdirSync(join(repo, 'display/data'), { recursive: true });
  writeSchedule(display);
  stage(repo, '.gitignore', schedule);
  assert.equal(check().status, 0);

  const marker = 'synthetic-private-marker';
  writeSchedule({ ...display, injuryHistory: marker });
  assert.equal(check().status, 0, 'an unstaged edit is outside the index check');
  stage(repo, schedule);
  writeSchedule(display);
  const badSchedule = check();
  assert.equal(badSchedule.status, 1);
  assert.match(badSchedule.stderr, /fails the public workout contract/);
  assert.doesNotMatch(badSchedule.stderr, new RegExp(marker));

  stage(repo, schedule);
  const privatePath = `${marker}.xlsx`;
  writeFileSync(join(repo, privatePath), 'synthetic workbook export');
  stage(repo, privatePath);
  const badPath = check();
  assert.equal(badPath.status, 1);
  assert.match(badPath.stderr, /indexed file\(s\) match \.gitignore/);
  assert.doesNotMatch(badPath.stderr, new RegExp(marker));
});

test('Gitleaks reports synthetic provider and Carl-specific credentials with redaction', { skip: !process.env.CARL_GITLEAKS }, t => {
  const repo = scratchRepo(t);
  const config = join(root, '.gitleaks.toml');
  const token = 'gh' + 'p_' + 'dUT3uYc6Z46Qt8BvThep3zLeqQu3mB0B1QSv';
  const identifier = '0' + 'synthetic-resource-id-does-not-exist';
  const webhook = 'synthetic-endpoint-never-deployed';
  const samples = [
    `token: ${token}`,
    `CARL_SPREADSHEET_ID=${identifier}`,
    `https://${webhook}.m.pipedream.net`,
    `https://script.google.com/macros/s/${identifier}/exec`
  ];
  writeFileSync(join(repo, 'synthetic.txt'), samples.join('\n') + '\n');
  stage(repo, 'synthetic.txt');
  const report = join(repo, 'report.json');
  const scan = spawnSync(process.env.CARL_GITLEAKS, ['git', '--staged', '--config', config, '--no-banner',
    '--redact=100', '--report-format=json', '--report-path', report], { cwd: repo, encoding: 'utf8' });
  assert.equal(scan.status, 1);
  const redacted = readFileSync(report, 'utf8');
  const ruleIds = JSON.parse(redacted).map(finding => finding.RuleID);
  for (const id of ['github-pat', 'carl-private-configuration', 'carl-pipedream-webhook', 'carl-google-resource-link']) {
    assert.ok(ruleIds.includes(id), `missing finding for ${id}`);
  }
  for (const value of [token, identifier, webhook]) {
    assert.equal((redacted + scan.stdout + scan.stderr).includes(value), false);
  }
});
