const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const model = require('../display/model');

class PrivacyError extends Error {}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

function checkIgnoredFiles() {
  const temp = mkdtempSync(join(tmpdir(), 'carl-privacy-'));
  try {
    const patterns = join(temp, 'gitignore');
    writeFileSync(patterns, git('show', ':.gitignore'));
    const ignored = git('ls-files', '--cached', '--ignored', '--exclude-from=' + patterns, '-z');
    if (ignored) {
      const count = ignored.split('\0').length - 1;
      throw new PrivacyError(`${count} indexed file(s) match .gitignore. Inspect the staged paths locally.`);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function checkSchedule() {
  try {
    const raw = git('show', ':display/data/schedule.json');
    if (Buffer.byteLength(raw) > model.MAX_SCHEDULE_CHARS) throw new Error();
    model.schedule(JSON.parse(raw));
  } catch (_error) {
    // JSON parser errors can include a fragment of the input.
    throw new PrivacyError('Indexed display/data/schedule.json fails the public workout contract. Inspect it locally.');
  }
}

try {
  checkIgnoredFiles();
  checkSchedule();
  console.log('Privacy checks passed for the Git index.');
} catch (error) {
  // Child-process errors can contain paths or file content. Print only fixed diagnostics.
  console.error(error instanceof PrivacyError ? error.message : 'Could not complete the index check. Run it from the repository root.');
  process.exitCode = 1;
}
