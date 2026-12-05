function createCarlQueue(m, coach) {
  const KINDS = ['save_workout', 'publish_workout', 'record_result', 'record_strength', 'import_legacy'];
  const MAX_REQUEST_CHARS = 42000;
  const MAX_ATTEMPTS = 6;
  const FINAL = ['published', 'saved', 'rejected', 'failed', 'superseded'];

  class PublishError extends Error {
    constructor(message, retryable) {
      super(message);
      this.retryable = retryable;
    }
  }

  function legacy(payload) {
    m.object(payload, ['id', 'date', 'title', 'source', 'status', 'sections', 'review'], 'legacy');
    m.date(payload.date, 'legacy.date');
    m.check(payload.id === 'legacy-' + payload.date && payload.source === 'wods/' + payload.date + '.html',
      'Legacy identifiers must match the original date and path');
    m.text(payload.title, 'legacy.title', 250);
    m.check(payload.status === 'unconfirmed_historical', 'Legacy records must start unconfirmed');
    m.list(payload.sections, 'legacy.sections', 30);
    for (const s of payload.sections) {
      m.object(s, ['title', 'lines', 'notes'], 'legacy section');
      m.text(s.title, 'legacy section title', 250);
      m.list(s.lines, 'legacy lines', 180);
      m.list(s.notes, 'legacy notes', 100);
      s.notes.forEach(note => m.text(note, 'legacy note', 2000));
      for (const line of s.lines) {
        m.object(line, ['text', 'movementIds', 'prescription'], 'legacy line');
        m.text(line.text, 'legacy line', 2000);
        m.list(line.movementIds, 'legacy movement IDs', 20);
        line.movementIds.forEach(id => m.id(id, 'legacy movement ID'));
        if (line.prescription !== undefined) {
          const fields = ['sets', 'reps', 'rounds', 'duration', 'calories', 'distance', 'weight', 'percent'];
          m.object(line.prescription, fields, 'legacy prescription');
          for (const field of Object.keys(line.prescription)) {
            m.text(line.prescription[field], 'legacy prescription value', 100);
          }
        }
      }
    }
    m.list(payload.review, 'legacy review', 80);
    payload.review.forEach(note => m.text(note, 'legacy review note', 500));
  }

  function parseRequest(raw) {
    m.check(typeof raw === 'string' && raw.length <= MAX_REQUEST_CHARS, 'Request must be a JSON text cell within 42000 characters');
    let req;
    try {
      req = JSON.parse(raw);
    } catch (_error) {
      throw new m.ValidationError('Request cell does not contain valid JSON');
    }
    m.object(req, ['schemaVersion', 'requestId', 'kind', 'payload'], 'request');
    m.check(req.schemaVersion === m.VERSION, 'Unsupported request schema version');
    m.id(req.requestId, 'requestId');
    m.choice(req.kind, KINDS, 'request.kind');
    if (req.kind === 'publish_workout' || req.kind === 'save_workout') {
      m.object(req.payload, ['display', 'context'], 'workout request payload');
      m.workout(req.payload.display);
      coach.context(req.payload.context === undefined ? {} : req.payload.context);
      m.check(!req.payload.display.id.startsWith('legacy-'), 'Workout IDs starting with legacy- are reserved for imports');
    } else if (req.kind === 'record_result') {
      coach.result(req.payload);
    } else if (req.kind === 'record_strength') {
      coach.record(req.payload);
    } else {
      legacy(req.payload);
    }
    return req;
  }

  function apply(req, deps, now) {
    const { store, github } = deps;
    const previous = store.receipt(req.requestId);
    m.check(!previous || (previous.kind === req.kind && m.canonical(previous.payload) === m.canonical(req.payload)),
      'Request ID is already assigned to different content');
    const receipt = { kind: req.kind, requestId: req.requestId, payload: req.payload, createdAt: now.toISOString() };
    const payload = req.payload;
    if (!previous) {
      if (req.kind === 'save_workout' || req.kind === 'publish_workout') {
        const display = payload.display;
        const programming = payload.context || {};
        const latest = store.latestWorkout(display.id, display.date);
        m.check(!latest || (latest.id === display.id && latest.date === display.date), 'Date or workout ID is already in use');
        m.check(display.revision === (latest ? latest.revision : 0) + 1, 'Revision must follow the latest accepted revision');
        coach.validatePlan(display, programming, programming.temporaryEquipment ? [] : store.inventory(programming.profileId), store.movements());
        store.add(receipt);
      } else if (req.kind === 'import_legacy') {
        const imported = store.workouts().find(item => item.id === payload.id);
        if (imported) {
          m.check(m.canonical(imported.legacy) === m.canonical(payload), 'An import with different content already exists for this source');
          return 'saved';
        }
        store.add(receipt);
      } else if (req.kind === 'record_result') {
        const results = store.results();
        const active = coach.latestResults(results);
        m.check(payload.date <= deps.today(now), 'A result date cannot be in the future');
        m.check(!results.some(item => item.id === payload.id), 'Result ID is already in use');
        if (payload.workoutId) {
          m.check(store.workouts().some(item => item.id === payload.workoutId && item.revision === payload.workoutRevision),
            'The linked workout revision was not found');
        }
        if (payload.supersedesId) {
          const superseded = active.find(item => item.id === payload.supersedesId);
          m.check(superseded && superseded.workoutId === payload.workoutId, 'Correction must reference an active result for the same workout');
        } else if (payload.workoutId) {
          m.check(!active.some(item => item.workoutId === payload.workoutId), 'Use supersedesId to correct the active workout result');
        }
        const movementIds = new Set(store.movements().map(item => item.id));
        m.check((payload.movements || []).every(item => movementIds.has(item.movementId)
          && (!item.substitutedFor || movementIds.has(item.substitutedFor))), 'An actual movement or substitution is missing from Movements');
        store.add(receipt);
      } else {
        m.check(payload.date <= deps.today(now), 'A strength record date cannot be in the future');
        m.check(store.movements().some(item => item.id === payload.movementId), 'Record movement is missing from Movements');
        m.check(!store.records().some(item => item.id === payload.id), 'Strength record ID is already in use');
        m.check(!payload.resultId || store.results().some(item => item.id === payload.resultId && item.status !== 'skipped'),
          'Linked performance result was not found');
        store.add(receipt);
      }
    }
    if (req.kind !== 'publish_workout') return 'saved';
    const display = payload.display;
    if (store.hasNewerPublication(display)) {
      store.markPublication(req.requestId, 'superseded', now);
      return 'superseded';
    }
    if (display.date > deps.today(now)) return 'scheduled';
    const status = github.publish(display);
    store.markPublication(req.requestId, status, now);
    return status;
  }

  function process(row, deps, now) {
    if (FINAL.includes(row.status) || (!row.raw && !row.formula) ||
        (row.nextAttemptAt && Date.parse(row.nextAttemptAt) > now.getTime())) return false;
    const attempts = (Number(row.attempts) || 0) + 1;
    const write = (status, requestId, message = '', nextAttemptAt = '') => {
      deps.store.updateQueue(row.row, { requestId, status, attempts: status === 'scheduled' ? attempts - 1 : attempts, nextAttemptAt,
        processedAt: now.toISOString(), message });
    };
    let req;
    try {
      m.check(!row.formula, 'Queue input must be a literal string cell');
      req = parseRequest(row.raw);
      if (row.status === 'scheduled' && req.kind === 'publish_workout' && req.payload.display.date > deps.today(now)) return false;
      const status = apply(req, deps, now);
      write(status, req.requestId);
    } catch (error) {
      if (error instanceof m.ValidationError) {
        write('rejected', req ? req.requestId : '', error.message);
      } else if (error instanceof PublishError) {
        const retry = error.retryable && attempts < MAX_ATTEMPTS;
        const when = new Date(now.getTime() + Math.min(60, 5 * 2 ** (attempts - 1)) * 60000);
        const status = retry ? 'retry' : 'failed';
        write(status, req.requestId, error.message, retry ? when.toISOString() : '');
        deps.store.log(now, status, req.requestId, error.message);
      } else {
        throw error;
      }
    }
    return true;
  }

  function publication(data, next) {
    m.schedule(data);
    m.workout(next);
    const existing = m.selectWorkout(data, next.date);
    const sameId = data.workouts.find(workout => workout.id === next.id);
    if ((existing && existing.id !== next.id) || (sameId && sameId.date !== next.date)) {
      throw new PublishError('Public schedule contains a conflicting workout ID or date', false);
    }
    if (existing && existing.revision > next.revision) return { status: 'superseded' };
    if (existing && existing.revision === next.revision) {
      if (m.canonical(existing) !== m.canonical(next)) {
        throw new PublishError('Public schedule contains different content at the same revision', false);
      }
      return { status: 'published' };
    }
    const workouts = data.workouts.filter(item => item.date !== next.date).concat(next).sort((a, b) => a.date.localeCompare(b.date));
    return { status: 'published', body: m.canonical({ schemaVersion: m.VERSION, workouts }) + '\n' };
  }

  return { MAX_REQUEST_CHARS, PublishError, parseRequest, process, publication };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = createCarlQueue(require('../display/model'), require('./Coach'));
}
