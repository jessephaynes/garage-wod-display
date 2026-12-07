/* Schedule fields and historical text are rendered without importing source markup. */
var CarlRender = (() => {
  const TYPES = { 'warm-up': 'Warm-up', strength: 'Strength', skill: 'Skill', conditioning: 'MetCon',
    accessory: 'Accessory', recovery: 'Recovery', 'cool-down': 'Cool-down', custom: 'Workout' };
  const TYPE_ALIASES = { conditioning: 'conditioning', accessory: 'accessories' };
  const FORMATS = { amrap: 'AMRAP', emom: 'EMOM', 'for-time': 'For time', intervals: 'Intervals',
    chipper: 'Chipper', strength: 'Strength', aerobic: 'Aerobic', recovery: 'Recovery',
    'for-quality': 'For quality', custom: 'Custom' };
  const DETAILS = { stimulus: 'Stimulus', goal: 'Goal', pacing: 'Pacing', intent: 'Intent',
    notes: 'Notes', scaling: 'Scaling', substitutions: 'Substitutions', intensity: 'Intensity' };
  const dateFormat = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const LEGACY_TAGS = ['p', 'ul', 'ol', 'li', 'strong', 'em', 'br', 'h3', 'h4'];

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

  function duration(seconds) {
    if (seconds < 60) return seconds + ' sec';
    if (seconds % 60 === 0) return seconds / 60 + ' min';
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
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
    if (value.durationSeconds) bits.push(duration(value.durationSeconds));
    if (value.timeCapSeconds) bits.push(duration(value.timeCapSeconds) + ' cap');
    if (value.intervalSeconds) bits.push('Every ' + duration(value.intervalSeconds));
    if (value.restSeconds !== undefined) bits.push('Rest ' + duration(value.restSeconds));
    return bits;
  }

  function details(value, className) {
    const list = element('ul', className);
    for (const [key, label] of Object.entries(DETAILS)) {
      if (!value[key]?.length) continue;
      const content = key === 'substitutions' ? value[key].join(' / ') : value[key];
      const item = element('li');
      item.append(element('b', '', label + ' · '), document.createTextNode(content));
      list.append(item);
    }
    return list;
  }

  function movementLine({ name, optional, ...value }) {
    const line = element('li', 'movement');
    const heading = element('div', 'movement-heading');
    let quantity = '';
    if (value.reps && !value.sets) {
      quantity = value.reps;
      delete value.reps;
    } else if (value.distance) {
      quantity = value.distance.value + ' ' + value.distance.unit;
      delete value.distance;
    } else if (value.calories) {
      quantity = value.calories + ' cal';
      delete value.calories;
    }
    const movement = element('span', 'movement-name');
    if (quantity) movement.append(element('b', 'quantity', quantity), document.createTextNode(' '));
    movement.append(document.createTextNode(name));
    heading.append(movement);
    const parts = prescription(value);
    if (optional) parts.push('Optional');
    if (parts.length) heading.append(element('span', 'prescription', parts.join(' · ')));
    line.append(heading);

    const notes = details(value, 'movement-detail');
    if (notes.childElementCount) line.append(notes);
    return line;
  }

  function sectionCard(value, index) {
    const section = element('section', 'section-card');
    section.dataset.type = value.type;
    const label = TYPES[value.type];
    const title = value.title.trim();
    const sectionLabel = value.optional ? 'Optional ' + label : label;
    const heading = element('h2', 'section-label');
    const part = element('span', 'section-part', String.fromCharCode(65 + index) + ' / ');
    part.setAttribute('aria-hidden', 'true');
    heading.append(part, document.createTextNode(sectionLabel));
    section.append(heading);
    const format = FORMATS[value.format] || '';
    const labels = [label, sectionLabel, format, TYPE_ALIASES[value.type] || ''];
    if (!labels.some(label => label.toLowerCase() === title.toLowerCase())) {
      section.append(element('p', 'section-title', title));
    }

    const hasTimedFormat = value.durationSeconds && ['amrap', 'emom', 'intervals'].includes(value.format);
    const meta = prescription({ ...value, durationSeconds: hasTimedFormat ? undefined : value.durationSeconds });
    const formatLabel = format === label ? '' : format;
    const main = hasTimedFormat ? duration(value.durationSeconds) + ' ' + format : formatLabel || meta.shift();
    if (main || meta.length) {
      const summary = element('div', 'section-summary');
      if (main) summary.append(element('p', 'section-prescription', main));
      if (meta.length) summary.append(element('p', 'prescription', meta.join(' · ')));
      section.append(summary);
    }

    if (value.instructions?.length) {
      const instructions = element('ul', 'instructions');
      instructions.append(...value.instructions.map(line => element('li', '', line)));
      section.append(instructions);
    }
    if (value.movements?.length) {
      const movements = element('ul', 'movements');
      movements.append(...value.movements.map(movementLine));
      section.append(movements);
    }
    const notes = details(value, 'coaching');
    if (notes.childElementCount) section.append(notes);
    return section;
  }

  function sectionLayout(cards) {
    const content = element('div', 'workout-sections');
    for (let i = 1; i < cards.length; i++) {
      const pair = cards[i - 1].dataset.type + '/' + cards[i].dataset.type;
      if (pair === 'warm-up/strength' || pair === 'strength/warm-up') {
        cards[i - 1].classList.add('paired');
        cards[i].classList.add('paired');
        i++;
      }
    }
    content.append(...cards);
    return content;
  }

  function legacyBlock(source) {
    if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent);
    if (source.nodeType !== Node.ELEMENT_NODE) return null;
    const tag = source.localName;
    let block;
    if (tag === 'div' && source.classList.contains('notes')) block = element('div', 'coaching');
    else if (tag === 'span' && source.classList.contains('highlight')) block = element('strong');
    else if (LEGACY_TAGS.includes(tag)) block = element(tag);
    if (!block) return null;
    for (const child of source.childNodes) {
      const content = legacyBlock(child);
      if (content) block.append(content);
    }
    return block;
  }

  function legacySections(html) {
    // Template contents are inert. Create fresh nodes from the supported workout elements.
    const template = element('template');
    template.innerHTML = html;
    return Array.from(template.content.querySelectorAll('.wod-content .section')).flatMap(source => {
      const title = source.querySelector('h2')?.textContent.trim();
      if (!title) return [];
      const section = element('section', 'section-card legacy-card');
      const type = Object.keys(TYPES).find(key => title.toLowerCase().includes(TYPES[key].toLowerCase()));
      section.dataset.type = type || 'custom';
      section.append(element('h2', 'section-label', title));
      for (const child of source.children) {
        const block = legacyBlock(child);
        if (block) section.append(block);
      }
      return section.childElementCount > 1 ? [section] : [];
    });
  }

  function link(label, href, className) {
    const node = element('a', className, label);
    node.href = href;
    return node;
  }

  function hero(day, archived, title, focus, original) {
    const header = element('header', 'workout-hero');
    if (archived) {
      const meta = element('div', 'workout-meta');
      meta.append(time(day));
      if (original) meta.append(link('Original workout', original));
      header.append(meta);
    }
    header.append(element('h1', '', title));
    if (focus) header.append(element('p', 'workout-focus', focus));
    return header;
  }

  function show(root, { day, archived, workout, legacy, legacyContent, status }) {
    const state = workout ? 'workout' : legacy ? 'legacy' : status;
    root.dataset.state = state;
    root.setAttribute('aria-busy', String(status === 'loading' || Boolean(legacy && !legacyContent)));
    if (workout) {
      root.replaceChildren(hero(day, archived, workout.title, workout.focus),
        sectionLayout(workout.sections.map(sectionCard)));
    } else if (legacy) {
      const header = hero(day, true, legacy.title, '', '../wods/' + day + '.html');
      const content = legacyContent?.length ? sectionLayout(legacyContent) :
        element('p', 'workout-focus', legacyContent ? 'The original workout is available via the link above.' : 'Loading archived workout…');
      root.replaceChildren(header, content);
    } else {
      const title = { loading: 'Loading workout', offline: 'Workout unavailable', empty: 'No workout scheduled',
        'archive-missing': 'Workout not found' }[status];
      const description = status === 'offline' ? 'The display will retry automatically.' : '';
      const header = hero(day, archived, title, description);
      if (status === 'empty' || status === 'archive-missing') {
        header.append(link('Browse archive', './#archive', 'workout-action'));
      }
      root.replaceChildren(header);
    }
  }

  function archiveItems(list, items) {
    list.replaceChildren(...items.map(item => {
      const row = element('li');
      const entry = link('', '?date=' + encodeURIComponent(item.date), 'archive-item');
      const arrow = element('span', 'archive-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true');
      entry.append(time(item.date, true), element('b', '', item.title), arrow);
      row.append(entry);
      return row;
    }));
  }

  return { show, archiveItems, legacySections };
})();
