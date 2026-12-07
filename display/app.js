(() => {
  const { calendarDate, schedule, selectWorkout, date, text, canonical, MAX_SCHEDULE_CHARS, TIME_ZONE } = CarlModel;
  const root = document.querySelector('#workout');
  const workoutView = document.querySelector('#workout-view');
  const refreshStatus = document.querySelector('#refresh-status');
  const archiveView = document.querySelector('#archive-view');
  const archiveList = document.querySelector('#archive-list');
  const archiveCount = document.querySelector('#archive-count');
  const archiveStatus = document.querySelector('#archive-status');
  const more = document.querySelector('#archive-more');
  const todayLink = document.querySelector('#today-link');
  const archiveLink = document.querySelector('#archive-link');
  const clock = document.querySelector('#clock');
  const boardDate = document.querySelector('#board-date');
  const clockFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' });
  const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' });
  const PAGE_SIZE = 8;
  let visible = PAGE_SIZE;
  let today = calendarDate();
  let scheduled;
  let legacy;
  let legacyWorkout;
  let scheduleError = false;
  let archiveError = false;
  let scheduleLoaded = false;
  let schedulePending = false;
  let archivePending = false;
  let shownWorkout = '';
  let shownArchive = '';

  const selectedDay = (() => {
    try { return date(new URLSearchParams(location.search).get('date')); } catch (_error) { return null; }
  })();

  function browsingArchive() {
    return location.hash === '#archive';
  }

  function renderArchive() {
    const items = new Map((legacy || []).map(item => [item.date, item]));
    for (const item of scheduled?.workouts || []) {
      if (item.date <= today) items.set(item.date, { date: item.date, title: item.title });
    }
    const archive = [...items.values()].filter(item => item.date <= today).sort((a, b) => b.date.localeCompare(a.date));
    const page = archive.slice(0, visible);
    const archiveKey = canonical(page);
    if (archiveKey !== shownArchive) {
      const focused = archiveList.contains(document.activeElement) && document.activeElement.getAttribute('href');
      CarlRender.archiveItems(archiveList, page);
      if (focused) {
        const entry = [...archiveList.querySelectorAll('a')].find(link => link.getAttribute('href') === focused);
        (entry || archiveView).focus({ preventScroll: true });
      }
      shownArchive = archiveKey;
    }
    archiveCount.textContent = archive.length ? archive.length + ' workouts' : '';
    more.hidden = archive.length <= PAGE_SIZE;
    more.textContent = visible < archive.length ? 'Show more workouts' : 'Show recent workouts';
    archiveStatus.hidden = Boolean(archive.length);
    archiveStatus.textContent = !scheduleLoaded || archivePending ? 'Loading archived workouts' :
      archiveError || scheduleError ? 'The archive is temporarily unavailable.' : 'No archived workouts yet.';
  }

  function render() {
    const archiveOpen = browsingArchive();
    workoutView.hidden = archiveOpen;
    archiveView.hidden = !archiveOpen;
    if (archiveOpen || selectedDay) {
      archiveLink.setAttribute('aria-current', 'page');
      todayLink.removeAttribute('aria-current');
    } else {
      todayLink.setAttribute('aria-current', 'page');
      archiveLink.removeAttribute('aria-current');
    }
    if (archiveOpen) {
      renderArchive();
      return;
    }

    const day = selectedDay || today;
    const workout = day <= today && scheduled ? selectWorkout(scheduled, day) : undefined;
    const old = scheduleLoaded && !workout && day < today ? legacy?.find(item => item.date === day) : undefined;
    const status = !scheduleLoaded || (!workout && day < today && archivePending) ? 'loading' :
      (!scheduled || (day < today && archiveError)) && !old ? 'offline' : day === today ? 'empty' : 'archive-missing';
    if (old && (!legacyWorkout || legacyWorkout.day !== day)) void loadLegacyWorkout(day);
    const legacyContent = old && legacyWorkout?.content;
    const view = { day, archived: Boolean(selectedDay), workout, legacy: old, status };
    const key = canonical({ ...view, legacyReady: Boolean(legacyContent) });
    if (key !== shownWorkout) {
      CarlRender.show(root, { ...view, legacyContent });
      shownWorkout = key;
    }
    refreshStatus.hidden = !scheduleError || !scheduled || Boolean(old);
  }

  async function getText(url, maxLength) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('Workout data unavailable');
      const raw = await response.text();
      if (raw.length > maxLength) throw new Error('Workout data exceeds the size limit');
      return raw;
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

  async function loadLegacyWorkout(day) {
    const entry = { day };
    legacyWorkout = entry;
    try {
      entry.content = CarlRender.legacySections(await getText('../wods/' + day + '.html', 100000));
    } catch (_error) {
      entry.content = [];
    }
    render();
  }

  async function refreshSchedule() {
    if (schedulePending) return;
    schedulePending = true;
    try {
      scheduled = schedule(JSON.parse(await getText('data/schedule.json', MAX_SCHEDULE_CHARS)));
      scheduleError = false;
    } catch (_error) {
      scheduleError = true;
    } finally {
      scheduleLoaded = true;
      schedulePending = false;
      render();
    }
  }

  async function refreshArchive() {
    if (legacy || archivePending || (!browsingArchive() && (!selectedDay || selectedDay >= today))) return;
    archivePending = true;
    try {
      legacy = archiveIndex(JSON.parse(await getText('data/legacy.json', 100000)));
      archiveError = false;
    } catch (_error) {
      archiveError = true;
    } finally {
      archivePending = false;
      render();
    }
  }

  function refresh() {
    void refreshSchedule();
    void refreshArchive();
  }

  function updateClock() {
    const now = new Date();
    clock.textContent = clockFormat.format(now);
    clock.dateTime = now.toISOString();
    const localDay = calendarDate(now);
    if (boardDate.dateTime !== localDay) {
      boardDate.dateTime = localDay;
      boardDate.textContent = dateFormat.format(new Date(localDay + 'T00:00:00Z'));
    }
    if (localDay !== today) {
      today = localDay;
      refresh();
      render();
    }
  }

  more.addEventListener('click', () => {
    const lastCount = archiveList.children.length;
    visible = more.textContent.startsWith('Show more') ? visible + PAGE_SIZE : PAGE_SIZE;
    render();
    if (archiveList.children.length > lastCount) archiveList.children[lastCount].firstElementChild.focus();
    else archiveList.firstElementChild.firstElementChild.focus();
  });
  window.addEventListener('hashchange', () => {
    void refreshArchive();
    render();
    window.scrollTo(0, 0);
    (browsingArchive() ? archiveView : workoutView).focus({ preventScroll: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      updateClock();
      refresh();
    }
  });
  window.addEventListener('online', refresh);
  refreshStatus.textContent = 'Refresh delayed. Showing the latest verified schedule.';
  updateClock();
  refresh();
  render();
  setInterval(refresh, 60000);
  setInterval(updateClock, 1000);
})();
