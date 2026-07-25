window.RIDFileParser = (() => {
  const NUMBER_HEADERS = ["number", "drawno", "draw", "result", "spin", "value"];
  const TIME_HEADERS = ["drawtime", "time", "timestamp", "datetime", "date"];

  function normalized(value) {
    return String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  function isValidNumber(value) {
    if (value === null || value === undefined || String(value).trim() === "") return false;
    const number = Number(value);
    return Number.isInteger(number) && number >= 0 && number <= 36;
  }

  function parseCsv(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      const next = text[i + 1];
      if (char === '"' && quoted && next === '"') { cell += '"'; i += 1; continue; }
      if (char === '"') { quoted = !quoted; continue; }
      if (char === "," && !quoted) { row.push(cell); cell = ""; continue; }
      if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && next === "\n") i += 1;
        row.push(cell); cell = "";
        if (row.some(value => String(value).trim() !== "")) rows.push(row);
        row = [];
        continue;
      }
      cell += char;
    }
    row.push(cell);
    if (row.some(value => String(value).trim() !== "")) rows.push(row);
    return rows;
  }

  function parseDateValue(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (typeof value === "number" && window.XLSX?.SSF) {
      const parsed = XLSX.SSF.parse_date_code(value);
      if (parsed) return new Date(parsed.y, parsed.m - 1, parsed.d, parsed.H, parsed.M, parsed.S || 0);
    }
    const text = String(value ?? "").trim();
    if (!text) return null;
    const dmy = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
    if (dmy) {
      let [, day, month, year, hour = "0", minute = "0", second = "0", meridiem] = dmy;
      day = Number(day); month = Number(month); year = Number(year); hour = Number(hour); minute = Number(minute); second = Number(second);
      if (year < 100) year += 2000;
      if (meridiem) {
        if (meridiem.toUpperCase() === "PM" && hour < 12) hour += 12;
        if (meridiem.toUpperCase() === "AM" && hour === 12) hour = 0;
      }
      const date = new Date(year, month - 1, day, hour, minute, second);
      if (!Number.isNaN(date.getTime())) return date;
    }
    const native = new Date(text);
    return Number.isNaN(native.getTime()) ? null : native;
  }

  function detectColumns(rows) {
    const scanLimit = Math.min(rows.length, 80);
    for (let r = 0; r < scanLimit; r += 1) {
      const labels = (rows[r] || []).map(normalized);
      const numberIndex = labels.findIndex(label => NUMBER_HEADERS.includes(label));
      if (numberIndex >= 0) {
        const timeIndex = labels.findIndex(label => TIME_HEADERS.includes(label));
        return { headerRow: r, numberIndex, timeIndex, method: "header" };
      }
    }

    const maxColumns = rows.slice(0, 5000).reduce((max, row) => Math.max(max, row.length), 0);
    let best = { numberIndex: 0, score: -1, valid: 0, nonblank: 0 };
    for (let c = 0; c < maxColumns; c += 1) {
      let valid = 0;
      let nonblank = 0;
      const sample = rows.slice(0, 5000);
      sample.forEach(row => {
        const value = row[c];
        if (value !== null && value !== undefined && String(value).trim() !== "") {
          nonblank += 1;
          if (isValidNumber(value)) valid += 1;
        }
      });
      const ratio = nonblank ? valid / nonblank : 0;
      const score = ratio * 100000 + valid;
      if (score > best.score) best = { numberIndex: c, score, valid, nonblank };
    }
    return { headerRow: -1, numberIndex: best.numberIndex, timeIndex: -1, method: "automatic" };
  }

  function extractFromSheets(sheets) {
    const records = [];
    let rawRows = 0;
    let invalidRows = 0;
    const detections = [];

    sheets.forEach(({ name, rows }) => {
      const columns = detectColumns(rows);
      detections.push({ sheet: name, ...columns });
      rows.forEach((row, rowIndex) => {
        rawRows += 1;
        if (rowIndex === columns.headerRow) return;
        const value = row[columns.numberIndex];
        if (!isValidNumber(value)) { invalidRows += 1; return; }
        const time = columns.timeIndex >= 0 ? parseDateValue(row[columns.timeIndex]) : null;
        records.push({ number: Number(value), time, order: records.length });
      });
    });

    const timestamped = records.filter(record => record.time).length;
    if (timestamped >= Math.max(2, records.length * 0.8)) {
      records.sort((a, b) => a.time - b.time || a.order - b.order);
    }

    return {
      records,
      spins: records.map(record => record.number),
      report: {
        rawRows,
        validSpins: records.length,
        invalidRows,
        sortedByTimestamp: timestamped >= Math.max(2, records.length * 0.8),
        timestampedRecords: timestamped,
        detections
      }
    };
  }

  async function readFile(file) {
    if (!file) throw new Error("Choose a file first.");
    const extension = file.name.split(".").pop().toLowerCase();
    if (["xlsx", "xls", "xlsm"].includes(extension)) {
      if (!window.XLSX) throw new Error("Excel support could not load. Connect to the internet and refresh the page.");
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array", cellDates: true, dense: false });
      const sheets = workbook.SheetNames.map(name => ({
        name,
        rows: XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: null, raw: true, blankrows: false })
      }));
      return extractFromSheets(sheets);
    }

    const text = await file.text();
    if (extension === "csv") return extractFromSheets([{ name: file.name, rows: parseCsv(text) }]);

    const tokens = text.split(/[\s,;|]+/).filter(Boolean);
    const records = tokens.filter(isValidNumber).map((token, index) => ({ number: Number(token), time: null, order: index }));
    const spins = records.map(record => record.number);
    return {
      records,
      spins,
      report: {
        rawRows: tokens.length,
        validSpins: spins.length,
        invalidRows: tokens.length - spins.length,
        sortedByTimestamp: false,
        timestampedRecords: 0,
        detections: [{ sheet: file.name, numberIndex: 0, timeIndex: -1, method: "text tokens" }]
      }
    };
  }

  return { readFile };
})();
