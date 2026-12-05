const CARL_HANDLER = 'processCarlQueue';

function carlWithLock(run) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    return run();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}

function carlSpreadsheet(properties) {
  const id = properties.getProperty('CARL_SPREADSHEET_ID');
  if (!id) throw new Error('Set CARL_SPREADSHEET_ID in Script Properties before running Carl');
  return SpreadsheetApp.openById(id);
}

function initializeCarlProd() {
  return carlWithLock(() => initializeCarlSpreadsheet(carlSpreadsheet(PropertiesService.getScriptProperties()), new Date()));
}

function installCarlTrigger() {
  return carlWithLock(() => {
    const triggers = ScriptApp.getProjectTriggers().filter(trigger => trigger.getHandlerFunction() === CARL_HANDLER);
    if (triggers.some(trigger => trigger.getEventType() !== ScriptApp.EventType.CLOCK)) {
      throw new Error('Review existing triggers for processCarlQueue before installing');
    }
    if (triggers.length === 0) ScriptApp.newTrigger(CARL_HANDLER).timeBased().everyMinutes(5).create();
    if (triggers.length > 1) throw new Error('Multiple Carl queue triggers exist. Keep one five-minute trigger.');
  });
}

function carlToday(now) {
  return Utilities.formatDate(now, CarlModel.TIME_ZONE, 'yyyy-MM-dd');
}

function refreshCarlContext(store, coach, now) {
  const today = carlToday(now);
  const lookbacks = parseCarlCell(store.settings.lookback_days, 'Settings lookback_days');
  CarlModel.list(lookbacks, 'lookback_days', 12, 1);
  CarlModel.check(new Set(lookbacks).size === lookbacks.length, 'Lookback windows must be unique');
  const source = { today, results: store.results(), workouts: store.workouts(), movements: store.movements(), records: store.records() };
  const rows = lookbacks.map(lookbackDays => {
    CarlModel.number(lookbackDays, 'lookback window', 1, 365, true);
    const { recentResults, benchmarkResults, recentRecords, combinations, upcoming, ...metrics } = coach.trainingSummary({ ...source, lookbackDays });
    const context = { ...metrics, recentResultIds: recentResults.map(r => r.id).slice(-50),
      recentBenchmarkResultIds: benchmarkResults.map(item => item.result.id).slice(-50),
      recentStrengthRecordIds: recentRecords.map(r => r.id).slice(-50), combinations: combinations.slice(-30),
      upcoming: upcoming.slice(0, 15) };
    let summary = JSON.stringify(context);
    if (summary.length > 44000) {
      summary = JSON.stringify({ today, lookbackDays, detail: 'Window exceeds the snapshot limit. Read source tabs for this period.' });
    }
    return [lookbackDays, today, now.toISOString(), summary];
  });
  store.setContexts(rows);
}

function processCarlQueue() {
  return carlWithLock(() => {
    const now = new Date();
    const properties = PropertiesService.getScriptProperties();
    const coach = createCarlCoach(CarlModel);
    const queue = createCarlQueue(CarlModel, coach);
    const store = createCarlStore(carlSpreadsheet(properties), () => SpreadsheetApp.flush());
    const github = createCarlGitHub({
      repo: properties.getProperty('CARL_GITHUB_REPO'),
      branch: properties.getProperty('CARL_GITHUB_BRANCH'),
      token: properties.getProperty('CARL_GITHUB_TOKEN'),
      mode: properties.getProperty('CARL_MODE')
    }, {
      fetch: (url, options) => UrlFetchApp.fetch(url, options),
      encode: text => Utilities.base64Encode(text, Utilities.Charset.UTF_8),
      decode: text => Utilities.newBlob(Utilities.base64Decode(text)).getDataAsString('UTF-8')
    }, CarlModel, queue);
    let processed = 0;
    try {
      for (const row of store.queueRows()) {
        if (processed >= 12 || Date.now() - now.getTime() > 4 * 60000) break;
        if (queue.process(row, { store, github, today: carlToday }, new Date())) processed++;
      }
    } catch (_error) {
      store.log(now, 'halted', '', 'Queue processing stopped unexpectedly. Inspect the Apps Script run and CarlProd tab configuration.');
      // A sanitized failure allows Apps Script to notify the trigger owner.
      throw new Error('Carl queue stopped unexpectedly. See OpsLog in CarlProd.');
    }
    if (processed || !store.contexts().length || store.contexts()[0][1] !== carlToday(now)) refreshCarlContext(store, coach, now);
    return processed;
  });
}
