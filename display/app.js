(() => {
  const { calendarDate, schedule, selectWorkout, date, text, canonical, MAX_SCHEDULE_CHARS, TIME_ZONE } = CarlModel;
  const root = document.querySelector('#workout');
  const refreshStatus = document.querySelector('#refresh-status');
  const archiveList = document.querySelector('#archive-list');
  const archiveCount = document.querySelector('#archive-count');
  const archiveStatus = document.querySelector('#archive-status');
  const more = document.querySelector('#archive-more');
  const todayLink = document.querySelector('#today-link');
  const clock = document.querySelector('#clock');
  const clockFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });
  const PAGE_SIZE = 8;
  let visible = PAGE_SIZE;
  let today = calendarDate();
  let scheduled;
  let legacy;
  let scheduleError = false;
  let archiveError = false;
  let loaded = false;
  let inFlight = false;
  let shownWorkout = '';
  let shownArchive = '';

  function selectedDay() {
    const value = new URLSearchParams(location.search).get('date');
    if (value) {
      try { return date(value); } catch (_error) { return today; }
    }
    return today;
  }

  function render() {
    const day = selectedDay();
    const workout = day <= today && scheduled ? selectWorkout(scheduled, day) : undefined;
    const old = day < today ? legacy?.find(item => item.date === day) : undefined;
    const status = !loaded ? 'loading' : !scheduled && (day === today || !old) ? 'offline' :
      day === today ? 'empty' : 'archive-missing';
    const view = { day, today, workout, legacy: old, status };
    const key = canonical(view);
    if (key !== shownWorkout) {
      CarlRender.show(root, view);
      shownWorkout = key;
    }
    refreshStatus.hidden = !scheduleError || !scheduled;
    refreshStatus.textContent = 'Refresh delayed. Showing the latest verified schedule.';
    if (day === today) todayLink.setAttribute('aria-current', 'page');
    else todayLink.removeAttribute('aria-current');

    const items = new Map((legacy || []).map(item => [item.date, item]));
    // A planned future workout can exist in public JSON without appearing in today's interface.
    for (const item of scheduled?.workouts || []) {
      if (item.date <= today) items.set(item.date, { date: item.date, title: item.title });
    }
    const archive = [...items.values()].filter(item => item.date <= today).sort((a, b) => b.date.localeCompare(a.date));
    const archiveKey = canonical({ day, visible, archive });
    if (archiveKey !== shownArchive) {
      CarlRender.archiveItems(archiveList, archive.slice(0, visible), day);
      shownArchive = archiveKey;
    }
    archiveCount.textContent = archive.length ? String(archive.length) : '';
    more.hidden = archive.length <= PAGE_SIZE;
    more.textContent = visible < archive.length ? 'Show more workouts' : 'Show recent workouts';
    archiveStatus.hidden = !!archive.length;
    archiveStatus.textContent = !loaded ? 'Loading archived workouts' :
      archiveError ? 'The archive is temporarily unavailable.' : 'No archived workouts yet.';
  }

  async function getData(url, maxLength) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('Workout data unavailable');
      const raw = await response.text();
      if (raw.length > maxLength) throw new Error('Workout data exceeds the size limit');
      return JSON.parse(raw);
    } finally {
      clearTimeout(timeout);
    }
  }

  function archiveIndex(value) {
    if (!Array.isArray(value)) throw new Error('Invalid archive format');
    const days = new Set();
    for (const item of value) {
      date(item.date, 'archive date');
      text(item.title, 'archive title', 250);
      if (days.has(item.date)) throw new Error('Duplicate archive date');
      days.add(item.date);
    }
    return value;
  }

  async function refresh() {
    if (inFlight) return;
    inFlight = true;
    const [latest, archive] = await Promise.allSettled([
      getData('data/schedule.json', MAX_SCHEDULE_CHARS).then(schedule),
      legacy ? Promise.resolve(legacy) : getData('data/legacy.json', 100000).then(archiveIndex)
    ]);
    if (latest.status === 'fulfilled') scheduled = latest.value;
    if (archive.status === 'fulfilled') legacy = archive.value;
    scheduleError = latest.status === 'rejected';
    archiveError = archive.status === 'rejected';
    loaded = true;
    inFlight = false;
    render();
  }

  function updateClock() {
    const now = new Date();
    clock.textContent = clockFormat.format(now);
    clock.dateTime = now.toISOString();
    const localDay = calendarDate(now);
    if (localDay !== today) {
      today = localDay;
      render();
      void refresh();
    }
  }

  more.addEventListener('click', () => {
    const lastCount = archiveList.children.length;
    visible = more.textContent.startsWith('Show more') ? visible + PAGE_SIZE : PAGE_SIZE;
    render();
    if (archiveList.children.length > lastCount) archiveList.children[lastCount].firstElementChild.focus();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      updateClock();
      void refresh();
    }
  });
  window.addEventListener('online', refresh);
  updateClock();
  render();
  void refresh();
  setInterval(refresh, 60000);
  setInterval(updateClock, 1000);
})();
