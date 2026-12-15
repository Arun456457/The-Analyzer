(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  const pri = (k) =>
    /sales|revenue|amount|total/i.test(k)
      ? 3
      : /profit|income|margin/i.test(k)
      ? 2
      : /quantity|units|qty/i.test(k)
      ? 1
      : 0;

  function isMoneyCol(k, D) {
    if (!k) return false;
    const m = D && D.meta && D.meta[k];
    if (m && m.type === 'percent') return false;
    if (m && m.type === 'currency') return true;
    if (m && m.type === 'number' && /margin|rate|pct|percent|ratio|growth|share/i.test(k)) return false;
    return /sales|revenue|profit|amount|price|cost|income|budget|spend/i.test(k);
  }

  function isRatioPct(k, D) {
    if (!k) return false;
    const m = D && D.meta && D.meta[k];
    return !!(m && (m.type === 'percent' || m.isRatio));
  }

  function nf(v, k, D) {
    if (v == null || !Number.isFinite(v)) return '–';
    if (k && isRatioPct(k, D)) {
      const pct = v * 100;
      const abs = Math.abs(pct);
      return (pct < 0 ? '-' : '') + abs.toLocaleString(undefined, { maximumFractionDigits: abs < 10 ? 2 : 1 }) + '%';
    }
    const a = Math.abs(v);
    const s =
      a >= 1e9
        ? (a / 1e9).toFixed(2) + 'B'
        : a >= 1e6
        ? (a / 1e6).toFixed(2) + 'M'
        : a >= 1e4
        ? (a / 1e3).toFixed(1) + 'K'
        : a.toLocaleString(undefined, { maximumFractionDigits: a < 100 ? 2 : 0 });
    const sym = k && isMoneyCol(k, D) ? ((D && D.meta && D.meta[k] && D.meta[k].currencySymbol) || '$') : '';
    return (v < 0 ? '-' : '') + sym + s;
  }

  function sum(rows, k) {
    let total = 0;
    for (const r of rows) {
      const v = r[k];
      if (typeof v === 'number' && Number.isFinite(v)) total += v;
    }
    return total;
  }

  function computeNumericStats(vals) {
    const s = vals.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
    if (!s.length) return null;
    const q = (p) => {
      const idx = (s.length - 1) * p;
      const lo = Math.floor(idx);
      const hi = Math.ceil(idx);
      return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
    };
    const q1 = q(0.25);
    const median = q(0.5);
    const q3 = q(0.75);
    const iqr = q3 - q1;
    const loBound = q1 - 1.5 * iqr;
    const hiBound = q3 + 1.5 * iqr;
    const outliers = iqr > 0 ? s.filter((x) => x < loBound || x > hiBound) : [];
    const total = s.reduce((a, b) => a + b, 0);
    return {
      count: s.length,
      min: s[0],
      max: s[s.length - 1],
      mean: total / s.length,
      median,
      q1,
      q3,
      iqr,
      loBound,
      hiBound,
      outliersCount: outliers.length,
    };
  }

  function profileDataset(D) {
    const R = D.rows;
    const c = D.cols;
    return D.keys.map((k) => {
      const meta = (D.meta && D.meta[k]) || {};
      const v = R.map((r) => r[k]);
      const missing = v.filter((x) => x === null || x === undefined || x === '').length;
      const invalid = meta.invalidCount || 0;
      const distinct = new Set(v.filter((x) => x !== null && x !== undefined && x !== '')).size;
      const isNum = c.num.includes(k);
      const isDate = k === c.date || meta.type === 'date';
      const typeLabel = isDate
        ? 'Date'
        : meta.type === 'currency'
        ? 'Currency'
        : meta.type === 'percent'
        ? 'Percent'
        : isNum
        ? 'Number'
        : c.cat.includes(k)
        ? 'Category'
        : meta.type === 'id'
        ? 'ID'
        : 'Text';

      let details = `${distinct.toLocaleString()} distinct values`;
      let stats = null;
      let outliersCount = 0;
      let badDates = 0;

      if (isNum) {
        stats = computeNumericStats(v);
        if (stats) {
          outliersCount = stats.outliersCount;
          details = `${nf(stats.min, k, D)} to ${nf(stats.max, k, D)} (avg ${nf(stats.mean, k, D)}), ${outliersCount} potential outliers`;
        } else {
          details = 'No numeric values';
        }
      } else if (isDate) {
        if (k === c.date) {
          badDates = R.filter((r) => r[k] !== '' && r[k] != null && !Number.isFinite(r.__d)).length;
          details = `${D.min || '–'} to ${D.max || '–'}${badDates ? `, ${badDates} invalid` : ''}`;
        }
      }

      return {
        key: k,
        type: typeLabel,
        rawType: meta.type || (isNum ? 'number' : isDate ? 'date' : c.cat.includes(k) ? 'category' : 'text'),
        missing,
        invalid: Math.max(invalid, badDates),
        distinct,
        outliersCount,
        stats,
        details,
        isCalculated: !!meta.isCalculated,
      };
    });
  }

  /**
   * Safe arithmetic formula compiler for calculated columns.
   * Supports [Column Name], numbers, +, -, *, /, (), ABS(), ROUND(x, d).
   */
  function tokenizeFormula(expr) {
    const tokens = [];
    let i = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '[') {
        const end = expr.indexOf(']', i + 1);
        if (end === -1) throw new Error('Unclosed column bracket "[" in formula.');
        tokens.push({ t: 'col', v: expr.slice(i + 1, end).trim() });
        i = end + 1;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        const m = expr.slice(i).match(/^\d+(?:\.\d+)?/);
        if (!m) throw new Error('Invalid number in formula.');
        tokens.push({ t: 'num', v: Number(m[0]) });
        i += m[0].length;
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        const m = expr.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
        tokens.push({ t: 'fn', v: m[0].toUpperCase() });
        i += m[0].length;
        continue;
      }
      if ('+-*/(),'.includes(ch)) {
        tokens.push({ t: 'op', v: ch });
        i++;
        continue;
      }
      throw new Error(`Unexpected character "${ch}" in formula.`);
    }
    return tokens;
  }

  function compileFormula(expr, validKeys) {
    if (!expr || !expr.trim()) throw new Error('Enter a formula expression.');
    const tokens = tokenizeFormula(expr);
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function parseExpr() {
      let left = parseTerm();
      while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
        const op = next().v;
        const right = parseTerm();
        const l = left;
        const r = right;
        left = (row) => {
          const a = l(row);
          const b = r(row);
          if (a == null || b == null) return null;
          return op === '+' ? a + b : a - b;
        };
      }
      return left;
    }

    function parseTerm() {
      let left = parseUnary();
      while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/')) {
        const op = next().v;
        const right = parseUnary();
        const l = left;
        const r = right;
        left = (row) => {
          const a = l(row);
          const b = r(row);
          if (a == null || b == null) return null;
          if (op === '/') return b === 0 ? null : a / b;
          return a * b;
        };
      }
      return left;
    }

    function parseUnary() {
      if (peek() && peek().t === 'op' && peek().v === '-') {
        next();
        const fn = parseUnary();
        return (row) => {
          const v = fn(row);
          return v == null ? null : -v;
        };
      }
      if (peek() && peek().t === 'op' && peek().v === '+') {
        next();
        return parseUnary();
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of formula.');
      if (tok.t === 'num') {
        next();
        return () => tok.v;
      }
      if (tok.t === 'col') {
        next();
        if (!validKeys.includes(tok.v)) {
          throw new Error(`Unknown column "[${tok.v}]".`);
        }
        const colName = tok.v;
        return (row) => {
          const v = row[colName];
          return typeof v === 'number' && Number.isFinite(v) ? v : null;
        };
      }
      if (tok.t === 'fn') {
        next();
        const fname = tok.v;
        if (!peek() || peek().t !== 'op' || peek().v !== '(') {
          throw new Error(`Expected "(" after function ${fname}.`);
        }
        next();
        const args = [];
        if (!peek() || peek().v !== ')') {
          args.push(parseExpr());
          while (peek() && peek().t === 'op' && peek().v === ',') {
            next();
            args.push(parseExpr());
          }
        }
        if (!peek() || peek().v !== ')') throw new Error(`Missing ")" after ${fname}(...).`);
        next();
        if (fname === 'ABS' && args.length === 1) {
          return (row) => {
            const v = args[0](row);
            return v == null ? null : Math.abs(v);
          };
        }
        if (fname === 'ROUND' && (args.length === 1 || args.length === 2)) {
          return (row) => {
            const v = args[0](row);
            if (v == null) return null;
            const d = args[1] ? args[1](row) || 0 : 0;
            const factor = Math.pow(10, Math.round(d));
            return Math.round(v * factor) / factor;
          };
        }
        throw new Error(`Unsupported function "${fname}". Use ABS(x) or ROUND(x, digits).`);
      }
      if (tok.t === 'op' && tok.v === '(') {
        next();
        const inner = parseExpr();
        if (!peek() || peek().t !== 'op' || peek().v !== ')') {
          throw new Error('Missing closing ")".');
        }
        next();
        return inner;
      }
      throw new Error('Invalid token in formula.');
    }

    const fn = parseExpr();
    if (pos < tokens.length) throw new Error('Unexpected trailing text in formula.');
    return fn;
  }

  function applyCalculatedColumn(D, { name, expr, format = 'number' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Give the calculated column a name.');
    if (D.keys.includes(cleanName) && !(D.meta[cleanName] && D.meta[cleanName].isCalculated)) {
      throw new Error(`Column "${cleanName}" already exists.`);
    }

    const fn = compileFormula(expr, D.keys);
    let computedCount = 0;
    for (const r of D.rows) {
      const val = fn(r);
      r[cleanName] = val != null && Number.isFinite(val) ? val : null;
      if (r[cleanName] != null) computedCount++;
    }

    if (!D.keys.includes(cleanName)) D.keys.push(cleanName);
    if (!D.cols.num.includes(cleanName)) D.cols.num.push(cleanName);
    D.meta = D.meta || {};
    D.meta[cleanName] = {
      type: format === 'percent' ? 'percent' : format === 'currency' ? 'currency' : 'number',
      isRatio: format === 'percent',
      currencySymbol: '$',
      isCalculated: true,
      expr,
    };
    D.u[cleanName] = new Set(D.rows.map((r) => r[cleanName]).filter((v) => v != null)).size;
    D.calcCols = (D.calcCols || []).filter((c) => c.name !== cleanName);
    D.calcCols.push({ name: cleanName, expr, format });

    D.vers.push({
      n: `Added calculated column "${cleanName}" (${expr})`,
      rowsAffected: D.rows.length,
      valuesAffected: computedCount,
      rows: D.rows.map((r) => ({ ...r })),
      keys: D.keys.slice(),
      cols: JSON.parse(JSON.stringify(D.cols)),
      meta: JSON.parse(JSON.stringify(D.meta)),
    });
    return computedCount;
  }

  function getCalculatedPresets(D) {
    const findCol = (re) => D.cols.num.find((k) => re.test(k));
    const sales = findCol(/^(sales|revenue|total.?sales|gross.?sales)$/i) || findCol(/sales|revenue/i);
    const profit = findCol(/^(profit|net.?profit|gross.?profit|income)$/i) || findCol(/profit/i);
    const cost = findCol(/^(cost|cogs|expense|expenses)$/i) || findCol(/cost/i);
    const qty = findCol(/^(quantity|qty|units)$/i) || findCol(/quantity|units/i);

    const presets = [];
    if (profit && sales && profit !== sales) {
      presets.push({
        label: 'Profit Margin (%)',
        name: 'Profit Margin',
        expr: `[${profit}] / [${sales}]`,
        format: 'percent',
      });
    } else if (sales && cost && sales !== cost) {
      presets.push({
        label: 'Profit ($)',
        name: 'Profit',
        expr: `[${sales}] - [${cost}]`,
        format: 'currency',
      });
      presets.push({
        label: 'Profit Margin (%)',
        name: 'Profit Margin',
        expr: `([${sales}] - [${cost}]) / [${sales}]`,
        format: 'percent',
      });
    }
    if (sales && qty && sales !== qty) {
      presets.push({
        label: 'Unit Price ($)',
        name: 'Unit Price',
        expr: `[${sales}] / [${qty}]`,
        format: 'currency',
      });
    }
    if (profit && qty && profit !== qty) {
      presets.push({
        label: 'Profit per Unit ($)',
        name: 'Profit per Unit',
        expr: `[${profit}] / [${qty}]`,
        format: 'currency',
      });
    }
    return presets;
  }

  function consecutiveMonth(a, b) {
    const [y1, m1] = a.split('-').map(Number);
    const [y2, m2] = b.split('-').map(Number);
    return y2 * 12 + m2 - (y1 * 12 + m1) === 1;
  }

  function computeKPIs(D, rows) {
    const c = D.cols;
    const K = [];
    const sortedNum = c.num.slice().sort((a, b) => pri(b) - pri(a));

    sortedNum.slice(0, 3).forEach((k) => {
      const avgOnly = isRatioPct(k, D);
      K.push({
        t: (avgOnly ? 'Avg ' : 'Total ') + k,
        k,
        f: (r) => {
          if (avgOnly) {
            const vals = r.map((x) => x[k]).filter((v) => typeof v === 'number' && Number.isFinite(v));
            return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
          }
          return sum(r, k);
        },
      });
    });

    // Weighted Profit Margin KPI if Profit & Sales exist
    const salesCol = c.num.find((k) => /sales|revenue/i.test(k));
    const profitCol = c.num.find((k) => /profit/i.test(k));
    if (salesCol && profitCol && !c.num.some((k) => /margin/i.test(k))) {
      K.push({
        t: 'Profit Margin',
        k: '__margin',
        isPct: true,
        f: (r) => {
          const s = sum(r, salesCol);
          return s ? sum(r, profitCol) / s : null;
        },
      });
    }

    if (c.id) {
      K.push({ t: 'Total orders', n: 1, f: (r) => new Set(r.map((x) => x[c.id]).filter(Boolean)).size });
      const s = c.num.find((k) => pri(k) === 3);
      if (s) {
        K.push({
          t: 'Avg order value',
          k: s,
          f: (r) => {
            const o = new Set(r.map((x) => x[c.id]).filter(Boolean)).size;
            return o ? sum(r, s) / o : null;
          },
        });
      }
    } else {
      K.push({ t: 'Records', n: 1, f: (r) => r.length });
    }

    if (c.cust) {
      K.push({ t: 'Customers', n: 1, f: (r) => new Set(r.map((x) => x[c.cust]).filter(Boolean)).size });
    }

    const byMonth = new Map();
    if (c.date) {
      for (const r of rows) {
        if (r.__m) {
          if (!byMonth.has(r.__m)) byMonth.set(r.__m, []);
          byMonth.get(r.__m).push(r);
        }
      }
    }
    const monthKeys = [...byMonth.keys()].sort();

    return K.map((item) => {
      const val = item.f(rows);
      const series = monthKeys.map((m) => item.f(byMonth.get(m)));
      let momDelta = null;
      let yoyDelta = null;

      if (monthKeys.length > 1 && consecutiveMonth(monthKeys[monthKeys.length - 2], monthKeys[monthKeys.length - 1])) {
        const a = series[series.length - 2];
        const b = series[series.length - 1];
        if (a && b != null && Number.isFinite(a) && Number.isFinite(b)) {
          momDelta = ((b - a) / Math.abs(a)) * 100;
        }
      }

      if (monthKeys.length >= 13) {
        const lastM = monthKeys[monthKeys.length - 1];
        const [yy, mm] = lastM.split('-').map(Number);
        const priorYearM = `${yy - 1}-${String(mm).padStart(2, '0')}`;
        const pyIdx = monthKeys.indexOf(priorYearM);
        if (pyIdx !== -1) {
          const a = series[pyIdx];
          const b = series[series.length - 1];
          if (a && b != null && Number.isFinite(a) && Number.isFinite(b)) {
            yoyDelta = ((b - a) / Math.abs(a)) * 100;
          }
        }
      }

      return {
        title: item.t,
        col: item.k,
        isCount: !!item.n,
        isPct: !!item.isPct,
        value: val,
        formatted: item.n
          ? Number(val || 0).toLocaleString()
          : item.isPct
          ? val == null
            ? '–'
            : (val * 100).toFixed(1) + '%'
          : nf(val, item.k, D),
        series,
        momDelta,
        yoyDelta,
      };
    });
  }

  function explainDataset(D, rows) {
    const activeRows = rows || D.rows;
    const c = D.cols;
    const sortedNum = c.num.slice().sort((a, b) => pri(b) - pri(a));
    const mainMetric = sortedNum[0] || null;
    const mainCat = c.cat[0] || null;

    const overviewParts = [
      `${D.name} contains ${D.rows.length.toLocaleString()} rows and ${D.keys.length} columns`,
    ];
    if (c.date && D.min && D.max) {
      overviewParts.push(`spanning ${D.min} to ${D.max} (by ${c.date})`);
    }
    if (D.sheetNames && D.sheetNames.length > 1) {
      overviewParts.push(`across ${D.sheetNames.length} Excel worksheets`);
    }
    const overview = overviewParts.join(' ') + '.';

    const bullets = [];
    if (sortedNum.length) {
      bullets.push(`Measured numbers: ${sortedNum.join(', ')}.`);
    } else {
      bullets.push('No numeric columns detected — charts analyze row counts across categories and dates.');
    }

    if (c.cat.length) {
      bullets.push(
        `Grouping categories: ${c.cat.map((k) => `${k} (${D.u[k] || 0})`).join(', ')}.`
      );
    }

    if (mainMetric && mainCat && activeRows.length) {
      const totals = new Map();
      let grand = 0;
      for (const r of activeRows) {
        const key = r[mainCat];
        const v = r[mainMetric];
        if (key != null && key !== '' && typeof v === 'number' && Number.isFinite(v)) {
          totals.set(key, (totals.get(key) || 0) + v);
          grand += v;
        }
      }
      if (totals.size) {
        const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
        const [topK, topV] = sorted[0];
        const share = grand > 0 ? ` (${((topV / grand) * 100).toFixed(1)}% of total)` : '';
        bullets.push(`Top ${mainCat} by ${mainMetric}: "${topK}" at ${nf(topV, mainMetric, D)}${share}.`);
      }
    }

    let missingCells = 0;
    for (const r of activeRows) {
      for (const k of D.keys) {
        if (r[k] == null || r[k] === '') missingCells++;
      }
    }
    if (missingCells > 0) {
      bullets.push(
        `Data health note: ${missingCells.toLocaleString()} empty cells in current view (check Data quality to clean or fill them).`
      );
    } else {
      bullets.push('Data health: 0 missing values in the current view.');
    }

    return { overview, bullets };
  }

  DA.prof = {
    pri,
    isMoneyCol,
    isRatioPct,
    nf,
    sum,
    computeNumericStats,
    profileDataset,
    compileFormula,
    applyCalculatedColumn,
    getCalculatedPresets,
    computeKPIs,
    explainDataset,
  };
})(typeof window !== 'undefined' ? window : globalThis);

