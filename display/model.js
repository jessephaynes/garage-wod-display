/* Shared contract for the browser, Apps Script and development tests. */
var CarlModel = (() => {
  const VERSION = 1;
  const TIME_ZONE = 'America/Chicago';
  const ID = /^[a-z0-9][a-z0-9_-]{0,79}$/;
  const FORMATS = ['amrap', 'emom', 'for-time', 'intervals', 'chipper', 'strength', 'aerobic', 'recovery', 'for-quality', 'custom'];
  const SECTION_TYPES = ['warm-up', 'strength', 'skill', 'conditioning', 'accessory', 'recovery', 'cool-down', 'custom'];
  const LOAD_UNITS = ['lb', 'kg'];
  const DISTANCE_UNITS = ['m', 'km', 'mi', 'ft'];
  const COUNTS = ['sets', 'reps', 'rounds', 'calories', 'durationSeconds', 'timeCapSeconds', 'intervalSeconds', 'restSeconds'];
  const MAX_SCHEDULE_CHARS = 900000;
  const PRIVATE_TEXT = [
    /\b[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+\b/i,
    /\b(?:docs\.google\.com\/spreadsheets\/d\/|script\.google\.com\/(?:macros\/s\/|(?:home\/)?projects\/)|[a-z0-9-]+\.m\.pipedream\.(?:net|com)\b|hooks\.slack\.com\/services\/|discord(?:app)?\.com\/api\/webhooks\/)/i,
    /\b(?:github_pat_[A-Za-z0-9_]{22,}|gh[pousr]_[A-Za-z0-9]{36,}|AIza[A-Za-z0-9_-]{35})\b/
  ];
  let chicagoDateFormat;

  class ValidationError extends Error {}
  function check(valid, message) {
    if (!valid) throw new ValidationError(message);
  }

  function object(value, fields, at) {
    check(value && typeof value === 'object' && !Array.isArray(value), at + ' must be an object');
    check(Object.keys(value).every(key => fields.includes(key)), at + ' has unsupported fields');
  }

  function text(value, at, max = 240) {
    check(typeof value === 'string' && value.trim().length > 0 && value.length <= max
      && !/[<>\u0000-\u001f\u007f]/u.test(value), at + ' must be nonempty plain text within ' + max + ' characters');
  }

  function publicText(value, at, max) {
    text(value, at, max);
    check(!PRIVATE_TEXT.some(pattern => pattern.test(value)), at + ' contains a credential, private link or email address');
  }

  function id(value, at) {
    check(typeof value === 'string' && ID.test(value), at + ' must be a stable identifier');
  }

  function list(value, at, max, min = 0) {
    check(Array.isArray(value) && value.length >= min && value.length <= max, at + ' must contain ' + min + '–' + max + ' items');
  }

  function number(value, at, min, max, integer = false) {
    check(Number.isFinite(value) && value >= min && value <= max && (!integer || Number.isInteger(value)), at + ' is out of range');
  }

  function choice(value, choices, at) {
    check(choices.includes(value), at + ' has an unsupported value');
  }

  function date(value, at = 'date') {
    check(typeof value === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(value), at + ' must be YYYY-MM-DD');
    const utc = new Date(value + 'T00:00:00Z');
    check(!isNaN(utc.getTime()) && utc.toISOString().slice(0, 10) === value, at + ' must be a real calendar date');
    return value;
  }

  function calendarDate(instant = new Date()) {
    if (typeof Utilities !== 'undefined') return Utilities.formatDate(instant, TIME_ZONE, 'yyyy-MM-dd');
    if (!chicagoDateFormat) {
      chicagoDateFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
    }
    const parts = {};
    for (const part of chicagoDateFormat.formatToParts(instant)) parts[part.type] = part.value;
    return parts.year + '-' + parts.month + '-' + parts.day;
  }

  function shiftDate(value, days) {
    const utc = new Date(date(value) + 'T00:00:00Z');
    utc.setUTCDate(utc.getUTCDate() + days);
    return utc.toISOString().slice(0, 10);
  }

  function quantity(value, units, at) {
    object(value, ['value', 'unit'], at);
    number(value.value, at + '.value', 0.01, 100000);
    choice(value.unit, units, at + '.unit');
  }

  function optionalTexts(record, fields, at) {
    for (const field of fields) {
      if (record[field] !== undefined) publicText(record[field], at + '.' + field, 500);
    }
  }

  function textArray(values, at) {
    list(values, at, 24);
    values.forEach((line, i) => publicText(line, at + '[' + i + ']', 500));
  }

  function prescription(record, at) {
    for (const field of COUNTS) {
      if (record[field] !== undefined) number(record[field], at + '.' + field, field === 'restSeconds' ? 0 : 1, 86400, true);
    }
    if (record.weight !== undefined) quantity(record.weight, LOAD_UNITS, at + '.weight');
    if (record.distance !== undefined) quantity(record.distance, DISTANCE_UNITS, at + '.distance');
    if (record.percent !== undefined) number(record.percent, at + '.percent', 1, 150);
    if (record.optional !== undefined) check(typeof record.optional === 'boolean', at + '.optional must be boolean');
    optionalTexts(record, ['intensity', 'scaling', 'notes'], at);
    if (record.substitutions !== undefined) textArray(record.substitutions, at + '.substitutions');
  }

  function movement(m, at) {
    object(m, ['movementId', 'name', 'weight', 'percent', 'distance', 'intensity', 'scaling', 'notes',
      'substitutions', 'optional', ...COUNTS], at);
    id(m.movementId, at + '.movementId');
    publicText(m.name, at + '.name', 100);
    prescription(m, at);
  }

  function section(s, at) {
    object(s, ['title', 'type', 'format', 'instructions', 'movements', 'goal', 'stimulus', 'pacing', 'intent',
      'optional', 'intensity', 'scaling', 'notes', 'substitutions', ...COUNTS], at);
    publicText(s.title, at + '.title', 80);
    choice(s.type, SECTION_TYPES, at + '.type');
    if (s.format !== undefined) choice(s.format, FORMATS, at + '.format');
    if (s.instructions !== undefined) textArray(s.instructions, at + '.instructions');
    if (s.movements !== undefined) {
      list(s.movements, at + '.movements', 40);
      s.movements.forEach((m, i) => movement(m, at + '.movements[' + i + ']'));
    }
    check((s.instructions && s.instructions.length) || (s.movements && s.movements.length), at + ' needs instructions or movements');
    prescription(s, at);
    optionalTexts(s, ['goal', 'stimulus', 'pacing', 'intent'], at);
  }

  function workout(w) {
    object(w, ['schemaVersion', 'id', 'revision', 'date', 'title', 'sections', 'focus'], 'workout');
    check(w.schemaVersion === VERSION, 'Unsupported workout schema version');
    id(w.id, 'workout.id');
    number(w.revision, 'workout.revision', 1, 99999, true);
    date(w.date, 'workout.date');
    publicText(w.title, 'workout.title', 110);
    optionalTexts(w, ['focus'], 'workout');
    list(w.sections, 'workout.sections', 16, 1);
    w.sections.forEach((s, i) => section(s, 'workout.sections[' + i + ']'));
    check(JSON.stringify(w).length <= 18000, 'Workout exceeds the display size limit');
    return w;
  }

  function schedule(data) {
    object(data, ['schemaVersion', 'workouts'], 'schedule');
    check(data.schemaVersion === VERSION && Array.isArray(data.workouts), 'Unsupported schedule format');
    const dates = new Set();
    const ids = new Set();
    for (const w of data.workouts) {
      workout(w);
      check(!dates.has(w.date) && !ids.has(w.id), 'Schedule contains duplicate workout dates or IDs');
      dates.add(w.date);
      ids.add(w.id);
    }
    return data;
  }

  function selectWorkout(data, day) {
    return data.workouts.find(w => w.date === day);
  }

  // Compare JSON data with stable object key ordering, retaining ordered arrays.
  function canonical(value) {
    return JSON.stringify(value, (_key, item) => {
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        const sorted = Object.create(null);
        for (const key of Object.keys(item).sort()) sorted[key] = item[key];
        return sorted;
      }
      return item;
    });
  }

  return { VERSION, TIME_ZONE, LOAD_UNITS, MAX_SCHEDULE_CHARS, ValidationError, check, object, text, id,
    list, number, choice, date, calendarDate, shiftDate, quantity, workout, schedule, selectWorkout, canonical };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = CarlModel;
