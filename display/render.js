/* All fields from schedule.json are rendered as text. */
var CarlRender = (() => {
  const FORMATS = { amrap: 'AMRAP', emom: 'EMOM', 'for-time': 'For time', intervals: 'Intervals',
    chipper: 'Chipper', strength: 'Strength', aerobic: 'Aerobic', recovery: 'Recovery',
    'for-quality': 'For quality', custom: 'Custom' };
  const DETAILS = { stimulus: 'Stimulus', goal: 'Goal', pacing: 'Pacing', intent: 'Intent',
    notes: 'Notes', scaling: 'Scaling', substitutions: 'Substitutions' };
  const dateFormat = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  function dateLabel(day, compact = false) {
    return (compact ? shortDate : dateFormat).format(new Date(day + 'T00:00:00Z'));
  }

  function element(name, className, text) {
    const node = document.createElement(name);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function time(day, compact = false) {
    const node = element('time', compact ? '' : 'workout-date', dateLabel(day, compact));
    node.dateTime = day;
    return node;
  }

  function clock(seconds) {
    return seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }

  function prescription(value) {
    const bits = [];
    if (value.sets && value.reps) bits.push(value.sets + ' × ' + value.reps);
    else if (value.sets) bits.push(value.sets + ' sets');
    else if (value.reps) bits.push(value.reps + ' reps');
    if (value.rounds) bits.push(value.rounds + ' rounds');
    if (value.weight) bits.push(value.weight.value + ' ' + value.weight.unit);
    if (value.percent) bits.push(value.percent + '%');
    if (value.distance) bits.push(value.distance.value + ' ' + value.distance.unit);
    if (value.calories) bits.push(value.calories + ' cal');
    if (value.durationSeconds) bits.push(clock(value.durationSeconds));
    if (value.timeCapSeconds) bits.push(clock(value.timeCapSeconds) + ' cap');
    if (value.intervalSeconds) bits.push('Every ' + clock(value.intervalSeconds));
    if (value.restSeconds !== undefined) bits.push('Rest ' + clock(value.restSeconds));
    if (value.intensity) bits.push(value.intensity);
    if (value.optional) bits.push('Optional');
    return bits;
  }

  function details(value) {
    return Object.entries(DETAILS).flatMap(([key, label]) =>
      value[key]?.length ? [[label, key === 'substitutions' ? value[key].join(' / ') : value[key]]] : []);
  }

  function movementLine(value) {
    const line = element('li');
    line.append(element('span', 'movement-name', value.name));
    const parts = prescription(value);
    if (parts.length) line.append(element('span', 'prescription', parts.join(' · ')));
    const notes = details(value);
    if (notes.length) {
      line.append(element('p', 'movement-detail', notes.map(([label, content]) => label + ' · ' + content).join('  /  ')));
    }
    return line;
  }

  function sectionCard(value) {
    const section = element('section', 'section-card');
    const heading = element('header');
    heading.append(element('h2', '', value.title));
    const format = FORMATS[value.format];
    const meta = prescription(value);
    if (format && format.toLowerCase() !== value.title.toLowerCase()) meta.unshift(format);
    if (meta.length) heading.append(element('p', 'section-meta', meta.join(' · ')));
    section.append(heading);
    const body = element('div', 'section-body');
    if (value.instructions?.length) {
      const instructions = element('ul', 'instructions');
      instructions.append(...value.instructions.map(line => element('li', '', line)));
      body.append(instructions);
    }
    if (value.movements?.length) {
      const movements = element('ul', 'movements');
      movements.append(...value.movements.map(movementLine));
      body.append(movements);
    }
    const notes = details(value);
    if (notes.length) {
      const coaching = element('aside', 'coaching');
      coaching.append(element('h3', '', 'Coaching notes'));
      const list = element('ul', 'coaching-list');
      for (const [label, content] of notes) {
        const line = element('li');
        line.append(element('b', '', label + ' · '), document.createTextNode(content));
        list.append(line);
      }
      coaching.append(list);
      body.append(coaching);
    }
    section.append(body);
    return section;
  }

  function hero(day, view, title, focus, action) {
    const header = element('header', 'workout-hero');
    const label = element('p', 'eyebrow');
    label.append(element('span'), document.createTextNode(view));
    header.append(label, element('h1', '', title), time(day));
    if (focus) header.append(element('p', 'hero-focus', focus));
    if (action) {
      const actions = element('p', 'workout-actions');
      const link = element('a', '', action.label);
      link.href = action.href;
      actions.append(link);
      header.append(actions);
    }
    return header;
  }

  function show(root, { day, today, workout, legacy, status }) {
    const view = day === today ? 'Today’s workout' : 'Workout archive';
    root.dataset.state = workout ? 'workout' : legacy ? 'legacy' : status;
    root.setAttribute('aria-busy', String(status === 'loading'));
    if (workout) {
      const content = element('div', 'workout-sections');
      content.append(...workout.sections.map(sectionCard));
      root.replaceChildren(hero(day, view, workout.title, workout.focus), content);
    } else if (legacy) {
      const iframe = element('iframe', 'legacy-frame');
      iframe.title = 'Original archived workout';
      iframe.setAttribute('sandbox', '');
      iframe.src = '../wods/' + day + '.html';
      root.replaceChildren(hero(day, view, legacy.title), iframe);
    } else {
      const title = { loading: 'Loading workout', offline: 'Workout unavailable', empty: 'No workout scheduled',
        'archive-missing': 'Workout not found' }[status];
      const description = status === 'offline' ? 'The display will retry automatically.' : '';
      const action = ['empty', 'archive-missing'].includes(status) ?
        { href: '#archive', label: 'Browse workout archive' } : null;
      root.replaceChildren(hero(day, view, title, description, action));
    }
  }

  function archiveItems(list, items, activeDay) {
    list.replaceChildren(...items.map(item => {
      const row = element('li');
      const link = element('a', 'archive-item');
      link.href = '?date=' + encodeURIComponent(item.date);
      if (item.date === activeDay) link.setAttribute('aria-current', 'page');
      const arrow = element('span', '', '→');
      arrow.setAttribute('aria-hidden', 'true');
      link.append(time(item.date, true), element('b', '', item.title), arrow);
      row.append(link);
      return row;
    }));
  }

  return { show, archiveItems };
})();
