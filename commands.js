(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  function findColumn(D, text) {
    if (!text || !D) return null;
    const clean = text.trim().replace(/^["'\[]|["'\]]$/g, '').toLowerCase();
    // Exact match first, then case-insensitive, then partial word match
    const exact = D.keys.find((k) => k.toLowerCase() === clean);
    if (exact) return exact;
    return D.keys.find((k) => k.toLowerCase().includes(clean)) || null;
  }

  function execute(rawText, state) {
    const D = state.D;
    if (!D) return { ok: false, message: 'Load a CSV or Excel file first.' };
    const text = String(rawText || '').trim();
    if (!text) return { ok: false, message: 'Type a command or question, for example: "remove column Region" or "add bar chart of Profit by Category".' };
    const lower = text.toLowerCase();

    // 1. Undo / Restore
    if (/^undo(\s+last)?$/.test(lower)) {
      if (!DA.clean.undo(D)) return { ok: false, message: 'Nothing to undo — already at the original file.' };
      return { ok: true, message: 'Undid the last change.', changed: true };
    }
    if (/^(restore|reset data|restore original)$/.test(lower)) {
      if (!DA.clean.restoreOriginal(D)) return { ok: false, message: 'Already at the original imported data.' };
      return { ok: true, message: 'Restored original imported dataset.', changed: true };
    }

    // 2. Reset filters
    if (/^(reset|clear)\s+filters?$/.test(lower)) {
      state.F = { from: '', to: '', c: {}, q: '' };
      return { ok: true, message: 'All filters cleared.', changed: true };
    }

    // 3. Explain dataset
    if (/^(explain|summarize|summary|what is this data)/.test(lower)) {
      const exp = DA.prof.explainDataset(D, D.rows);
      return { ok: true, message: exp.overview, detail: exp.bullets.join(' ') };
    }

    // 4. Remove duplicates / missing / outliers
    if (/(remove|delete)\s+duplicates?/.test(lower)) {
      const op = DA.clean.scanProposals(D).find((o) => o.id === 'dup');
      if (!op) return { ok: false, message: 'No exact duplicate rows found.' };
      DA.clean.applyProposal(D, op);
      return { ok: true, message: op.t, changed: true };
    }
    let m = lower.match(/^(?:remove|delete)\s+missing(?:\s+in)?\s+(.+)$/);
    if (m) {
      const col = findColumn(D, m[1]);
      if (!col) return { ok: false, message: `Column "${m[1]}" not found.` };
      const res = DA.clean.handleMissingValues(D, col, 'remove');
      return { ok: true, message: `Removed ${res.rowsAffected.toLocaleString()} rows missing "${col}".`, changed: true };
    }
    m = lower.match(/^(?:remove|delete)\s+outliers?(?:\s+in)?\s+(.+)$/);
    if (m) {
      const col = findColumn(D, m[1]);
      if (!col) return { ok: false, message: `Column "${m[1]}" not found.` };
      const res = DA.clean.handleOutliers(D, col, 'remove');
      return { ok: true, message: `Removed ${res.rowsAffected.toLocaleString()} outlier rows in "${col}".`, changed: true };
    }

    // 5. Remove charts
    if (/^(?:remove|delete|clear)\s+all\s+charts?$/.test(lower)) {
      const count = state.P.length;
      state.P = [];
      return { ok: true, message: `Removed all ${count} charts.`, changed: true };
    }
    m = text.match(/^(?:remove|delete)\s+chart\s+(.+)$/i);
    if (m) {
      const target = m[1].trim();
      const idxNum = Number(target);
      if (Number.isInteger(idxNum) && idxNum >= 1 && idxNum <= state.P.length) {
        const [removed] = state.P.splice(idxNum - 1, 1);
        return { ok: true, message: `Removed chart #${idxNum} (${DA.charts.panelTitle(removed)}).`, changed: true };
      }
      const idxTitle = state.P.findIndex((p) => DA.charts.panelTitle(p).toLowerCase().includes(target.toLowerCase()));
      if (idxTitle !== -1) {
        const [removed] = state.P.splice(idxTitle, 1);
        return { ok: true, message: `Removed chart "${DA.charts.panelTitle(removed)}".`, changed: true };
      }
      return { ok: false, message: `Could not find chart "${target}".` };
    }

    // 6. Remove rows where <col> <op> <val>
    m = text.match(/^(?:remove|delete)\s+rows?\s+(?:where|with)\s+(.+?)\s*(=|!=|>=|<=|>|<|\bis\s+not\b|\bis\b|\bequals\b|\bcontains\b)\s*(.+)$/i);
    if (m) {
      const col = findColumn(D, m[1]);
      if (!col) return { ok: false, message: `Column "${m[1]}" not found.` };
      const rawOp = m[2].toLowerCase().replace(/\s+/g, ' ');
      const op =
        rawOp === 'is not' || rawOp === '!='
          ? '!='
          : rawOp === 'contains'
          ? 'contains'
          : ['>', '<', '>=', '<='].includes(rawOp)
          ? rawOp
          : '=';
      const val = m[3].trim().replace(/^["']|["']$/g, '');
      const res = DA.clean.removeRowsWhere(D, col, op, val);
      return {
        ok: true,
        message: `Removed ${res.rowsAffected.toLocaleString()} rows where ${col} ${op} ${val}.`,
        changed: true,
      };
    }

    // 7. Remove / delete column
    m = text.match(/^(?:remove|delete|drop|hide)\s+(?:column|col\s+)?(.+)$/i);
    if (m) {
      const col = findColumn(D, m[1]);
      if (!col) return { ok: false, message: `Column "${m[1]}" not found. Available columns: ${D.keys.join(', ')}` };
      DA.clean.removeColumns(D, [col], state);
      return { ok: true, message: `Removed column "${col}" (${D.rows.length.toLocaleString()} rows updated).`, changed: true };
    }

    // 8. Rename column
    m = text.match(/^rename\s+(?:column\s+)?(.+?)\s+to\s+(.+)$/i);
    if (m) {
      const oldCol = findColumn(D, m[1]);
      if (!oldCol) return { ok: false, message: `Column "${m[1]}" not found.` };
      const newName = m[2].trim().replace(/^["']|["']$/g, '');
      DA.clean.renameColumn(D, oldCol, newName, state);
      return { ok: true, message: `Renamed "${oldCol}" to "${newName}".`, changed: true };
    }

    // 9. Add calculated column: add column Name = expr
    m = text.match(/^(?:add|create)\s+(?:calculated\s+)?column\s+([^=]+?)\s*=\s*(.+)$/i);
    if (m) {
      const name = m[1].trim().replace(/^["']|["']$/g, '');
      let expr = m[2].trim();
      // Allow plain column names without brackets if unambiguous
      D.keys.forEach((k) => {
        if (!expr.includes(`[${k}]`)) {
          const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          expr = expr.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), `[${k}]`);
        }
      });
      const isPct = /\/|margin|rate|pct|percent|ratio/i.test(name + ' ' + expr);
      const cnt = DA.prof.applyCalculatedColumn(D, { name, expr, format: isPct ? 'percent' : 'number' });
      return { ok: true, message: `Added calculated column "${name}" (${cnt.toLocaleString()} values computed).`, changed: true };
    }

    // 10. Add blank column
    m = text.match(/^(?:add|create)\s+column\s+(.+)$/i);
    if (m) {
      const name = m[1].trim().replace(/^["']|["']$/g, '');
      DA.clean.addBlankColumn(D, name, '', 'text');
      return { ok: true, message: `Added column "${name}". Edit cells directly in the Data table tab.`, changed: true };
    }

    // 11. Add row
    if (/^(?:add|insert|new)\s+row$/i.test(text)) {
      return { ok: true, message: 'Opening Add Row form…', openAddRow: true };
    }
    m = text.match(/^(?:add|insert)\s+row\s+(.+)$/i);
    if (m) {
      const obj = {};
      m[1].split(',').forEach((pair) => {
        const eq = pair.indexOf('=');
        if (eq !== -1) {
          const k = findColumn(D, pair.slice(0, eq));
          if (k) obj[k] = pair.slice(eq + 1).trim();
        }
      });
      if (!Object.keys(obj).length) return { ok: false, message: 'Use format: add row Region=North, Sales=250' };
      DA.clean.addRow(D, obj);
      return { ok: true, message: 'Added 1 new row.', changed: true };
    }

    // 12. Add / show chart: "add bar chart of Sales by Region" or "show Profit by Category"
    m = text.match(/^(?:add|create|show|plot|make)\s+(?:a\s+)?(?:(line|bar|stacked|hbar|doughnut|pie|table)\s+(?:chart\s+)?)?(?:of\s+)?(.+?)\s+by\s+(.+?)(?:\s+as\s+(line|bar|stacked|hbar|doughnut|pie|table))?$/i);
    if (m) {
      const rawType = (m[1] || m[4] || '').toLowerCase();
      let type = rawType === 'pie' ? 'doughnut' : rawType || 'bar';
      const metricPart = m[2].trim();
      const dimPart = m[3].trim();
      const granMatch = dimPart.match(/^(day|week|month|quarter|year)$/i);
      let xCol = granMatch ? D.cols.date : findColumn(D, dimPart);
      if (!xCol) return { ok: false, message: `Grouping column "${dimPart}" not found.` };
      const gran = granMatch ? granMatch[1].toLowerCase() : 'month';
      if (xCol === D.cols.date && !rawType) type = 'line';

      let fn = 'sum';
      let mCol = '';
      if (/^(count|rows|records)$/i.test(metricPart)) {
        fn = 'count';
        mCol = D.cols.num[0] || '';
      } else {
        const avgMatch = metricPart.match(/^(?:avg|average|mean)\s+(?:of\s+)?(.+)$/i);
        if (avgMatch) {
          fn = 'avg';
          mCol = findColumn(D, avgMatch[1]);
        } else {
          mCol = findColumn(D, metricPart);
        }
        if (!mCol || !D.cols.num.includes(mCol)) {
          return { ok: false, message: `Numeric metric "${metricPart}" not found.` };
        }
      }

      const panel = {
        id: 'c' + Date.now(),
        type,
        x: xCol,
        gran,
        m: mCol,
        fn,
        sort: 'desc',
        top: type === 'hbar' || type === 'table' ? 10 : 0,
        w: type === 'line' ? 8 : 6,
        title: '',
        why: `Created from your request: "${text}".`,
      };
      state.P.push(panel);
      state.V = 'dash';
      return { ok: true, message: `Added ${DA.charts.TN[type]}: ${DA.charts.panelTitle(panel)}.`, changed: true };
    }

    // 13. Filter: "filter Region = West" or "only Region West"
    m = text.match(/^(?:filter|only)\s+(?:by\s+)?(.+?)\s*(?:=|is|:|\s+)\s*([^\s=]+.*)$/i);
    if (m) {
      const col = findColumn(D, m[1]);
      if (col) {
        const target = m[2].trim().replace(/^["']|["']$/g, '');
        const matchVal = D.rows.map((r) => r[col]).find((v) => v != null && String(v).toLowerCase() === target.toLowerCase());
        if (matchVal === undefined) return { ok: false, message: `No value "${target}" found in "${col}".` };
        state.F.c[col] = matchVal;
        return { ok: true, message: `Filtered ${col} = ${matchVal}.`, changed: true };
      }
    }

    // 14. Quick numeric Q&A
    if (/how many rows|row count|count rows/.test(lower)) {
      return { ok: true, message: `There are ${D.rows.length.toLocaleString()} rows and ${D.keys.length} columns.` };
    }
    m = text.match(/^(?:what is\s+)?(total|sum|average|avg|min|max|highest|lowest)\s+(?:of\s+)?(.+)$/i);
    if (m) {
      const opWord = m[1].toLowerCase();
      const col = findColumn(D, m[2]);
      if (col && D.cols.num.includes(col)) {
        const vals = D.rows.map((r) => r[col]).filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (!vals.length) return { ok: false, message: `No numeric values in "${col}".` };
        let ans;
        let label;
        if (opWord === 'average' || opWord === 'avg') {
          ans = vals.reduce((a, b) => a + b, 0) / vals.length;
          label = `Average ${col}`;
        } else if (opWord === 'min' || opWord === 'lowest') {
          ans = Math.min(...vals);
          label = `Minimum ${col}`;
        } else if (opWord === 'max' || opWord === 'highest') {
          ans = Math.max(...vals);
          label = `Maximum ${col}`;
        } else {
          ans = vals.reduce((a, b) => a + b, 0);
          label = `Total ${col}`;
        }
        return { ok: true, message: `${label}: ${DA.prof.nf(ans, col, D)}` };
      }
    }

    return {
      ok: false,
      message:
        'Could not understand that command. Try: "remove column Region", "remove rows where Category is Supplies", "add column Margin = Profit / Sales", "add bar chart of Profit by Category", "add row", or "explain".',
    };
  }

  DA.cmd = { execute, findColumn };
})(typeof window !== 'undefined' ? window : globalThis);
