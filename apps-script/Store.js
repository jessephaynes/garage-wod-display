const CARL_TABLES = {
  Settings: ['key', 'value'],
  EquipmentProfiles: ['profile_id', 'profile_json', 'updated_at'],
  Equipment: ['equipment_id', 'profile_id', 'equipment_json', 'updated_at'],
  Athlete: ['profile_id', 'profile_json', 'updated_at'],
  Movements: ['movement_id', 'movement_json', 'updated_at'],
  Queue: ['request_json', 'request_id', 'status', 'attempts', 'next_attempt_at', 'processed_at', 'message'],
  Workouts: ['workout_id', 'revision', 'date', 'request_id', 'kind', 'status', 'created_at', 'updated_at', 'payload_json'],
  Results: ['result_id', 'date', 'request_id', 'created_at', 'payload_json'],
  StrengthRecords: ['record_id', 'date', 'request_id', 'created_at', 'payload_json'],
  CoachContext: ['lookback_days', 'as_of_date', 'generated_at', 'summary_json'],
  OpsLog: ['timestamp', 'event', 'request_id', 'message']
};

const CARL_DEFAULTS = { schema_version: '1', default_equipment_profile: 'garage', lookback_days: '[2,7,30,90]' };

function parseCarlCell(raw, label) {
  try {
    return JSON.parse(raw);
  } catch (_error) {
    throw new Error(label + ' contains invalid JSON');
  }
}

function carlRows(sheet, width) {
  const count = sheet.getLastRow() - 1;
  return count > 0 ? sheet.getRange(2, 1, count, width).getDisplayValues() : [];
}

function carlSettings(spreadsheet, allowMissing) {
  const sheet = spreadsheet.getSheetByName('Settings');
  const values = Object.create(null);
  if (sheet) {
    for (const [key, value] of carlRows(sheet, 2)) {
      if (!key) continue;
      if (Object.prototype.hasOwnProperty.call(values, key)) throw new Error('Settings contains a duplicate key');
      values[key] = value;
    }
  }
  if ((values.schema_version !== undefined || !allowMissing) && values.schema_version !== CARL_DEFAULTS.schema_version) {
    throw new Error('CarlProd schema version is incompatible');
  }
  return values;
}

function carlHeaderWidth(sheet, columns, allowMissing) {
  if (!sheet || !sheet.getLastColumn()) {
    if (!allowMissing) throw new Error('A managed CarlProd tab is missing its header');
    return 0;
  }
  const width = Math.min(columns.length, sheet.getLastColumn());
  const range = sheet.getRange(1, 1, 1, width);
  const cells = range.getDisplayValues()[0];
  const formulas = range.getFormulas()[0];
  if ((!allowMissing && width !== columns.length) || cells.some((cell, i) => cell !== columns[i] || formulas[i])) {
    throw new Error('Unexpected column layout in ' + sheet.getName() + '. Preserve the existing data and correct the header before proceeding.');
  }
  return width;
}

function initializeCarlSpreadsheet(spreadsheet, now) {
  // Preflight all existing tabs before adding columns or tabs.
  const widths = Object.entries(CARL_TABLES).map(([name, columns]) =>
    [name, columns, carlHeaderWidth(spreadsheet.getSheetByName(name), columns, true)]);
  const existing = carlSettings(spreadsheet, true);
  for (const [name, columns, width] of widths) {
    const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
    if (width === columns.length) continue;
    if (sheet.getMaxColumns() < columns.length) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), columns.length - sheet.getMaxColumns());
    }
    // Existing columns and non-Carl tabs retain their formats and values.
    sheet.getRange(1, width + 1, sheet.getMaxRows(), columns.length - width).setNumberFormat('@');
    sheet.getRange(1, width + 1, 1, columns.length - width).setValues([columns.slice(width)]);
    sheet.setFrozenRows(Math.max(1, sheet.getFrozenRows()));
  }
  const settings = spreadsheet.getSheetByName('Settings');
  for (const [key, value] of Object.entries(CARL_DEFAULTS)) {
    if (!Object.prototype.hasOwnProperty.call(existing, key)) settings.appendRow([key, value]);
  }
  const profiles = spreadsheet.getSheetByName('EquipmentProfiles');
  if (!carlRows(profiles, 3).some(row => row[0] === 'garage')) {
    profiles.appendRow(['garage', JSON.stringify({ name: 'Garage' }), now.toISOString()]);
  }
}

function createCarlStore(spreadsheet, flush) {
  const { ValidationError } = CarlStoreModel();
  const settings = carlSettings(spreadsheet, false);
  const sheets = {};
  for (const [name, columns] of Object.entries(CARL_TABLES)) {
    const sheet = spreadsheet.getSheetByName(name);
    carlHeaderWidth(sheet, columns, false);
    sheets[name] = sheet;
  }
  const read = name => carlRows(sheets[name], CARL_TABLES[name].length);
  const receipts = new Map();
  const workouts = read('Workouts').map((row, index) => {
    if (!row[0]) return null;
    const [id, revision, date, requestId, kind, status, createdAt, , raw] = row;
    const payload = parseCarlCell(raw, 'Workouts');
    if (receipts.has(requestId)) throw new Error('Duplicate request ID in accepted history');
    receipts.set(requestId, { kind, payload, createdAt });
    return { id, rowNumber: index + 2, revision: Number(revision), date, requestId, kind, status,
      ...(kind === 'import_legacy' ? { legacy: payload } : payload) };
  }).filter(Boolean);
  function readEvents(tab, kind) {
    return read(tab).filter(row => row[0]).map(row => {
      const [, , requestId, createdAt, raw] = row;
      const payload = parseCarlCell(raw, tab);
      if (receipts.has(requestId)) throw new Error('Duplicate request ID in accepted history');
      receipts.set(requestId, { kind, payload, createdAt });
      return payload;
    });
  }
  const results = readEvents('Results', 'record_result');
  const records = readEvents('StrengthRecords', 'record_strength');
  const profiles = read('EquipmentProfiles').filter(row => row[0]);
  const equipment = read('Equipment').filter(row => row[0]);
  const moves = read('Movements').filter(row => row[0]);

  function queueRows() {
    const count = sheets.Queue.getLastRow() - 1;
    if (count < 1) return [];
    const formulas = sheets.Queue.getRange(2, 1, count, 1).getFormulas();
    return read('Queue').map(([raw, , status, attempts, nextAttemptAt], i) =>
      ({ row: i + 2, raw, formula: formulas[i] && formulas[i][0], status, attempts, nextAttemptAt }));
  }

  function add({ kind, requestId, payload, createdAt }) {
    const raw = JSON.stringify(payload);
    if (kind === 'record_result' || kind === 'record_strength') {
      const isResult = kind === 'record_result';
      sheets[isResult ? 'Results' : 'StrengthRecords'].appendRow([payload.id, payload.date, requestId, createdAt, raw]);
      (isResult ? results : records).push(payload);
    } else {
      const legacy = kind === 'import_legacy';
      const w = legacy ? payload : payload.display;
      const revision = legacy ? 1 : w.revision;
      const status = legacy ? 'unconfirmed_historical' : 'planned';
      sheets.Workouts.appendRow([w.id, revision, w.date, requestId, kind, status, createdAt, createdAt, raw]);
      workouts.push({ id: w.id, rowNumber: sheets.Workouts.getLastRow(), revision, date: w.date, requestId, kind, status,
        ...(legacy ? { legacy: payload } : payload) });
    }
    // The public side effect must happen after the private receipt is durable.
    flush();
    receipts.set(requestId, { kind, payload, createdAt });
  }

  function markPublication(requestId, status, now) {
    const w = workouts.find(item => item.requestId === requestId);
    if (w.status === status || (w.status === 'published' && status === 'superseded')) return;
    sheets.Workouts.getRange(w.rowNumber, 6, 1, 3)
      .setValues([[status, receipts.get(requestId).createdAt, now.toISOString()]]);
    flush();
    w.status = status;
  }

  function inventory(profileId = settings.default_equipment_profile) {
    if (!profiles.some(row => row[0] === profileId)) throw new ValidationError('Equipment profile was not found');
    return equipment.filter(row => row[1] === profileId).map(([id, , raw]) => {
      const item = parseCarlCell(raw, 'Equipment');
      if (item.id !== id) throw new Error('Equipment has an ID mismatch');
      return item;
    });
  }

  function movements() {
    const catalog = new Map();
    for (const [id, raw] of moves) {
      const item = parseCarlCell(raw, 'Movements');
      if (item.id !== id || catalog.has(id)) throw new Error('Movements has inconsistent or duplicate IDs');
      catalog.set(id, item);
    }
    return [...catalog.values()];
  }

  function updateQueue(row, { requestId, status, attempts, nextAttemptAt, processedAt, message }) {
    sheets.Queue.getRange(row, 2, 1, 6).setValues([[requestId, status, attempts, nextAttemptAt, processedAt, message]]);
  }

  function latestWorkout(id, date) {
    return workouts.filter(w => w.kind !== 'import_legacy' && (w.id === id || w.date === date))
      .sort((a, b) => b.revision - a.revision)[0];
  }

  function setContexts(rows) {
    if (!rows.length) return;
    const sheet = sheets.CoachContext;
    sheet.getRange(2, 1, rows.length, 4).setValues(rows);
    if (sheet.getLastRow() > rows.length + 1) {
      sheet.getRange(rows.length + 2, 1, sheet.getLastRow() - rows.length - 1, 4).clearContent();
    }
  }

  return { settings, queueRows, add, markPublication, inventory, movements, updateQueue, latestWorkout, setContexts,
    contexts: () => read('CoachContext'),
    receipt: id => receipts.get(id),
    hasNewerPublication: w => workouts.some(item => item.id === w.id && item.kind === 'publish_workout' && item.revision > w.revision),
    workouts: () => workouts, results: () => results, records: () => records,
    log: (now, event, id, message) => sheets.OpsLog.appendRow([now.toISOString(), event, id, message]) };
}

function CarlStoreModel() {
  return typeof module === 'undefined' ? CarlModel : require('../display/model');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CARL_TABLES, initializeCarlSpreadsheet, createCarlStore };
}
