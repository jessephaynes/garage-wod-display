const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../display/model');
const coach = require('../apps-script/Coach');
const fixture = require('./fixtures/staging.json');
const display = fixture.request.payload.display;

test('valid v1 accepts a flexible workout and stricter date validation', () => {
  assert.equal(m.workout(display), display);
  const oneSection = { ...display, sections: [{ title: 'Spin', type: 'conditioning', format: 'aerobic',
    instructions: ['Easy bike for 35 minutes.'] }] };
  assert.equal(m.workout(oneSection), oneSection);
  assert.equal(m.date('2032-02-29'), '2032-02-29');
  assert.throws(() => m.date('2030-02-29'), /real calendar date/);
  assert.throws(() => m.date('2030-11-03T00:00:00Z'), /YYYY-MM-DD/);
});

test('schema rejects malformed, unsupported, private, and executable fields or markup', () => {
  assert.throws(() => m.workout(null), /must be an object/);
  assert.throws(() => m.workout({ ...display, title: undefined }), /plain text/);
  assert.throws(() => m.workout({ ...display, schemaVersion: 2 }), /Unsupported/);
  assert.throws(() => m.workout({ ...display, title: '<script>synthetic</script>' }), /plain text/);
  assert.throws(() => m.workout({ ...display, athlete: { name: 'Fixture' } }), /unsupported fields/);
  const invalid = structuredClone(display);
  invalid.sections[0].movements[0].actualWeight = 135;
  assert.throws(() => m.workout(invalid), /unsupported fields/);
  assert.doesNotThrow(() => m.workout({ ...display, title: 'Push & pull · &lt;plain text&gt;' }));
});

test('Chicago date resolves both DST changes and local midnight', () => {
  for (const [utc, chicago] of [
    ['2026-01-01T05:59:59Z', '2025-12-31'], ['2026-01-01T06:00:00Z', '2026-01-01'],
    ['2026-03-08T05:59:59Z', '2026-03-07'], ['2026-03-08T06:00:00Z', '2026-03-08'],
    ['2026-03-08T07:59:59Z', '2026-03-08'], ['2026-03-08T08:00:00Z', '2026-03-08'],
    ['2026-03-09T04:59:59Z', '2026-03-08'], ['2026-03-09T05:00:00Z', '2026-03-09'],
    ['2026-11-01T04:59:59Z', '2026-10-31'], ['2026-11-01T05:00:00Z', '2026-11-01'],
    ['2026-11-01T06:59:59Z', '2026-11-01'], ['2026-11-01T07:00:00Z', '2026-11-01'],
    ['2026-11-02T05:59:59Z', '2026-11-01'], ['2026-11-02T06:00:00Z', '2026-11-02']
  ]) assert.equal(m.calendarDate(new Date(utc)), chicago, utc);
  assert.equal(m.shiftDate('2026-03-08', -7), '2026-03-01');
});

test('date-based selection ignores future and prior days; an empty schedule is valid', () => {
  const tomorrow = { ...display, id: 'tomorrow', date: '2030-11-04' };
  const data = m.schedule({ schemaVersion: 1, workouts: [tomorrow, display] });
  assert.equal(m.selectWorkout(data, '2030-11-03'), display);
  assert.equal(m.selectWorkout(data, '2030-11-02'), undefined);
  assert.equal(m.selectWorkout(m.schedule({ schemaVersion: 1, workouts: [] }), display.date), undefined);
  assert.throws(() => m.schedule({ schemaVersion: 1, workouts: [display, { ...display, id: 'other' }] }), /duplicate/);
});

test('canonical JSON preserves literal prototype-named keys while sorting nested objects', () => {
  const value = JSON.parse('{"z":[{"b":2,"a":1}],"__proto__":{"note":"literal"},"constructor":0}');
  assert.equal(m.canonical(value), '{"__proto__":{"note":"literal"},"constructor":0,"z":[{"a":1,"b":2}]}');
});

test('catalog enforces weights and capabilities, with temporary and bodyweight options', () => {
  const { equipment, movements } = fixture;
  const squat = movements.find(move => move.id === 'goblet-squat');
  assert.equal(coach.compatibleOptions(squat, equipment, { value: 35, unit: 'lb' }).length, 1);
  assert.equal(coach.compatibleOptions(squat, equipment, { value: 15.88, unit: 'kg' }).length, 1);
  assert.equal(coach.compatibleOptions(squat, equipment, { value: 45, unit: 'lb' }).length, 0);
  assert.equal(coach.compatibleOptions(squat, [], undefined).length, 0);
  assert.equal(coach.compatibleOptions(movements[1], [], undefined).length, 1);
  assert.doesNotThrow(() => coach.validatePlan(display, {}, equipment, movements));
  const temporaryEquipment = [equipment[0], { id: 'travel-bells', name: 'Travel kettlebells', capabilities: ['kettlebell'] }];
  assert.doesNotThrow(() => coach.validatePlan(display, { temporaryEquipment }, equipment, movements));
  assert.throws(() => coach.validatePlan(display, { temporaryEquipment: [] }, equipment, movements), /unavailable/);
  assert.equal(equipment[1].id, 'sample-dumbbells');
});

test('training summary distinguishes results, plans, published and unconfirmed history', () => {
  const workouts = [
    { id: display.id, revision: 1, date: display.date, status: 'published', display,
      context: { benchmarkId: 'steel-circuit' } },
    { id: 'upcoming', revision: 1, date: '2030-11-04', status: 'planned', display: { ...display, title: 'Tomorrow' } },
    { id: 'legacy-2030-11-02', revision: 1, date: '2030-11-02', status: 'unconfirmed_historical' }
  ];
  const baseResult = { id: 'actual', workoutId: display.id, workoutRevision: 1, date: display.date, status: 'partially_completed' };
  const completed = { ...baseResult, id: 'corrected', supersedesId: 'actual', status: 'completed',
    timeSeconds: 870, movements: [{ movementId: 'goblet-squat', sets: 3, reps: 6, weight: { value: 35, unit: 'lb' } },
      { movementId: 'row' }], feedback: 'Steady' };
  const independent = { id: 'external', date: '2030-11-02', status: 'completed', externalTitle: 'Walk' };
  const skipped = { id: 'skipped', date: '2030-11-03', status: 'skipped', externalTitle: 'Easy ride' };
  const input = { today: display.date, lookbackDays: 2, workouts, movements: fixture.movements, records: [] };
  assert.equal(coach.trainingSummary({ ...input, results: [] }).performedCount, 0);
  const context = coach.trainingSummary({ ...input, results: [baseResult, completed, independent, skipped] });
  assert.equal(context.performedCount, 2);
  assert.equal(context.skippedCount, 1);
  assert.equal(context.unconfirmedHistoryCount, 1);
  assert.equal(context.movementFrequency['goblet-squat'], 1);
  assert.equal(context.repetitions['goblet-squat'], 18);
  assert.equal(context.volumeByMovement['goblet-squat/lb'], 630);
  assert.equal(context.timeDomains['10–20 min'], 1);
  assert.equal(context.equipmentCapabilities['row-erg'], 1);
  assert.equal(context.combinations.length, 1);
  assert.equal(context.benchmarkResults[0].benchmarkId, 'steel-circuit');
  assert.deepEqual(context.unreportedMovementResultIds, ['external']);
  assert.equal(context.upcoming[1].title, 'Tomorrow');
  assert.equal(context.upcoming[1].status, 'planned');
});
