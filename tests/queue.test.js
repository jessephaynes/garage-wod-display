const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../display/model');
const q = require('../apps-script/Queue');
const { CARL_TABLES, initializeCarlSpreadsheet, createCarlStore } = require('../apps-script/Store');
const createGitHub = require('../apps-script/GitHub');
const { Spreadsheet } = require('./sheets-mock');
const fixture = require('./fixtures/staging.json');

const before = new Date('2030-11-03T04:59:59Z');
const due = new Date('2030-11-03T05:00:01Z');
const publish = fixture.request;
const plan = publish.payload.display;

function harness() {
  const db = new Spreadsheet();
  initializeCarlSpreadsheet(db, before);
  for (const item of fixture.equipment) db.getSheetByName('Equipment').appendRow([item.id, 'garage', JSON.stringify(item)]);
  for (const item of fixture.movements) db.getSheetByName('Movements').appendRow([item.id, JSON.stringify(item)]);
  const server = simulatedGitHub();
  const github = createGitHub({ repo: 'demo/garage', token: 'synthetic', branch: 'carl-stage', mode: 'staging' }, server, m, q);
  return {
    db, server,
    enqueue(req) {
      const sheet = db.getSheetByName('Queue');
      sheet.appendRow([typeof req === 'string' ? req : JSON.stringify(req)]);
      return sheet.getLastRow();
    },
    drain(instant, publisher = github) {
      const store = this.store();
      for (const row of store.queueRows()) q.process(row, { store, github: publisher, today: m.calendarDate }, instant);
      return store;
    },
    status(row) { return db.getSheetByName('Queue').rows[row - 1][2]; },
    store() { return createCarlStore(db, () => {}); }
  };
}

function simulatedGitHub() {
  const initial = m.canonical({ schemaVersion: 1, workouts: [] }) + '\n';
  const server = {
    raw: initial,
    requests: [],
    statuses: [],
    responseHeaders: {},
    sha: 'a'.repeat(40),
    encode: raw => Buffer.from(raw).toString('base64'),
    decode: raw => Buffer.from(raw, 'base64').toString('utf8'),
    fetch(url, options) {
      this.requests.push({ url, options });
      const status = this.statuses.shift() || 200;
      const respond = (code, value) => ({ getResponseCode: () => code,
        getContentText: () => JSON.stringify(value), getAllHeaders: () => this.responseHeaders });
      if (status !== 200) return respond(status, { abuseSecret: 'response-must-never-be-logged' });
      if (options.method === 'get') {
        return respond(200, { type: 'file', sha: this.sha, encoding: 'base64',
          size: Buffer.byteLength(this.raw), content: this.encode(this.raw) });
      }
      const payload = JSON.parse(options.payload);
      if (payload.sha !== this.sha) return respond(409, {});
      this.raw = this.decode(payload.content);
      this.sha = 'b'.repeat(40);
      return respond(200, {});
    }
  };
  return server;
}

test('initialization is repeatable, supports additive headers and keeps existing data', () => {
  const db = new Spreadsheet({
    Athlete: [['profile_id', 'profile_json'], ['fixture', '{"sentinel":"keep"}']],
    Settings: [['key', 'value'], ['lookback_days', '[2,14]']],
    Untouched: [['user sheet'], ['keep']]
  });
  initializeCarlSpreadsheet(db, before);
  const snapshot = JSON.stringify([...db.sheets].map(([name, sheet]) => [name, sheet.rows]));
  initializeCarlSpreadsheet(db, due);
  assert.equal(JSON.stringify([...db.sheets].map(([name, sheet]) => [name, sheet.rows])), snapshot);
  assert.deepEqual(db.getSheetByName('Athlete').rows[0], CARL_TABLES.Athlete);
  assert.equal(db.getSheetByName('Athlete').rows[1][1], '{"sentinel":"keep"}');
  assert.equal(db.getSheetByName('Untouched').rows[1][0], 'keep');
  assert.equal(createCarlStore(db, () => {}).settings.lookback_days, '[2,14]');
});

test('migration refuses incompatible headers, data under unclaimed columns and unsupported versions', () => {
  for (const tabs of [
    { Workouts: [['user header'], ['keep']] },
    { Athlete: [['profile_id'], ['keep', 'also keep']] },
    { Settings: [['key', 'value'], ['schema_version', '2']] }
  ]) {
    const db = new Spreadsheet(tabs);
    assert.throws(() => initializeCarlSpreadsheet(db, before), /Unexpected column layout|schema version/);
    assert.equal(db.sheets.size, 1);
  }
});

test('malformed, missing, unsafe or formula queue rows are rejected without side effects', () => {
  const h = harness();
  const rows = [
    h.enqueue('{ malformed'),
    h.enqueue({ ...publish, schemaVersion: 2 }),
    h.enqueue({ ...publish, payload: {} }),
    h.enqueue({ ...publish, payload: { ...publish.payload, context: false } }),
    h.enqueue({ ...publish, payload: { ...publish.payload, display: { ...plan, title: '<b>raw mark-up</b>' } } }),
    h.enqueue('=FALSE()')
  ];
  h.drain(due);
  assert.deepEqual(rows.map(row => h.status(row)), rows.map(() => 'rejected'));
  assert.equal(h.server.requests.length, 0);
  assert.equal(h.store().workouts().length, 0);
});

test('private fields at every display level are rejected before a queue publication', () => {
  const h = harness();
  const cases = [
    ['privateNotes', display => display],
    ['timeSeconds', display => display.sections[2]],
    ['actualWeight', display => display.sections[1].movements[0]],
    ['personalRecord', display => display.sections[1].movements[0].weight],
    ['benchmarkScore', display => display.sections[2].movements[0].distance]
  ];
  const rows = cases.map(([field, target]) => {
    const request = JSON.parse(JSON.stringify(publish));
    target(request.payload.display)[field] = 'synthetic-private-field';
    return h.enqueue(request);
  });
  h.drain(due);
  assert.deepEqual(rows.map(row => h.status(row)), rows.map(() => 'rejected'));
  assert.equal(h.server.requests.length, 0);
  assert.equal(h.store().workouts().length, 0);
  assert.deepEqual(JSON.parse(h.server.raw).workouts, []);
});

test('recognizable private text is rejected in a prescription and stays in private context when supplied there', () => {
  const h = harness();
  const contact = 'fictional-athlete@example.invalid';
  const request = JSON.parse(JSON.stringify(publish));
  request.payload.context.privateNotes = contact;
  request.payload.display.sections[0].movements[0].notes = contact;
  const rejected = h.enqueue(request);
  delete request.payload.display.sections[0].movements[0].notes;
  const accepted = h.enqueue(request);
  h.drain(due);
  assert.equal(h.status(rejected), 'rejected');
  assert.equal(h.status(accepted), 'published');
  assert.equal(h.store().workouts()[0].context.privateNotes, contact);
  assert.equal(h.server.raw.includes(contact), false);
  assert.equal(h.db.getSheetByName('Queue').rows[rejected - 1][6].includes(contact), false);
  assert.deepEqual(JSON.parse(h.server.raw).workouts, [plan]);
});

test('future workout is stored privately before Chicago midnight and publish retry is idempotent', () => {
  const h = harness();
  const row = h.enqueue(publish);
  h.drain(before);
  h.drain(before);
  assert.equal(h.status(row), 'scheduled');
  assert.equal(h.db.getSheetByName('Queue').rows[row - 1][3], 0);
  assert.equal(h.store().workouts()[0].status, 'planned');
  assert.equal(h.server.requests.length, 0);
  h.server.statuses.push(200, 409);
  h.drain(due);
  assert.equal(h.status(row), 'retry');
  h.drain(new Date(due.getTime() + 4 * 60000));
  assert.equal(h.server.requests.length, 2);
  h.drain(new Date(due.getTime() + 5 * 60000));
  assert.equal(h.status(row), 'published');
  assert.equal(h.store().workouts()[0].status, 'published');
  assert.equal(h.store().workouts().length, 1);
  const duplicated = h.enqueue(publish);
  h.drain(due);
  assert.equal(h.status(duplicated), 'published');
  assert.equal(h.server.requests.filter(call => call.options.method === 'put').length, 2);
  assert.deepEqual(JSON.parse(h.server.raw), { schemaVersion: 1, workouts: [plan] });
  assert.doesNotMatch(h.server.raw, /Synthetic staging marker|profileId|benchmarkId/);
  assert.match(h.server.requests[0].url, /display\/data\/schedule\.json\?ref=carl-stage$/);
});

test('a lost GitHub response recovers from the already committed public file', () => {
  const h = harness();
  const row = h.enqueue(publish);
  const realFetch = h.server.fetch;
  h.server.fetch = function (url, options) {
    const response = realFetch.call(this, url, options);
    if (options.method === 'put') throw new Error('synthetic network loss after write');
    return response;
  };
  h.drain(due);
  assert.equal(h.status(row), 'retry');
  h.drain(new Date(due.getTime() + 5 * 60000));
  assert.equal(h.status(row), 'published');
  assert.equal(h.server.requests.filter(request => request.options.method === 'put').length, 1);
});

test('a revision supersedes an unpublished future version and retains both private records', () => {
  const h = harness();
  const first = h.enqueue(publish);
  const revision = { ...plan, revision: 2, title: 'Steel Circuit Revised' };
  const second = h.enqueue({ ...publish, requestId: 'staging-r2', payload: { ...publish.payload, display: revision } });
  h.drain(before);
  assert.deepEqual([h.status(first), h.status(second)], ['scheduled', 'scheduled']);
  h.drain(due);
  assert.deepEqual([h.status(first), h.status(second)], ['superseded', 'published']);
  assert.deepEqual(h.store().workouts().map(row => row.status), ['superseded', 'published']);
  assert.deepEqual(JSON.parse(h.server.raw).workouts, [revision]);
});

test('same-day revision preserves private history and earlier retries cannot revert the display', () => {
  const h = harness();
  const first = h.enqueue(publish);
  h.drain(due);
  const revision = { ...plan, revision: 2, title: 'Steel Circuit Revised' };
  const second = h.enqueue({ ...publish, requestId: 'staging-r2', payload: { display: revision } });
  const collision = h.enqueue({ ...publish, requestId: 'wrong-id', payload: { display: { ...plan, id: 'different-session' } } });
  const conflictingReuse = h.enqueue({ ...publish, payload: { display: { ...plan, title: 'Different content' } } });
  const old = h.enqueue(publish);
  h.drain(due);
  assert.deepEqual([h.status(first), h.status(second), h.status(collision), h.status(conflictingReuse), h.status(old)],
    ['published', 'published', 'rejected', 'rejected', 'superseded']);
  assert.equal(h.store().workouts().length, 2);
  assert.deepEqual(JSON.parse(h.server.raw).workouts, [revision]);
});

test('published replacement preserves other dates and rejects inconsistent public revisions', () => {
  const tomorrow = { ...plan, id: 'next-day', date: '2030-11-04' };
  const revised = { ...plan, revision: 2 };
  const data = { schemaVersion: 1, workouts: [plan, tomorrow] };
  assert.deepEqual(JSON.parse(q.publication(data, revised).body).workouts, [revised, tomorrow]);
  assert.equal(q.publication(data, plan).body, undefined);
  assert.throws(() => q.publication(data, { ...plan, title: 'Different' }), /same revision/);
  assert.throws(() => q.publication(data, { ...plan, id: 'another' }), /conflicting workout/);
});

test('network failures exhaust attempts and permanent errors are sanitized', () => {
  const h = harness();
  const row = h.enqueue(publish);
  h.server.statuses.push(503, 503, 503, 503, 503, 503);
  for (let hours = 0; hours < 6; hours++) h.drain(new Date(due.getTime() + hours * 3600000));
  assert.equal(h.status(row), 'failed');
  assert.equal(h.db.getSheetByName('Queue').rows[row - 1][3], 6);
  h.drain(new Date(due.getTime() + 36000000));
  assert.equal(h.server.requests.length, 6);
  const auth = h.enqueue(publish);
  h.server.statuses.push(401);
  h.drain(due);
  assert.equal(h.status(auth), 'failed');
  assert.doesNotMatch(JSON.stringify(h.db.getSheetByName('OpsLog').rows), /response-must-never-be-logged/);
});

test('staging cannot write main and an invalid remote schedule is never overwritten', () => {
  const server = simulatedGitHub();
  const config = { repo: 'demo/garage', token: 'synthetic', mode: 'staging' };
  const dangerous = createGitHub({ ...config, branch: 'main' }, server, m, q);
  assert.throws(() => dangerous.publish(plan), /configuration/);
  assert.equal(server.requests.length, 0);
  server.raw = '{"schemaVersion":1,"workouts":[{"athlete":"private"}]}';
  const staging = createGitHub({ ...config, branch: 'carl-stage' }, server, m, q);
  assert.throws(() => staging.publish(plan), /schedule is invalid/);
  assert.equal(server.requests.length, 1);
});

test('private plans, actual results, correction events, strength and imports never hit GitHub', () => {
  const h = harness();
  const req = (id, kind, payload) => ({ schemaVersion: 1, requestId: id, kind, payload });
  const p = h.enqueue({ ...publish, kind: 'save_workout' });
  const r = { id: 'r1', workoutId: plan.id, workoutRevision: 1, date: plan.date, status: 'partially_completed',
    minutes: 20, movements: [{ movementId: 'row' }], feedback: 'private synthetic feedback' };
  const original = h.enqueue(req('result-first', 'record_result', r));
  const correction = h.enqueue(req('result-correct', 'record_result', { ...r, id: 'r2', supersedesId: r.id, status: 'completed' }));
  const duplicate = h.enqueue(req('result-correct', 'record_result', { ...r, id: 'r2', supersedesId: r.id, status: 'completed' }));
  const strength = h.enqueue(req('strength-first', 'record_strength', { id: 'strength-r1', movementId: 'goblet-squat',
    date: plan.date, kind: 'estimated_1rm', method: 'Epley', resultId: 'r2', load: { value: 68, unit: 'lb' }, reps: 5 }));
  const legacy = { id: 'legacy-2026-03-07', date: '2026-03-07', title: 'Synthetic archive',
    source: 'wods/2026-03-07.html', status: 'unconfirmed_historical', sections: [], review: ['missing_section_content'] };
  const importRow = h.enqueue(req('legacy-2026-03-07', 'import_legacy', legacy));
  const importRepeat = h.enqueue(req('legacy-2026-03-07', 'import_legacy', legacy));
  const external = h.enqueue(req('external-one', 'record_result', { id: 'external-one', date: plan.date,
    externalTitle: 'Short walk', status: 'completed' }));
  h.drain(due);
  assert.deepEqual([p, original, correction, duplicate, strength, importRow, importRepeat, external].map(row => h.status(row)),
    Array(8).fill('saved'));
  assert.equal(h.server.requests.length, 0);
  assert.deepEqual(h.store().results().map(result => result.id), ['r1', 'r2', 'external-one']);
  assert.equal(h.store().records()[0].kind, 'estimated_1rm');
  assert.deepEqual(h.store().workouts().map(row => row.status), ['planned', 'unconfirmed_historical']);
});

test('all six packaged modules avoid newer operators and run with simulated Apps Script services', () => {
  const { execFileSync } = require('node:child_process');
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const packageDir = execFileSync(path.resolve('tools/package-apps-script.sh'), { encoding: 'utf8' }).trim();
  try {
    const db = new Spreadsheet();
    const server = simulatedGitHub();
    const properties = {
      CARL_SPREADSHEET_ID: 'synthetic-sheet',
      CARL_MODE: 'staging',
      CARL_GITHUB_REPO: 'demo/garage',
      CARL_GITHUB_BRANCH: 'carl-stage',
      CARL_GITHUB_TOKEN: 'synthetic-token'
    };
    const triggers = [];
    let currentTime = before;
    const clock = new Proxy(Date, {
      construct: (target, args) => new target(...(args.length ? args : [currentTime])),
      get: (target, key) => key === 'now' ? () => currentTime.getTime() : target[key]
    });
    const context = vm.createContext({
      Date: clock,
      Intl: undefined,
      SpreadsheetApp: { openById: id => {
        assert.equal(id, 'synthetic-sheet');
        return db;
      }, flush() {} },
      PropertiesService: { getScriptProperties: () => ({ getProperty: key => properties[key] }) },
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      ScriptApp: {
        EventType: { CLOCK: 'clock' }, getProjectTriggers: () => triggers,
        newTrigger: name => ({ timeBased: () => ({ everyMinutes: interval => ({ create() {
          assert.equal(interval, 5);
          triggers.push({ getHandlerFunction: () => name, getEventType: () => 'clock' });
        } }) }) })
      },
      UrlFetchApp: { fetch: (url, options) => server.fetch(url, options) },
      Utilities: {
        Charset: { UTF_8: 'UTF-8' },
        formatDate: (value, zone, format) => {
          assert.equal(zone, 'America/Chicago');
          assert.equal(format, 'yyyy-MM-dd');
          return m.calendarDate(value);
        },
        base64Encode: (text, charset) => {
          assert.equal(charset, 'UTF-8');
          return server.encode(text);
        },
        base64Decode: data => Buffer.from(data, 'base64'),
        newBlob: bytes => ({ getDataAsString: charset => {
          assert.equal(charset, 'UTF-8');
          return bytes.toString('utf8');
        } })
      }
    });
    vm.runInContext('Object.fromEntries = undefined; Array.prototype.flatMap = undefined;', context);
    const modules = fs.readdirSync(packageDir).filter(name => name.endsWith('.gs'));
    assert.deepEqual(modules, ['Coach.gs', 'GitHub.gs', 'Main.gs', 'Model.gs', 'Queue.gs', 'Store.gs']);
    for (const name of modules) {
      const source = fs.readFileSync(path.join(packageDir, name), 'utf8');
      assert.doesNotMatch(source, /\?\.(?!\d)|\?\?|\|\|=|&&=/, name + ' uses a newer operator');
      vm.runInContext(source, context, { filename: name });
    }
    context.initializeCarlProd();
    context.installCarlTrigger();
    context.installCarlTrigger();
    assert.equal(triggers.length, 1);
    for (const item of fixture.equipment) db.getSheetByName('Equipment').appendRow([item.id, 'garage', JSON.stringify(item)]);
    for (const item of fixture.movements) db.getSheetByName('Movements').appendRow([item.id, JSON.stringify(item)]);
    const queue = db.getSheetByName('Queue');
    const display = { ...plan, title: 'Démo · Circuit d’acier' };
    const request = JSON.stringify({ ...publish, payload: { ...publish.payload, display } });
    queue.appendRow([request]);
    queue.appendRow(['{ malformed']);
    assert.equal(context.processCarlQueue(), 2);
    assert.deepEqual(queue.rows.slice(1).map(row => row[2]), ['scheduled', 'rejected']);
    assert.equal(server.requests.length, 0);

    currentTime = due;
    server.statuses.push(403);
    server.responseHeaders = { 'Retry-After': '60' };
    assert.equal(context.processCarlQueue(), 1);
    assert.equal(queue.rows[1][2], 'retry');
    assert.equal('payload' in server.requests[0].options, false);

    currentTime = new Date(due.getTime() + 5 * 60000);
    assert.equal(context.processCarlQueue(), 1);
    assert.equal(queue.rows[1][2], 'published');
    assert.equal(server.requests[2].options.contentType, 'application/json');
    assert.equal(JSON.parse(server.raw).workouts[0].title, display.title);
    queue.appendRow([request]);
    assert.equal(context.processCarlQueue(), 1);
    assert.equal(server.requests.filter(call => call.options.method === 'put').length, 1);
    const summaries = db.getSheetByName('CoachContext').rows.slice(1);
    assert.deepEqual(summaries.map(row => row[0]), [2, 7, 30, 90]);
    assert.equal(JSON.parse(summaries[0][3]).performedCount, 0);
  } finally {
    fs.rmSync(packageDir, { recursive: true, force: true });
  }
});
