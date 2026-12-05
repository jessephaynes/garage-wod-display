function createCarlCoach(m) {
  const RESULT_STATES = ['completed', 'partially_completed', 'skipped'];
  const PATTERNS = ['squat', 'hinge', 'lunge', 'push', 'pull', 'carry', 'core', 'locomotion', 'jump', 'mobility', 'other'];
  const GROUPS = ['legs', 'posterior-chain', 'back', 'shoulders', 'chest', 'arms', 'core', 'full-body'];

  function identifiers(values, at, max = 16) {
    m.list(values, at, max);
    values.forEach(value => m.id(value, at));
    m.check(new Set(values).size === values.length, at + ' contains duplicates');
  }

  function strings(record, fields) {
    for (const key of fields) {
      if (record[key] !== undefined) m.text(record[key], key, 1000);
    }
  }

  function equipment(item) {
    m.object(item, ['id', 'name', 'capabilities', 'specs', 'quantity', 'loads'], 'equipment');
    m.id(item.id, 'equipment.id');
    m.text(item.name, 'equipment.name', 100);
    identifiers(item.capabilities, 'equipment.capabilities');
    strings(item, ['specs']);
    if (item.quantity !== undefined) m.number(item.quantity, 'equipment.quantity', 1, 1000, true);
    if (item.loads !== undefined) {
      m.list(item.loads, 'equipment.loads', 100);
      item.loads.forEach(load => {
        m.object(load, ['capability', 'value', 'unit'], 'equipment load');
        m.choice(load.capability, item.capabilities, 'equipment load capability');
        m.quantity({ value: load.value, unit: load.unit }, m.LOAD_UNITS, 'equipment load');
      });
    }
    return item;
  }

  function movement(item) {
    m.object(item, ['id', 'name', 'patterns', 'muscleGroups', 'alternatives', 'notes'], 'movement');
    m.id(item.id, 'movement.id');
    m.text(item.name, 'movement.name', 100);
    identifiers(item.patterns, 'movement.patterns');
    identifiers(item.muscleGroups, 'movement.muscleGroups');
    m.check(item.patterns.length && item.muscleGroups.length, 'Movement classification is required');
    item.patterns.forEach(value => m.choice(value, PATTERNS, 'movement pattern'));
    item.muscleGroups.forEach(value => m.choice(value, GROUPS, 'muscle group'));
    m.list(item.alternatives, 'movement.alternatives', 8, 1);
    item.alternatives.forEach(option => {
      m.object(option, ['capabilities', 'loadCapability'], 'movement equipment option');
      identifiers(option.capabilities, 'movement equipment option capabilities');
      if (option.loadCapability !== undefined) m.choice(option.loadCapability, option.capabilities, 'load capability');
    });
    strings(item, ['notes']);
    return item;
  }

  function sameLoad(a, b) {
    if (a.unit === b.unit) return a.value === b.value;
    const kg = load => load.value * (load.unit === 'lb' ? 0.45359237 : 1);
    return Math.abs(kg(a) - kg(b)) <= 0.05;
  }

  function collectUnique(items, values) {
    const unique = new Set();
    for (const item of items) {
      for (const value of values(item)) unique.add(value);
    }
    return unique;
  }

  function compatibleOptions(move, inventory, weight) {
    const capabilities = collectUnique(inventory, item => item.capabilities);
    return move.alternatives.filter(option => {
      if (!option.capabilities.every(cap => capabilities.has(cap))) return false;
      if (!weight || !option.loadCapability) return true;
      const providers = inventory.filter(item => item.capabilities.includes(option.loadCapability));
      // An omitted load inventory leaves the weight for Carl to verify conversationally.
      return providers.some(item => {
        const loads = (item.loads || []).filter(load => load.capability === option.loadCapability);
        return !loads.length || loads.some(load => sameLoad(load, weight));
      });
    });
  }

  function validatePlan(display, context, inventory, catalog) {
    const byId = new Map(catalog.map(item => [item.id, movement(item)]));
    const available = (context.temporaryEquipment != null ? context.temporaryEquipment : inventory).map(equipment);
    for (const piece of display.sections) {
      for (const prescribed of piece.movements || []) {
        const move = byId.get(prescribed.movementId);
        m.check(move, 'An exercise ID is missing from Movements');
        m.check(move.name === prescribed.name, 'Use the canonical movement name from Movements');
        m.check(compatibleOptions(move, available, prescribed.weight).length, 'A prescribed movement or load is unavailable for this equipment profile');
      }
    }
  }

  function context(value) {
    m.object(value, ['profileId', 'temporaryEquipment', 'benchmarkId', 'cycleId', 'cycleWeek', 'plannedMinutes', 'privateNotes'], 'programming context');
    m.check(!(value.profileId !== undefined && value.temporaryEquipment !== undefined), 'Choose either a profile or temporary equipment');
    for (const key of ['profileId', 'benchmarkId', 'cycleId']) {
      if (value[key] !== undefined) m.id(value[key], key);
    }
    if (value.temporaryEquipment !== undefined) {
      m.list(value.temporaryEquipment, 'temporaryEquipment', 60);
      identifiers(value.temporaryEquipment.map(item => equipment(item).id), 'temporaryEquipment IDs', 60);
    }
    if (value.cycleWeek !== undefined) m.number(value.cycleWeek, 'cycleWeek', 1, 260, true);
    if (value.plannedMinutes !== undefined) m.number(value.plannedMinutes, 'plannedMinutes', 1, 1440);
    strings(value, ['privateNotes']);
  }

  function result(value) {
    m.object(value, ['id', 'workoutId', 'workoutRevision', 'date', 'status', 'externalTitle', 'benchmarkId', 'minutes',
      'timeSeconds', 'rounds', 'reps', 'movements', 'scaling', 'feedback', 'recovery', 'supersedesId'], 'result');
    m.id(value.id, 'result.id');
    m.date(value.date, 'result.date');
    m.choice(value.status, RESULT_STATES, 'result.status');
    if (value.workoutId !== undefined) {
      m.id(value.workoutId, 'result.workoutId');
      m.number(value.workoutRevision, 'result.workoutRevision', 1, 99999, true);
      m.check(value.externalTitle === undefined, 'Linked results have a planned workout title');
    } else {
      m.text(value.externalTitle, 'result.externalTitle', 110);
      m.check(value.workoutRevision === undefined, 'An external result cannot specify a workout revision');
    }
    for (const key of ['benchmarkId', 'supersedesId']) {
      if (value[key] !== undefined) m.id(value[key], key);
    }
    for (const key of ['minutes', 'timeSeconds', 'rounds', 'reps']) {
      if (value[key] !== undefined) m.number(value[key], key, 0, key === 'minutes' ? 1440 : 86400, key !== 'minutes');
    }
    strings(value, ['scaling', 'feedback', 'recovery']);
    if (value.movements !== undefined) {
      m.list(value.movements, 'result.movements', 120);
      value.movements.forEach(item => {
        m.object(item, ['movementId', 'substitutedFor', 'sets', 'reps', 'weight', 'notes'], 'actual movement');
        m.id(item.movementId, 'result.movementId');
        if (item.substitutedFor !== undefined) m.id(item.substitutedFor, 'substitutedFor');
        for (const key of ['sets', 'reps']) {
          if (item[key] !== undefined) m.number(item[key], key, 1, 10000, true);
        }
        if (item.weight !== undefined) m.quantity(item.weight, m.LOAD_UNITS, 'actual load');
        strings(item, ['notes']);
      });
    }
    if (value.status === 'skipped') {
      m.check(['minutes', 'timeSeconds', 'rounds', 'reps'].every(key => value[key] === undefined)
        && (!value.movements || !value.movements.length),
        'A skipped workout cannot contain performance metrics');
    }
  }

  function record(value) {
    m.object(value, ['id', 'movementId', 'date', 'kind', 'load', 'reps', 'resultId', 'method', 'notes'], 'record');
    m.id(value.id, 'record.id');
    m.id(value.movementId, 'record.movementId');
    m.date(value.date, 'record.date');
    m.choice(value.kind, ['personal_record', 'measured_1rm', 'estimated_1rm'], 'record.kind');
    m.quantity(value.load, m.LOAD_UNITS, 'record.load');
    if (value.reps !== undefined) m.number(value.reps, 'record.reps', 1, 10000, true);
    if (value.kind === 'measured_1rm') m.check(value.reps === undefined || value.reps === 1, 'A measured 1RM uses one rep');
    if (value.resultId !== undefined) m.id(value.resultId, 'record.resultId');
    if (value.kind === 'estimated_1rm') m.text(value.method, 'record.method', 100);
    strings(value, ['method', 'notes']);
  }

  function latestResults(results) {
    const replaced = new Set(results.map(item => item.supersedesId).filter(Boolean));
    return results.filter(item => !replaced.has(item.id));
  }

  function trainingSummary({ today, lookbackDays, results, workouts, movements, records }) {
    const first = m.shiftDate(today, 1 - lookbackDays);
    const recent = latestResults(results).filter(r => r.date >= first && r.date <= today);
    const performed = recent.filter(r => r.status !== 'skipped');
    const catalog = new Map(movements.map(move => [move.id, move]));
    const workoutByRevision = new Map(workouts.filter(w => w.display).map(w => [w.id + '/' + w.revision, w]));
    const latestPlans = new Map();
    for (const w of workouts.filter(w => w.display)) {
      if (!latestPlans.has(w.id) || latestPlans.get(w.id).revision < w.revision) latestPlans.set(w.id, w);
    }
    const movementFrequency = {};
    const movementPatterns = {};
    const muscleGroups = {};
    const equipmentCapabilities = {};
    const timeDomains = { '0–10 min': 0, '10–20 min': 0, '20–40 min': 0, '40+ min': 0 };
    const formats = {};
    const repetitions = {};
    const volumeByMovement = {};
    const combinations = [];
    const unreported = [];
    const benchmarkResults = [];
    let missingDurations = 0;
    const increment = (counts, key, amount = 1) => {
      // Validated IDs may coincide with keys inherited from Object.prototype.
      const current = Object.prototype.hasOwnProperty.call(counts, key) ? counts[key] : 0;
      Object.defineProperty(counts, key, { value: current + amount, enumerable: true, configurable: true });
    };
    for (const r of performed) {
      const plan = workoutByRevision.get(r.workoutId + '/' + r.workoutRevision);
      const benchmark = r.benchmarkId || (plan && plan.context && plan.context.benchmarkId);
      if (benchmark) benchmarkResults.push({ benchmarkId: benchmark, result: r });
      const sections = plan ? plan.display.sections : [];
      for (const format of new Set(sections.map(section => section.format).filter(Boolean))) increment(formats, format);
      const duration = r.minutes != null ? r.minutes : (r.timeSeconds === undefined ? undefined : r.timeSeconds / 60);
      if (duration === undefined) missingDurations++;
      else increment(timeDomains, duration < 10 ? '0–10 min' : duration < 20 ? '10–20 min' : duration < 40 ? '20–40 min' : '40+ min');
      if (!r.movements || !r.movements.length) {
        unreported.push(r.id);
        continue;
      }
      const ids = [...new Set(r.movements.map(move => move.movementId))].sort();
      if (ids.length > 1) combinations.push({ date: r.date, resultId: r.id, movements: ids });
      for (const id of ids) increment(movementFrequency, id);
      const classifications = ids.map(id => catalog.get(id)).filter(Boolean);
      for (const pattern of collectUnique(classifications, move => move.patterns)) increment(movementPatterns, pattern);
      for (const group of collectUnique(classifications, move => move.muscleGroups)) increment(muscleGroups, group);
      // A single equipment option gives a known classification. Alternative choices stay unspecified.
      for (const cap of collectUnique(classifications, move => move.alternatives.length === 1 ? move.alternatives[0].capabilities : [])) {
        increment(equipmentCapabilities, cap);
      }
      for (const move of r.movements) {
        if (move.reps === undefined) continue;
        const reps = (move.sets || 1) * move.reps;
        increment(repetitions, move.movementId, reps);
        if (move.weight) {
          increment(volumeByMovement, move.movementId + '/' + move.weight.unit, reps * move.weight.value);
        }
      }
    }
    const upcoming = [...latestPlans.values()].filter(w => w.date >= today && w.date <= m.shiftDate(today, lookbackDays - 1))
      .sort((a, b) => a.date.localeCompare(b.date)).map(w => ({ id: w.id, date: w.date, title: w.display.title,
        revision: w.revision, status: w.status, formats: w.display.sections.map(section => section.format).filter(Boolean),
        movements: [...collectUnique(w.display.sections, section => (section.movements || []).map(move => move.movementId))] }));
    return { first, today, lookbackDays, performedCount: performed.length, skippedCount: recent.length - performed.length,
      unreportedMovementResultIds: unreported, missingDurations, movementFrequency, movementPatterns, muscleGroups,
      equipmentCapabilities, combinations, repetitions, volumeByMovement, timeDomains, linkedPlanFormats: formats,
      benchmarkResults, recentResults: recent, upcoming,
      recentRecords: records.filter(item => item.date >= first && item.date <= today),
      unconfirmedHistoryCount: workouts.filter(item => item.status === 'unconfirmed_historical' && item.date >= first && item.date <= today).length };
  }

  return { equipment, movement, compatibleOptions, validatePlan, context, result, record, latestResults, trainingSummary };
}

if (typeof module !== 'undefined' && module.exports) module.exports = createCarlCoach(require('../display/model'));
