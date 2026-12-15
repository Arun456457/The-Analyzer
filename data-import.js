(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  const MAX_FILE_BYTES = 25 * 1024 * 1024;
  const MISSING_TOKENS = /^(|na|n\/a|null|none|nan|-|–|—)$/i;
  const CURRENCY_RE = /(?:USD|EUR|GBP|CAD|AUD|CHF|INR|JPY|[$€£¥₹])/g;
  const CURRENCY_SYM_RE = /([$€£¥₹])/;
  const MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
    nov: 11, november: 11, dec: 12, december: 12,
  };

  function isEmptyCell(v) {
    if (v === null || v === undefined) return true;
    if (typeof v === 'number') return Number.isNaN(v);
    if (v instanceof Date) return Number.isNaN(v.getTime());
    return MISSING_TOKENS.test(String(v).trim());
  }

  /**
   * Robust numeric parser supporting currency ($1,234.50), accounting negatives (250.00),
   * percentages (15% -> 0.15), thousands separators (1,234), and European format (1.234,50).
   */
  function parseNumber(raw, numFmt = 'auto') {
    if (raw === null || raw === undefined) {
      return { ok: true, value: null, empty: true, isCurrency: false, isPercent: false, currencySymbol: null };
    }
    if (typeof raw === 'number') {
      if (Number.isFinite(raw)) {
        return { ok: true, value: raw, empty: false, isCurrency: false, isPercent: false, currencySymbol: null };
      }
      return { ok: false, value: null, empty: false, isCurrency: false, isPercent: false, currencySymbol: null };
    }
    if (raw instanceof Date) {
      return { ok: false, value: null, empty: false, isCurrency: false, isPercent: false, currencySymbol: null };
    }

    let s = String(raw).trim();
    if (MISSING_TOKENS.test(s)) {
      return { ok: true, value: null, empty: true, isCurrency: false, isPercent: false, currencySymbol: null };
    }

    let neg = false;
    const parenMatch = s.match(/^\((.+)\)$/);
    if (parenMatch) {
      neg = true;
      s = parenMatch[1].trim();
    }

    let isPercent = false;
    if (/%$/.test(s)) {
      isPercent = true;
      s = s.slice(0, -1).trim();
    }

    const symMatch = s.match(CURRENCY_SYM_RE);
    const currencySymbol = symMatch ? symMatch[1] : null;
    const isCurrency = CURRENCY_RE.test(s);
    CURRENCY_RE.lastIndex = 0;
    s = s.replace(CURRENCY_RE, '').trim();

    if (/^-/.test(s)) {
      neg = !neg;
      s = s.slice(1).trim();
    } else if (/^\+/.test(s)) {
      s = s.slice(1).trim();
    }

    // Handle cases like "$-1,234.50" where sign was after currency
    if (/^-/.test(s)) {
      neg = !neg;
      s = s.slice(1).trim();
    }

    // Remove spaces / thin spaces used as thousands separators
    s = s.replace(/[\s\u00a0\u202f]/g, '');

    if (!/^\d[\d.,]*(?:[eE][+-]?\d+)?$/.test(s)) {
      return { ok: false, value: null, empty: false, isCurrency, isPercent, currencySymbol };
    }

    // Separate scientific notation suffix if present
    let expPart = '';
    const expIdx = s.search(/[eE]/);
    let core = s;
    if (expIdx !== -1) {
      expPart = s.slice(expIdx);
      core = s.slice(0, expIdx);
    }

    const hasDot = core.includes('.');
    const hasComma = core.includes(',');
    let normalized = core;

    if (hasDot && hasComma) {
      if (core.lastIndexOf(',') > core.lastIndexOf('.')) {
        // European: 1.234,50
        normalized = core.replace(/\./g, '').replace(',', '.');
      } else {
        // US/UK: 1,234.50
        normalized = core.replace(/,/g, '');
      }
    } else if (hasComma && !hasDot) {
      const parts = core.split(',');
      if (parts.length > 2) {
        // Multiple commas: 1,234,567 -> US thousands
        if (parts.slice(1).every((p) => p.length === 3)) {
          normalized = parts.join('');
        } else {
          return { ok: false, value: null, empty: false, isCurrency, isPercent, currencySymbol };
        }
      } else {
        // Single comma
        const [left, right] = parts;
        if (numFmt === 'eu') {
          normalized = `${left}.${right}`;
        } else if (numFmt === 'us') {
          normalized = right.length === 3 && left.length <= 3 ? `${left}${right}` : `${left}.${right}`;
        } else {
          // auto: 1,234 -> 1234 (thousands); 12,50 -> 12.5 (EU decimal)
          if (right.length === 3 && left.length >= 1 && left.length <= 3 && left !== '0') {
            normalized = `${left}${right}`;
          } else {
            normalized = `${left}.${right}`;
          }
        }
      }
    } else if (hasDot && !hasComma) {
      const parts = core.split('.');
      if (parts.length > 2) {
        // Multiple dots: 1.234.567 -> EU thousands
        if (parts.slice(1).every((p) => p.length === 3)) {
          normalized = parts.join('');
        } else {
          return { ok: false, value: null, empty: false, isCurrency, isPercent, currencySymbol };
        }
      } else {
        const [left, right] = parts;
        if (numFmt === 'eu' && right.length === 3 && left.length >= 1 && left.length <= 3 && left !== '0') {
          normalized = `${left}${right}`;
        } else {
          normalized = core;
        }
      }
    }

    let num = Number(normalized + expPart);
    if (!Number.isFinite(num)) {
      return { ok: false, value: null, empty: false, isCurrency, isPercent, currencySymbol };
    }
    if (neg) num = -Math.abs(num);
    if (isPercent) num = num / 100;

    return { ok: true, value: num, empty: false, isCurrency, isPercent, currencySymbol };
  }

  function detectColumnNumberFormat(values) {
    let euScore = 0;
    let usScore = 0;
    for (let i = 0; i < values.length && i < 200; i++) {
      const s = String(values[i] == null ? '' : values[i]).trim();
      if (!s || MISSING_TOKENS.test(s)) continue;
      if (/\d\.\d{3},\d{1,4}/.test(s) || /^\(?[$€£¥₹\s-]*\d+,\d{1,2}\)?%?$/.test(s)) euScore++;
      else if (/\d,\d{3}\.\d{1,4}/.test(s) || /\d,\d{3},\d{3}/.test(s)) usScore++;
    }
    if (euScore > usScore) return 'eu';
    if (usScore > euScore) return 'us';
    return 'auto';
  }

  function makeValidUTC(y, mo, d) {
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return {
      ok: true,
      empty: false,
      ts: dt.getTime(),
      ym: `${y}-${String(mo).padStart(2, '0')}`,
      iso: `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    };
  }

  /**
   * Parses dates with explicit DMY / MDY support so ambiguous dates like 01/02/2024
   * respect the user's chosen format.
   */
  function parseDate(raw, dateOrder = 'MDY') {
    if (raw === null || raw === undefined) {
      return { ok: true, empty: true, ts: null, ym: null, iso: null };
    }
    if (raw instanceof Date) {
      if (Number.isNaN(raw.getTime())) {
        return { ok: false, empty: false, ts: null, ym: null, iso: null };
      }
      return makeValidUTC(raw.getFullYear(), raw.getMonth() + 1, raw.getDate()) ||
        { ok: false, empty: false, ts: null, ym: null, iso: null };
    }
    if (typeof raw === 'number') {
      // Excel serial date numbers (roughly 1950 to 2100)
      if (raw > 18000 && raw < 75000) {
        const utcDays = Math.floor(raw - 25569);
        const dt = new Date(utcDays * 86400000);
        return makeValidUTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()) ||
          { ok: false, empty: false, ts: null, ym: null, iso: null };
      }
      return { ok: false, empty: false, ts: null, ym: null, iso: null };
    }

    const s = String(raw).trim();
    if (MISSING_TOKENS.test(s)) {
      return { ok: true, empty: true, ts: null, ym: null, iso: null };
    }

    // ISO YYYY-MM-DD (optionally with time)
    let m = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:[T\s].*)?$/);
    if (m) {
      const res = makeValidUTC(+m[1], +m[2], +m[3]);
      return res || { ok: false, empty: false, ts: null, ym: null, iso: null };
    }

    // Slash / dash / dot numeric dates: A/B/C
    m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]m)?)?$/i);
    if (m) {
      const a = +m[1];
      const b = +m[2];
      let y = +m[3];
      if (y < 100) y += y >= 70 ? 1900 : 2000;
      let d, mo;
      if (a > 12 && b <= 12) {
        d = a;
        mo = b;
      } else if (b > 12 && a <= 12) {
        mo = a;
        d = b;
      } else if (dateOrder === 'DMY') {
        d = a;
        mo = b;
      } else {
        mo = a;
        d = b;
      }
      const res = makeValidUTC(y, mo, d);
      return res || { ok: false, empty: false, ts: null, ym: null, iso: null };
    }

    // Named month: 12-Jan-2024 or 12 Jan 2024
    m = s.match(/^(\d{1,2})[\s\-]+([a-zA-Z]{3,9})[\s,\-]+(\d{2,4})$/);
    if (m && MONTHS[m[2].toLowerCase()]) {
      let y = +m[3];
      if (y < 100) y += y >= 70 ? 1900 : 2000;
      const res = makeValidUTC(y, MONTHS[m[2].toLowerCase()], +m[1]);
      return res || { ok: false, empty: false, ts: null, ym: null, iso: null };
    }

    // Named month: Jan 12, 2024
    m = s.match(/^([a-zA-Z]{3,9})[\s\-]+(\d{1,2})[\s,]+(\d{2,4})$/);
    if (m && MONTHS[m[1].toLowerCase()]) {
      let y = +m[3];
      if (y < 100) y += y >= 70 ? 1900 : 2000;
      const res = makeValidUTC(y, MONTHS[m[1].toLowerCase()], +m[2]);
      return res || { ok: false, empty: false, ts: null, ym: null, iso: null };
    }

    return { ok: false, empty: false, ts: null, ym: null, iso: null };
  }

  function inferDateOrder(values) {
    let dmyHints = 0;
    let mdyHints = 0;
    let slashDateCount = 0;
    for (let i = 0; i < values.length && i < 300; i++) {
      const s = String(values[i] == null ? '' : values[i]).trim();
      const m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
      if (!m) continue;
      slashDateCount++;
      const a = +m[1];
      const b = +m[2];
      if (a > 12 && b <= 12) dmyHints++;
      else if (b > 12 && a <= 12) mdyHints++;
    }
    if (dmyHints > mdyHints) return { order: 'DMY', ambiguous: false };
    if (mdyHints > dmyHints) return { order: 'MDY', ambiguous: false };
    return { order: 'MDY', ambiguous: slashDateCount > 0 };
  }

  function normalizeHeaders(rawHeaders) {
    const seen = new Map();
    const issues = [];
    const headers = rawHeaders.map((raw, idx) => {
      const trimmed = String(raw == null ? '' : raw).trim();
      let base = trimmed;
      let kind = null;
      if (!base) {
        base = `Column ${idx + 1}`;
        kind = 'empty';
      }
      const count = seen.get(base) || 0;
      seen.set(base, count + 1);
      let resolved = base;
      if (count > 0) {
        resolved = `${base} (${count + 1})`;
        while (seen.has(resolved)) {
          resolved = `${base} (${count + 1}_${idx + 1})`;
        }
        seen.set(resolved, 1);
        kind = kind || 'duplicate';
      }
      if (kind) {
        issues.push({ index: idx, original: trimmed, resolved, kind });
      }
      return resolved;
    });
    return { headers, issues };
  }

  function detectColumnType(name, values, opts) {
    const nonEmpty = values.filter((v) => !isEmptyCell(v));
    if (!nonEmpty.length) {
      return { type: 'text', colNumFmt: 'auto', currencySymbol: null, ambiguousDates: false };
    }

    const colNumFmt = opts.numFmt === 'auto' ? detectColumnNumberFormat(nonEmpty) : opts.numFmt;
    let numValid = 0;
    let currCount = 0;
    let pctCount = 0;
    let sym = null;
    let dateValid = 0;
    let dateInstanceCount = 0;

    for (const v of nonEmpty) {
      if (v instanceof Date) {
        dateInstanceCount++;
        dateValid++;
        continue;
      }
      const nr = parseNumber(v, colNumFmt);
      if (nr.ok && !nr.empty) {
        numValid++;
        if (nr.isCurrency) {
          currCount++;
          if (!sym && nr.currencySymbol) sym = nr.currencySymbol;
        }
        if (nr.isPercent) pctCount++;
      } else {
        const dr = parseDate(v, opts.dateOrder === 'auto' ? 'MDY' : opts.dateOrder);
        if (dr.ok && !dr.empty) dateValid++;
      }
    }

    const total = nonEmpty.length;
    const numRatio = numValid / total;
    const dateRatio = dateValid / total;
    const distinct = new Set(nonEmpty.map((v) => String(v).trim())).size;
    const isIdName = /(^|[\s_])(id|code|zip|postal)$/i.test(name);
    const isDateName = /\b(date|day|month|year|timestamp|created|updated)\b/i.test(name);
    const isMetricName = /\b(sales|revenue|profit|amount|price|cost|income|budget|spend|qty|quantity|units|total|margin|rate|pct|percent)\b/i.test(name);

    if (dateInstanceCount / total > 0.8 || (dateRatio >= 0.75 && numRatio < 0.75) || (isDateName && dateRatio >= 0.5 && numRatio < 0.5)) {
      const inf = inferDateOrder(nonEmpty);
      return { type: 'date', colNumFmt: 'auto', currencySymbol: null, ambiguousDates: inf.ambiguous, inferredOrder: inf.order };
    }
    if (numRatio >= 0.75 || (isMetricName && numRatio >= 0.5)) {
      if (isIdName && pctCount === 0 && currCount === 0) {
        return { type: 'id', colNumFmt, currencySymbol: null, ambiguousDates: false };
      }
      if (pctCount / numValid >= 0.5) {
        return { type: 'percent', colNumFmt, currencySymbol: null, ambiguousDates: false };
      }
      if (currCount / numValid >= 0.4 || /sales|revenue|profit|amount|price|cost|income|budget|spend/i.test(name)) {
        return { type: 'currency', colNumFmt, currencySymbol: sym || '$', ambiguousDates: false };
      }
      return { type: 'number', colNumFmt, currencySymbol: null, ambiguousDates: false };
    }

    if (/order.?(id|no|number)|invoice|transaction/i.test(name) || isIdName) {
      return { type: 'id', colNumFmt: 'auto', currencySymbol: null, ambiguousDates: false };
    }
    if (distinct >= 2 && distinct <= Math.min(80, Math.max(20, Math.floor(total * 0.6)))) {
      return { type: 'category', colNumFmt: 'auto', currencySymbol: null, ambiguousDates: false };
    }
    return { type: 'text', colNumFmt: 'auto', currencySymbol: null, ambiguousDates: false };
  }

  function parseMatrixToSheet(matrix, sheetName) {
    // Drop leading completely empty rows
    let start = 0;
    while (start < matrix.length && matrix[start].every((c) => c === '' || c == null)) {
      start++;
    }
    if (start >= matrix.length - 1) {
      throw new Error('The sheet needs a header row and at least one data row.');
    }
    const rawHeaders = matrix[start];
    const body = matrix.slice(start + 1);
    const nonEmptyRows = [];
    let emptyRowsSkipped = 0;
    for (const row of body) {
      const arr = Array.isArray(row) ? row : [];
      if (arr.some((v) => v !== '' && v != null)) {
        nonEmptyRows.push(arr);
      } else {
        emptyRowsSkipped++;
      }
    }
    if (nonEmptyRows.length < 1) {
      throw new Error('The file needs a header row and at least one data row.');
    }
    // Ensure width matches longest row or header
    const maxCols = Math.max(rawHeaders.length, ...nonEmptyRows.slice(0, 50).map((r) => r.length));
    const paddedHeaders = Array.from({ length: maxCols }, (_, i) => rawHeaders[i] ?? '');
    return {
      name: sheetName || 'Sheet1',
      rawHeaders: paddedHeaders,
      rawRows: nonEmptyRows,
      emptyRowsSkipped,
    };
  }

  function readFileToSheets(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error('No file selected.'));
      if (file.size > MAX_FILE_BYTES) {
        return reject(
          new Error(
            `That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is 25 MB. Remove unused columns or split the file.`
          )
        );
      }

      const lower = file.name.toLowerCase();
      if (/\.xlsx?$/.test(lower)) {
        if (typeof global.XLSX === 'undefined') {
          return reject(
            new Error('Excel reader failed to load (offline or blocked CDN). Check your connection or export as CSV.')
          );
        }
        const reader = new FileReader();
        reader.onload = (e) => {
          try {
            const data = new Uint8Array(e.target.result);
            const wb = global.XLSX.read(data, { type: 'array', cellDates: true });
            const sheets = [];
            for (const sName of wb.SheetNames) {
              const ws = wb.Sheets[sName];
              const matrix = global.XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
              if (matrix.length >= 2) {
                try {
                  sheets.push(parseMatrixToSheet(matrix, sName));
                } catch (_) {
                  // skip empty/too-small auxiliary sheets if others exist
                }
              }
            }
            if (!sheets.length) {
              return reject(new Error('No usable worksheets found. Each sheet needs a header row and at least one data row.'));
            }
            resolve(sheets);
          } catch (err) {
            reject(new Error('Could not read the Excel workbook: ' + err.message));
          }
        };
        reader.onerror = () => reject(new Error('Could not read the Excel file.'));
        reader.readAsArrayBuffer(file);
        return;
      }

      if (typeof global.Papa === 'undefined') {
        return reject(new Error('CSV parser failed to load. Check your internet connection and reload.'));
      }
      global.Papa.parse(file, {
        header: false,
        skipEmptyLines: false,
        complete: (res) => {
          try {
            const sheet = parseMatrixToSheet(res.data || [], 'Sheet1');
            resolve([sheet]);
          } catch (err) {
            reject(err);
          }
        },
        error: (err) => reject(new Error('Could not read the CSV file: ' + err.message)),
      });
    });
  }

  function evaluateCell(raw, type, colNumFmt, dateOrder) {
    if (isEmptyCell(raw)) return { status: 'missing', value: null };
    if (type === 'number' || type === 'currency' || type === 'percent') {
      const nr = parseNumber(raw, colNumFmt);
      if (nr.empty) return { status: 'missing', value: null };
      if (!nr.ok) return { status: 'invalid', value: null };
      // If percent column receives plain number without %, keep numeric value as-is unless user marked percent explicitly?
      // Actually parseNumber divides by 100 ONLY when % sign is present, which is exact and safe!
      return { status: 'ok', value: nr.value };
    }
    if (type === 'date') {
      const dr = parseDate(raw, dateOrder);
      if (dr.empty) return { status: 'missing', value: null };
      if (!dr.ok) return { status: 'invalid', value: null };
      return { status: 'ok', value: raw instanceof Date ? dr.iso : String(raw).trim(), dateObj: dr };
    }
    return { status: 'ok', value: String(raw).trim() };
  }

  function buildImportPreview(sheets, fileName, prevOpts = {}) {
    const sheetIndex = Math.min(prevOpts.sheetIndex || 0, sheets.length - 1);
    const sheet = sheets[sheetIndex];
    const overriddenHeaders = sheet.rawHeaders.map((h, i) =>
      prevOpts.headerOverrides && prevOpts.headerOverrides[i] !== undefined
        ? prevOpts.headerOverrides[i]
        : h
    );
    const { headers, issues: headerIssues } = normalizeHeaders(overriddenHeaders);

    const dateOrderPref = prevOpts.dateOrder || 'auto';
    const numFmtPref = prevOpts.numFmt || 'auto';
    const typeOverrides = prevOpts.typeOverrides || {};

    // First pass: detect types and inferred date order
    let inferredDateOrder = 'MDY';
    let anyAmbiguousDates = false;
    const rawColumns = headers.map((_, colIdx) => sheet.rawRows.map((r) => r[colIdx]));

    const detected = headers.map((name, idx) => {
      const info = detectColumnType(name, rawColumns[idx], {
        dateOrder: dateOrderPref,
        numFmt: numFmtPref,
      });
      if (info.type === 'date') {
        if (info.inferredOrder) inferredDateOrder = info.inferredOrder;
        if (info.ambiguousDates) anyAmbiguousDates = true;
      }
      return info;
    });

    const effectiveDateOrder = dateOrderPref === 'auto' ? inferredDateOrder : dateOrderPref;

    const columns = headers.map((name, idx) => {
      const det = detected[idx];
      const effectiveType = typeOverrides[idx] || det.type;
      const colNumFmt = numFmtPref === 'auto' ? det.colNumFmt : numFmtPref;
      let missingCount = 0;
      let invalidCount = 0;
      const invalidExamples = [];
      const distinctSet = new Set();

      for (const raw of rawColumns[idx]) {
        const res = evaluateCell(raw, effectiveType, colNumFmt, effectiveDateOrder);
        if (res.status === 'missing') missingCount++;
        else if (res.status === 'invalid') {
          invalidCount++;
          if (invalidExamples.length < 3) invalidExamples.push(String(raw));
        } else {
          distinctSet.add(String(res.value));
        }
      }

      return {
        index: idx,
        name,
        rawName: sheet.rawHeaders[idx],
        detectedType: det.type,
        effectiveType,
        colNumFmt,
        currencySymbol: det.currencySymbol || '$',
        missingCount,
        invalidCount,
        invalidExamples,
        distinctCount: distinctSet.size,
      };
    });

    const previewRows = sheet.rawRows.slice(0, 20).map((row) =>
      columns.map((col) => {
        const raw = row[col.index];
        const res = evaluateCell(raw, col.effectiveType, col.colNumFmt, effectiveDateOrder);
        return {
          raw: raw instanceof Date ? res.value : raw,
          status: res.status,
        };
      })
    );

    return {
      fileName,
      sheets,
      sheetIndex,
      sheetName: sheet.name,
      confirmedRowCount: sheet.rawRows.length,
      emptyRowsSkipped: sheet.emptyRowsSkipped,
      headerIssues,
      dateOrder: dateOrderPref,
      effectiveDateOrder,
      anyAmbiguousDates,
      numFmt: numFmtPref,
      headerOverrides: prevOpts.headerOverrides || {},
      typeOverrides,
      columns,
      previewRows,
    };
  }

  function buildDatasetFromRows(name, keys, rows, meta) {
    const cols = { num: [], cat: [], date: null, id: null, cust: null };
    const u = {};

    for (const k of keys) {
      const m = meta[k] || {};
      const vals = rows.map((r) => r[k]).filter((v) => v !== null && v !== undefined && v !== '');
      u[k] = new Set(vals).size;
      if (m.type === 'date' && !cols.date) cols.date = k;
      else if ((m.type === 'number' || m.type === 'currency' || m.type === 'percent') && u[k] > 0) {
        cols.num.push(k);
      } else if (m.type === 'category' && u[k] >= 1) {
        cols.cat.push(k);
      } else if (m.type === 'id') {
        if (/order.?(id|no|number)|invoice|transaction/i.test(k) && !cols.id) cols.id = k;
      }
      if (/order.?(id|no|number)|invoice|transaction/i.test(k) && !cols.id) cols.id = k;
      if (/customer|client/i.test(k) && u[k] > 1 && !cols.cust) cols.cust = k;
    }

    // Fallback: if no category column detected explicitly, promote low-cardinality text columns
    if (!cols.cat.length) {
      for (const k of keys) {
        const m = meta[k] || {};
        if (m.type === 'text' && u[k] >= 1 && u[k] <= 80) {
          cols.cat.push(k);
          m.type = 'category';
        }
      }
    }

    let min = '';
    let max = '';
    if (cols.date) {
      const dateCol = cols.date;
      const dateOrder = (meta[dateCol] && meta[dateCol].dateOrder) || 'MDY';
      const ds = [];
      for (const r of rows) {
        const dr = parseDate(r[dateCol], dateOrder);
        if (dr.ok && !dr.empty) {
          r.__d = dr.ts;
          r.__m = dr.ym;
          r.__iso = dr.iso;
          ds.push(dr.ts);
        } else {
          r.__d = NaN;
          r.__m = null;
          r.__iso = null;
        }
      }
      if (ds.length) {
        min = new Date(Math.min(...ds)).toISOString().slice(0, 10);
        max = new Date(Math.max(...ds)).toISOString().slice(0, 10);
      } else {
        cols.date = null;
      }
    }

    return {
      id: 'ds_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name,
      rows,
      cols,
      keys,
      u,
      min,
      max,
      meta,
      calcCols: [],
      vers: [
        {
          n: 'Original import',
          rowsAffected: rows.length,
          valuesAffected: 0,
          rows: rows.map((r) => ({ ...r })),
          keys: keys.slice(),
          cols: JSON.parse(JSON.stringify(cols)),
          meta: JSON.parse(JSON.stringify(meta)),
        },
      ],
      rej: new Set(),
    };
  }

  function commitImport(preview) {
    const sheet = preview.sheets[preview.sheetIndex];
    const keys = preview.columns.map((c) => c.name);
    const meta = {};
    preview.columns.forEach((c) => {
      meta[c.name] = {
        type: c.effectiveType,
        numFmt: c.colNumFmt,
        currencySymbol: c.currencySymbol || '$',
        isRatio: c.effectiveType === 'percent',
        dateOrder: preview.effectiveDateOrder,
        invalidCount: c.invalidCount,
      };
    });

    const rows = sheet.rawRows.map((rawRow) => {
      const obj = {};
      preview.columns.forEach((col) => {
        const raw = rawRow[col.index];
        const res = evaluateCell(raw, col.effectiveType, col.colNumFmt, preview.effectiveDateOrder);
        if (res.status === 'invalid') {
          obj[col.name] = null;
        } else {
          obj[col.name] = res.value;
        }
      });
      return obj;
    });

    const dsName =
      preview.sheets.length > 1 ? `${preview.fileName} (${preview.sheetName})` : preview.fileName;
    const dataset = buildDatasetFromRows(dsName, keys, rows, meta);
    dataset.fileName = preview.fileName;
    dataset.sheetNames = preview.sheets.map((s) => s.name);
    dataset.sheetIndex = preview.sheetIndex;
    dataset.rawSheets = preview.sheets;
    return dataset;
  }

  function ingestSampleRows(rawRows, name) {
    const keys = Object.keys(rawRows[0] || {});
    const meta = {};
    for (const k of keys) {
      const vals = rawRows.map((r) => r[k]);
      const det = detectColumnType(k, vals, { dateOrder: 'MDY', numFmt: 'us' });
      meta[k] = {
        type: det.type,
        numFmt: det.colNumFmt,
        currencySymbol: det.currencySymbol || '$',
        isRatio: det.type === 'percent',
        dateOrder: 'MDY',
        invalidCount: 0,
      };
    }
    return buildDatasetFromRows(name, keys, rawRows, meta);
  }

  DA.imp = {
    MAX_FILE_BYTES,
    isEmptyCell,
    parseNumber,
    detectColumnNumberFormat,
    parseDate,
    inferDateOrder,
    normalizeHeaders,
    detectColumnType,
    readFileToSheets,
    buildImportPreview,
    buildDatasetFromRows,
    commitImport,
    ingestSampleRows,
  };
})(typeof window !== 'undefined' ? window : globalThis);
