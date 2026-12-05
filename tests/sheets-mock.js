class Sheet {
  constructor(name, rows = []) {
    this.name = name;
    this.rows = rows;
    this.frozen = 0;
    this.columns = 26;
  }
  getName() { return this.name; }
  getLastRow() {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      if (this.rows[i].some(cell => cell !== '' && cell !== undefined)) return i + 1;
    }
    return 0;
  }
  getLastColumn() {
    return Math.max(0, ...this.rows.map(row => row.findLastIndex(cell => cell !== '' && cell !== undefined) + 1));
  }
  getFrozenRows() { return this.frozen; }
  setFrozenRows(value) { this.frozen = value; }
  getMaxRows() { return 1000; }
  getMaxColumns() { return this.columns; }
  insertColumnsAfter(_after, count) { this.columns += count; }
  appendRow(cells) { this.rows[this.getLastRow()] = cells.slice(); }
  getRange(row, col, height, width) {
    const read = fn => Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) =>
      fn(this.rows[row - 1 + y]?.[col - 1 + x] ?? '')));
    const write = cells => {
      for (let y = 0; y < height; y++) {
        const current = this.rows[row - 1 + y] ||= [];
        for (let x = 0; x < width; x++) current[col - 1 + x] = cells[y][x];
      }
    };
    return {
      getDisplayValues: () => read(String),
      getFormulas: () => read(cell => typeof cell === 'string' && cell.startsWith('=') ? cell : ''),
      setValues: write,
      setNumberFormat: () => {},
      clearContent: () => write(read(() => ''))
    };
  }
}

class Spreadsheet {
  constructor(tabs = {}) {
    this.sheets = new Map(Object.entries(tabs).map(([name, rows]) => [name, new Sheet(name, rows)]));
  }
  getSheetByName(name) { return this.sheets.get(name) || null; }
  insertSheet(name) {
    const sheet = new Sheet(name);
    this.sheets.set(name, sheet);
    return sheet;
  }
}

module.exports = { Spreadsheet };
