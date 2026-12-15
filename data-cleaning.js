
(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  function rebuildColumnIndex(D) {
    const cols = { num: [], cat: [], date: null, id: null, cust: null };
    const u = {};
    for (const k of D.keys) {
      const m = (D.meta && D.meta[k]) || {};
      const vals = D.rows.map((r) => r[k]).filter((v) => v !== null && v !== undefined && v !== '');
      u[k] = new Set(vals).size;
      if (m.type === 'date' && !cols.date) {
        cols.date = k;
      } else if (m.type === 'number' || m.type === 'currency' || m.type === 'percent') {
        cols.num.push(k);
      } else if (m.type === 'category') {
        cols.cat.push(k);
      }
      if (/order.?(id|no|number)|invoice|transaction/i.test(k) && !cols.id) cols.id = k;
      if (/customer|client/i.test(k) && u[k] > 1 && !cols.cust) cols.cust = k;
    }

    D.cols = cols;
    D.u = u;

    if (cols.date) {
      const dateOrder = (D.meta[cols.date] && D.meta[cols.date].dateOrder) || 'MDY';
      const ds = [];
      for (const r of D.rows) {
        const dr = DA.imp.parseDate(r[cols.date], dateOrder);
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
        D.min = new Date(Math.min(...ds)).toISOString().slice(0, 10);
        D.max = new Date(Math.max(...ds)).toISOString().slice(0, 10);
      } else {
        D.min = '';
        D.max = '';
      }
    } else {
      D.min = '';
      D.max = '';
    }
  }

  function pushVersion(D, label, rowsAffected, valuesAffected, newRows) {
    D.rows = newRows;
    rebuildColumnIndex(D);
    D.vers.push({
      n: label,
      rowsAffected,
      valuesAffected,
      rows: D.rows.map((r) => ({ ...r })),
      keys: D.keys.slice(),
      cols: JSON.parse(JSON.stringify(D.cols)),
      meta: JSON.parse(JSON.stringify(D.meta)),
    });
  }

  function scanProposals(D) {
    const R = D.rows;
    const ops = [];
    const keyFn = (r) => JSON.stringify(D.keys.map((k) => r[k]));
    const seen = new Set();
    let dup = 0;
    R.forEach((r) => {
      const s = keyFn(r);
      if (seen.has(s)) dup++;
      else seen.add(s);
    });
    if (dup) {
      ops.push({
        id: 'dup',
        t: `Remove ${dup} exact duplicate rows`,
        d: 'Keeps the first copy of each repeated row.',
        n: R.length - dup,
        rowsAffected: dup,
        valuesAffected: dup * D.keys.length,
        f: (rows) => {
          const s = new Set();
          return {
            rows: rows.filter((r) => {
              const x = keyFn(r);
              if (s.has(x)) return false;
              s.add(x);
              return true;
            }),
            rowsAffected: dup,
            valuesAffected: dup * D.keys.length,
          };
        },
      });
    }

    D.cols.cat.forEach((k) => {
      const g = {};
      R.forEach((r) => {
        const v = r[k];
        if (v == null || v === '') return;
        const z = String(v).trim().toLowerCase().replace(/\s+/g, ' ');
        g[z] = g[z] || {};
        g[z][v] = (g[z][v] || 0) + 1;
      });
      const mp = {};
      let distinctMerged = 0;
      Object.values(g).forEach((vs) => {
        const e = Object.entries(vs);
        if (e.length > 1) {
          const best = e.sort((a, b) => b[1] - a[1])[0][0];
          e.forEach(([v]) => {
            if (v !== best) {
              mp[v] = best;
              distinctMerged++;
            }
          });
        }
      });
      if (distinctMerged) {
        let affectedVals = 0;
        R.forEach((r) => {
          if (mp[r[k]] != null) affectedVals++;
        });
        ops.push({
          id: 'norm|' + k,
          t: `Merge ${distinctMerged} inconsistent labels in ${k}`,
          d:
            'Examples: ' +
            Object.entries(mp)
              .slice(0, 3)
              .map(([a, b]) => `“${a}” → “${b}”`)
              .join(', ') +
            '.',
          n: R.length,
          rowsAffected: affectedVals,
          valuesAffected: affectedVals,
          f: (rows) => ({
            rows: rows.map((r) => (mp[r[k]] != null ? { ...r, [k]: mp[r[k]] } : { ...r })),
            rowsAffected: affectedVals,
            valuesAffected: affectedVals,
          }),
        });
      }
    });

    D.cols.num.forEach((k) => {
      const m = R.filter((r) => r[k] == null).length;
      if (m) {
        ops.push({
          id: 'miss|' + k,
          t: `Remove ${m} rows with missing ${k}`,
          d: 'Optional. Missing values stay missing unless you approve this or replace them below.',
          n: R.length - m,
          rowsAffected: m,
          valuesAffected: m,
          f: (rows) => ({
            rows: rows.filter((r) => r[k] != null).map((r) => ({ ...r })),
            rowsAffected: m,
            valuesAffected: m,
          }),
        });
      }
    });

    return ops.filter((o) => !D.rej.has(o.id));
  }

  function applyProposal(D, op) {
    const res = op.f(D.rows);
    pushVersion(D, op.t, res.rowsAffected, res.valuesAffected, res.rows);
  }

  function changeColumnType(D, col, targetType, dateOrder = 'MDY', numFmt = 'auto') {
    if (!D.keys.includes(col)) throw new Error('Column not found.');
    let changedValues = 0;
    let invalidNulled = 0;

    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      const raw = copy[col];
      if (DA.imp.isEmptyCell(raw)) {
        copy[col] = null;
        return copy;
      }
      if (targetType === 'number' || targetType === 'currency' || targetType === 'percent') {
        const nr = DA.imp.parseNumber(raw, numFmt);
        if (nr.ok && !nr.empty) {
          if (copy[col] !== nr.value) changedValues++;
          copy[col] = nr.value;
        } else {
          copy[col] = null;
          changedValues++;
          invalidNulled++;
        }
      } else if (targetType === 'date') {
        const dr = DA.imp.parseDate(raw, dateOrder);
        if (dr.ok && !dr.empty) {
          if (copy[col] !== dr.iso) changedValues++;
          copy[col] = dr.iso;
        } else {
          copy[col] = null;
          changedValues++;
          invalidNulled++;
        }
      } else {
        const str = String(raw).trim();
        if (copy[col] !== str) changedValues++;
        copy[col] = str;
      }
      return copy;
    });

    if (targetType !== 'number' && targetType !== 'currency' && targetType !== 'percent') {
      const remainingNum = D.cols.num.filter((k) => k !== col);
      if (!remainingNum.length) {
        throw new Error('At least one numeric column is required for charts and KPIs.');
      }
    }

    D.meta[col] = {
      ...(D.meta[col] || {}),
      type: targetType,
      isRatio: targetType === 'percent',
      dateOrder,
      numFmt,
      invalidCount: invalidNulled,
    };

    const note = invalidNulled ? ` (${invalidNulled} unparseable set to missing)` : '';
    pushVersion(
      D,
      `Converted "${col}" to ${targetType}${note}`,
      changedValues,
      changedValues,
      newRows
    );
    return { rowsAffected: changedValues, valuesAffected: changedValues, invalidNulled };
  }

  function handleMissingValues(D, col, strategy, customValue = '') {
    if (!D.keys.includes(col)) throw new Error('Column not found.');
    const isMissing = (v) => v === null || v === undefined || v === '';
    const missingCount = D.rows.filter((r) => isMissing(r[col])).length;
    if (!missingCount) throw new Error(`"${col}" has no missing values.`);
    if (strategy === 'keep') {
      D.rej.add('miss|' + col);
      return { rowsAffected: 0, valuesAffected: 0, label: `Kept missing values in "${col}"` };
    }

    if (strategy === 'remove') {
      const newRows = D.rows.filter((r) => !isMissing(r[col])).map((r) => ({ ...r }));
      if (newRows.length < 2) throw new Error('Cannot remove almost all rows.');
      pushVersion(D, `Removed ${missingCount} rows missing "${col}"`, missingCount, missingCount, newRows);
      return { rowsAffected: missingCount, valuesAffected: missingCount };
    }

    let fillVal = customValue;
    const isNum = D.cols.num.includes(col);
    if (strategy === 'zero') {
      fillVal = 0;
    } else if (strategy === 'mean' || strategy === 'median') {
      const stats = DA.prof.computeNumericStats(D.rows.map((r) => r[col]));
      if (!stats) throw new Error(`No numeric values available in "${col}".`);
      fillVal = strategy === 'mean' ? Number(stats.mean.toFixed(4)) : stats.median;
    } else if (strategy === 'value') {
      if (isNum) {
        const nr = DA.imp.parseNumber(customValue, 'auto');
        if (!nr.ok || nr.empty) throw new Error('Enter a valid number for replacement.');
        fillVal = nr.value;
      } else {
        fillVal = String(customValue).trim() || 'Unknown';
      }
    }

    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      if (isMissing(copy[col])) copy[col] = fillVal;
      return copy;
    });
    const desc =
      strategy === 'mean'
        ? `mean (${DA.prof.nf(fillVal, col, D)})`
        : strategy === 'median'
        ? `median (${DA.prof.nf(fillVal, col, D)})`
        : String(fillVal);
    pushVersion(
      D,
      `Replaced ${missingCount} missing values in "${col}" with ${desc}`,
      missingCount,
      missingCount,
      newRows
    );
    return { rowsAffected: missingCount, valuesAffected: missingCount };
  }

  function getOutlierRows(D, col) {
    const stats = DA.prof.computeNumericStats(D.rows.map((r) => r[col]));
    if (!stats || stats.iqr <= 0) return { stats, rows: [] };
    const matches = [];
    D.rows.forEach((r, idx) => {
      const v = r[col];
      if (typeof v === 'number' && (v < stats.loBound || v > stats.hiBound)) {
        matches.push({ rowIndex: idx, value: v, row: r });
      }
    });
    return { stats, rows: matches };
  }

  function handleOutliers(D, col, strategy) {
    const { stats, rows: outlierRows } = getOutlierRows(D, col);
    if (!outlierRows.length) throw new Error(`No IQR outliers detected in "${col}".`);

    if (strategy === 'remove') {
      const idxSet = new Set(outlierRows.map((o) => o.rowIndex));
      const newRows = D.rows.filter((_, idx) => !idxSet.has(idx)).map((r) => ({ ...r }));
      if (newRows.length < 2) throw new Error('Cannot remove almost all rows.');
      pushVersion(
        D,
        `Removed ${outlierRows.length} outlier rows in "${col}"`,
        outlierRows.length,
        outlierRows.length,
        newRows
      );
      return { rowsAffected: outlierRows.length, valuesAffected: outlierRows.length };
    }

    // Cap (winsorize) to [loBound, hiBound]
    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      const v = copy[col];
      if (typeof v === 'number') {
        if (v < stats.loBound) copy[col] = Number(stats.loBound.toFixed(4));
        else if (v > stats.hiBound) copy[col] = Number(stats.hiBound.toFixed(4));
      }
      return copy;
    });
    pushVersion(
      D,
      `Capped ${outlierRows.length} outliers in "${col}" to IQR bounds`,
      outlierRows.length,
      outlierRows.length,
      newRows
    );
    return { rowsAffected: outlierRows.length, valuesAffected: outlierRows.length };
  }

  function standardizeDates(D, col, dateOrder = 'MDY') {
    if (!D.keys.includes(col)) throw new Error('Column not found.');
    let valuesChanged = 0;
    let invalidCount = 0;
    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      const raw = copy[col];
      if (DA.imp.isEmptyCell(raw)) return copy;
      const dr = DA.imp.parseDate(raw, dateOrder);
      if (dr.ok && !dr.empty) {
        if (String(raw).trim() !== dr.iso) valuesChanged++;
        copy[col] = dr.iso;
      } else {
        copy[col] = null;
        invalidCount++;
        valuesChanged++;
      }
      return copy;
    });
    D.meta[col] = { ...(D.meta[col] || {}), type: 'date', dateOrder, invalidCount };
    pushVersion(
      D,
      `Standardized dates in "${col}" to YYYY-MM-DD`,
      valuesChanged,
      valuesChanged,
      newRows
    );
    return { rowsAffected: valuesChanged, valuesAffected: valuesChanged };
  }

  function standardizeCurrency(D, col, numFmt = 'auto', symbol = '$') {
    if (!D.keys.includes(col)) throw new Error('Column not found.');
    let valuesChanged = 0;
    let invalidCount = 0;
    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      const raw = copy[col];
      if (DA.imp.isEmptyCell(raw)) {
        copy[col] = null;
        return copy;
      }
      const nr = DA.imp.parseNumber(raw, numFmt);
      if (nr.ok && !nr.empty) {
        if (copy[col] !== nr.value) valuesChanged++;
        copy[col] = nr.value;
      } else {
        copy[col] = null;
        invalidCount++;
        valuesChanged++;
      }
      return copy;
    });
    D.meta[col] = {
      ...(D.meta[col] || {}),
      type: 'currency',
      currencySymbol: symbol || '$',
      numFmt,
      isRatio: false,
      invalidCount,
    };
    pushVersion(
      D,
      `Standardized currency values in "${col}" (${symbol})`,
      valuesChanged,
      valuesChanged,
      newRows
    );
    return { rowsAffected: valuesChanged, valuesAffected: valuesChanged };
  }

  function splitColumn(D, col, delimiter, nameA, nameB) {
    if (!D.keys.includes(col)) throw new Error('Column not found.');
    if (!delimiter) throw new Error('Provide a delimiter (for example "," or " ").');
    const cA = (nameA || `${col} 1`).trim();
    const cB = (nameB || `${col} 2`).trim();
    if (!cA || !cB || cA === cB) throw new Error('Provide two distinct new column names.');
    if (D.keys.includes(cA) || D.keys.includes(cB)) {
      throw new Error('New column names must not already exist.');
    }

    let valuesWritten = 0;
    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      const raw = copy[col];
      if (raw == null || raw === '') {
        copy[cA] = null;
        copy[cB] = null;
      } else {
        const s = String(raw);
        const idx = s.indexOf(delimiter);
        if (idx === -1) {
          copy[cA] = s.trim();
          copy[cB] = null;
        } else {
          copy[cA] = s.slice(0, idx).trim();
          copy[cB] = s.slice(idx + delimiter.length).trim();
        }
        valuesWritten++;
      }
      return copy;
    });

    D.keys.push(cA, cB);
    const detA = DA.imp.detectColumnType(cA, newRows.map((r) => r[cA]), { dateOrder: 'MDY', numFmt: 'auto' });
    const detB = DA.imp.detectColumnType(cB, newRows.map((r) => r[cB]), { dateOrder: 'MDY', numFmt: 'auto' });
    D.meta[cA] = { type: detA.type, numFmt: detA.colNumFmt };
    D.meta[cB] = { type: detB.type, numFmt: detB.colNumFmt };

    pushVersion(
      D,
      `Split "${col}" into "${cA}" and "${cB}"`,
      valuesWritten,
      valuesWritten * 2,
      newRows
    );
    return { rowsAffected: valuesWritten, valuesAffected: valuesWritten * 2 };
  }

  function combineColumns(D, colA, colB, separator, newName) {
    if (!D.keys.includes(colA) || !D.keys.includes(colB)) throw new Error('Select two valid columns.');
    const target = (newName || `${colA} + ${colB}`).trim();
    if (!target) throw new Error('Provide a name for the combined column.');
    if (D.keys.includes(target)) throw new Error(`Column "${target}" already exists.`);

    let valuesWritten = 0;
    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      const a = copy[colA] == null ? '' : String(copy[colA]).trim();
      const b = copy[colB] == null ? '' : String(copy[colB]).trim();
      if (!a && !b) copy[target] = null;
      else if (!a) copy[target] = b;
      else if (!b) copy[target] = a;
      else copy[target] = `${a}${separator}${b}`;
      if (copy[target] != null) valuesWritten++;
      return copy;
    });

    D.keys.push(target);
    const det = DA.imp.detectColumnType(target, newRows.map((r) => r[target]), { dateOrder: 'MDY', numFmt: 'auto' });
    D.meta[target] = { type: det.type, numFmt: det.colNumFmt };

    pushVersion(
      D,
      `Combined "${colA}" and "${colB}" into "${target}"`,
      valuesWritten,
      valuesWritten,
      newRows
    );
    return { rowsAffected: valuesWritten, valuesAffected: valuesWritten };
  }

  function renameColumn(D, oldName, newName, appState) {
    const clean = String(newName || '').trim();
    if (!clean) throw new Error('Column name cannot be empty.');
    if (clean === oldName) return { rowsAffected: 0, valuesAffected: 0 };
    if (D.keys.includes(clean)) throw new Error(`Column "${clean}" already exists.`);

    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      copy[clean] = copy[oldName];
      delete copy[oldName];
      return copy;
    });

    D.keys = D.keys.map((k) => (k === oldName ? clean : k));
    D.meta[clean] = D.meta[oldName] || { type: 'text' };
    delete D.meta[oldName];

    // Keep chart definitions and filters synced
    if (appState) {
      if (appState.P) {
        appState.P.forEach((p) => {
          if (p.x === oldName) p.x = clean;
          if (p.m === oldName) p.m = clean;
          if (p.m2 === oldName) p.m2 = clean;
          if (p.stackBy === oldName) p.stackBy = clean;
          if (p.filterCol === oldName) p.filterCol = clean;
        });
      }
      if (appState.F && appState.F.c && appState.F.c[oldName] !== undefined) {
        appState.F.c[clean] = appState.F.c[oldName];
        delete appState.F.c[oldName];
      }
    }

    pushVersion(D, `Renamed "${oldName}" to "${clean}"`, D.rows.length, D.rows.length, newRows);
    return { rowsAffected: D.rows.length, valuesAffected: D.rows.length };
  }

  function removeColumns(D, colsToRemove, appState) {
    const rmSet = new Set(colsToRemove);
    if (!rmSet.size) throw new Error('Select at least one column to remove.');
    const remaining = D.keys.filter((k) => !rmSet.has(k));
    if (!remaining.length) {
      throw new Error('Cannot remove every column. Keep at least one column.');
    }

    const newRows = D.rows.map((r) => {
      const copy = { ...r };
      for (const k of rmSet) delete copy[k];
      return copy;
    });

    D.keys = remaining;
    for (const k of rmSet) delete D.meta[k];

    if (appState && appState.F && appState.F.c) {
      for (const k of rmSet) delete appState.F.c[k];
    }
    if (appState && appState.P) {
      appState.P = appState.P.filter(
        (p) => !rmSet.has(p.x) && (p.fn === 'count' || !rmSet.has(p.m))
      );
    }

    const totalVals = D.rows.length * rmSet.size;
    pushVersion(
      D,
      `Removed ${rmSet.size} column(s): ${[...rmSet].join(', ')}`,
      D.rows.length,
      totalVals,
      newRows
    );
    return { rowsAffected: D.rows.length, valuesAffected: totalVals };
  }

  function parseValueForColumn(D, col, rawVal) {
    const m = (D.meta && D.meta[col]) || {};
    if (DA.imp.isEmptyCell(rawVal)) return null;
    if (m.type === 'number' || m.type === 'currency' || m.type === 'percent') {
      const nr = DA.imp.parseNumber(rawVal, m.numFmt || 'auto');
      if (!nr.ok) throw new Error(`Invalid number "${rawVal}" for column "${col}".`);
      return nr.value;
    }
    if (m.type === 'date') {
      const dr = DA.imp.parseDate(rawVal, m.dateOrder || 'MDY');
      if (!dr.ok) throw new Error(`Invalid date "${rawVal}" for column "${col}".`);
      return dr.iso;
    }
    return String(rawVal).trim();
  }

  function addRow(D, rawRowObj) {
    const row = {};
    for (const k of D.keys) {
      row[k] = parseValueForColumn(D, k, rawRowObj[k]);
    }
    const newRows = D.rows.map((r) => ({ ...r }));
    newRows.push(row);
    pushVersion(D, 'Added 1 row', 1, D.keys.length, newRows);
    return { rowsAffected: 1, valuesAffected: D.keys.length };
  }

  function updateCell(D, rowIndex, col, rawVal) {
    if (rowIndex < 0 || rowIndex >= D.rows.length) throw new Error('Row out of range.');
    if (!D.keys.includes(col)) throw new Error('Column not found.');
    const parsed = parseValueForColumn(D, col, rawVal);
    if (D.rows[rowIndex][col] === parsed) return { rowsAffected: 0, valuesAffected: 0 };
    const newRows = D.rows.map((r, i) => (i === rowIndex ? { ...r, [col]: parsed } : { ...r }));
    pushVersion(D, `Edited "${col}" on row ${rowIndex + 1}`, 1, 1, newRows);
    return { rowsAffected: 1, valuesAffected: 1 };
  }

  function deleteRowsByIndices(D, indices) {
    const idxSet = new Set(indices);
    if (!idxSet.size) throw new Error('Select at least one row to remove.');
    if (D.rows.length - idxSet.size < 1) {
      throw new Error('Cannot remove every row in the dataset.');
    }
    const newRows = D.rows.filter((_, i) => !idxSet.has(i)).map((r) => ({ ...r }));
    pushVersion(
      D,
      `Removed ${idxSet.size} selected row(s)`,
      idxSet.size,
      idxSet.size * D.keys.length,
      newRows
    );
    return { rowsAffected: idxSet.size, valuesAffected: idxSet.size * D.keys.length };
  }

  function removeRowsWhere(D, col, op, targetVal) {
    if (!D.keys.includes(col)) throw new Error(`Column "${col}" not found.`);
    const isNumCol = D.cols.num.includes(col);
    const numTarget = isNumCol ? Number(targetVal) : NaN;
    const strTarget = String(targetVal == null ? '' : targetVal).trim().toLowerCase();

    const matches = (r) => {
      const v = r[col];
      if (op === 'empty') return v === null || v === undefined || v === '';
      if (v === null || v === undefined || v === '') return false;
      if (isNumCol && Number.isFinite(numTarget) && typeof v === 'number') {
        if (op === '>') return v > numTarget;
        if (op === '<') return v < numTarget;
        if (op === '>=') return v >= numTarget;
        if (op === '<=') return v <= numTarget;
        if (op === '!=') return v !== numTarget;
        return v === numTarget;
      }
      const s = String(v).trim().toLowerCase();
      if (op === 'contains') return s.includes(strTarget);
      if (op === '!=') return s !== strTarget;
      return s === strTarget;
    };

    const newRows = D.rows.filter((r) => !matches(r)).map((r) => ({ ...r }));
    const removed = D.rows.length - newRows.length;
    if (!removed) throw new Error(`No rows matched ${col} ${op} ${targetVal}.`);
    if (!newRows.length) throw new Error('Cannot remove every row in the dataset.');
    pushVersion(
      D,
      `Removed ${removed} rows where ${col} ${op} ${targetVal}`,
      removed,
      removed * D.keys.length,
      newRows
    );
    return { rowsAffected: removed, valuesAffected: removed * D.keys.length };
  }

  function addBlankColumn(D, name, defaultVal = '', type = 'text') {
    const clean = String(name || '').trim();
    if (!clean) throw new Error('Enter a column name.');
    if (D.keys.includes(clean)) throw new Error(`Column "${clean}" already exists.`);
    D.meta[clean] = { type, numFmt: 'auto', isRatio: type === 'percent' };
    D.keys.push(clean);
    const parsedDefault = parseValueForColumn(D, clean, defaultVal);
    const newRows = D.rows.map((r) => ({ ...r, [clean]: parsedDefault }));
    pushVersion(D, `Added column "${clean}"`, newRows.length, newRows.length, newRows);
    return { rowsAffected: newRows.length, valuesAffected: newRows.length };
  }

  function undo(D) {
    if (D.vers.length <= 1) return false;
    D.vers.pop();
    const prev = D.vers[D.vers.length - 1];
    D.rows = prev.rows.map((r) => ({ ...r }));
    D.keys = prev.keys.slice();
    D.meta = JSON.parse(JSON.stringify(prev.meta));
    rebuildColumnIndex(D);
    return true;
  }

  function restoreOriginal(D) {
    if (D.vers.length <= 1) return false;
    D.vers.length = 1;
    const orig = D.vers[0];
    D.rows = orig.rows.map((r) => ({ ...r }));
    D.keys = orig.keys.slice();
    D.meta = JSON.parse(JSON.stringify(orig.meta));
    D.rej = new Set();
    rebuildColumnIndex(D);
    return true;
  }

  DA.clean = {
    rebuildColumnIndex,
    scanProposals,
    applyProposal,
    changeColumnType,
    handleMissingValues,
    getOutlierRows,
    handleOutliers,
    standardizeDates,
    standardizeCurrency,
    splitColumn,
    combineColumns,
    renameColumn,
    removeColumns,
    addRow,
    updateCell,
    deleteRowsByIndices,
    removeRowsWhere,
    addBlankColumn,
    undo,
    restoreOriginal,
  };
})(typeof window !== 'undefined' ? window : globalThis);

