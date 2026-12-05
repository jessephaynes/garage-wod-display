function createCarlGitHub(config, client, m, queue) {
  const path = 'display/data/schedule.json';
  const repo = config.repo || '';
  const branch = config.branch || '';
  const safeBranch = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/.test(branch)
    && !branch.includes('..') && !branch.includes('//') && !branch.endsWith('/');
  const target = 'https://api.github.com/repos/' + repo + '/contents/' + path;
  const headers = {
    'Accept': 'application/vnd.github+json',
    'Authorization': 'Bearer ' + config.token,
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const { PublishError } = queue;

  function call(method, url, payload) {
    const options = { method, headers, muteHttpExceptions: true, followRedirects: false };
    if (payload !== undefined) {
      options.payload = payload;
      options.contentType = 'application/json';
    }
    let response;
    try {
      response = client.fetch(url, options);
    } catch (_error) {
      throw new PublishError('GitHub connection failed', true);
    }
    const code = response.getResponseCode();
    if (code >= 200 && code < 300) return response;
    const responseHeaders = Object.create(null);
    for (const [key, value] of Object.entries(response.getAllHeaders())) responseHeaders[key.toLowerCase()] = String(value);
    const limited = code === 403 && (responseHeaders['x-ratelimit-remaining'] === '0' || responseHeaders['retry-after']);
    const retry = limited || [408, 409, 429].includes(code) || code >= 500;
    throw new PublishError('GitHub ' + method.toUpperCase() + ' returned HTTP ' + code, retry);
  }

  function publish(workout) {
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !safeBranch || !config.token ||
        !['staging', 'production'].includes(config.mode) || (config.mode === 'staging' && (branch === 'main' || branch.startsWith('refs/')))) {
      throw new PublishError('GitHub publication configuration is missing or invalid', false);
    }
    const response = call('get', target + '?ref=' + encodeURIComponent(branch));
    let file;
    let data;
    try {
      file = JSON.parse(response.getContentText());
      if (file.type !== 'file' || file.encoding !== 'base64' || !/^[0-9a-f]{40}$/.test(file.sha)
          || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > m.MAX_SCHEDULE_CHARS
          || typeof file.content !== 'string') throw new Error('Invalid contents response');
      data = m.schedule(JSON.parse(client.decode(file.content.replace(/\s/g, ''))));
    } catch (_error) {
      throw new PublishError('The public schedule is invalid or exceeds the supported size', false);
    }
    const outcome = queue.publication(data, workout);
    if (outcome.body) {
      const content = client.encode(outcome.body);
      if (content.length > 4 * Math.floor(m.MAX_SCHEDULE_CHARS / 3)) {
        throw new PublishError('The schedule reached its size limit. Follow the archive recovery runbook.', false);
      }
      call('put', target, JSON.stringify({ message: 'Publish Carl workout for ' + workout.date, branch, sha: file.sha, content }));
    }
    return outcome.status;
  }

  return { publish };
}

if (typeof module !== 'undefined' && module.exports) module.exports = createCarlGitHub;
