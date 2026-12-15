(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});
  const { $, H, esc, IC, toast, showModal } = DA.ui;

  const NAV = [
    ['dash', 'Dashboard'],
    ['data', 'Data table'],
    ['dq', 'Data quality'],
    ['rec', 'Recommendations'],
    ['bld', 'Chart builder'],
    ['sav', 'Saved'],
  ];

  const state = {
    D: null,
    PV: null, // Active import preview state
    PV_OPTS: null, // Raw sheets & options for live preview re-evaluation
    F: { from: '', to: '', c: {}, q: '' },
    P: [],
    CH: [],
    DIS: new Set(),
    ED: null,
    B: null,
    DT: { page: 0, pageSize: 50, sortCol: '', sortDir: 'asc', sel: new Set() },
    CMD_TEXT: '',
    CMD_OUT: null,
    SAVES: [],
    ERR: '',
    BUSY: '',
    V: 'dash',
    pendingShare: null,
    render,
  };

  let filterCacheKey = '';
  let filterCacheRows = [];

  function filteredRows() {
    const { D, F } = state;
    if (!D) return [];
    const key = `${D.id}|${D.vers.length}|${D.rows.length}|${F.from}|${F.to}|${F.q || ''}|${JSON.stringify(F.c)}`;
    if (key === filterCacheKey) return filterCacheRows;

    const a = F.from ? Date.parse(F.from) : -Infinity;
    const b = F.to ? Date.parse(F.to) : Infinity;
    const dt = !!(D.cols.date && (F.from || F.to));
    const q = (F.q || '').trim().toLowerCase();

    const res = D.rows.filter((r) => {
      if (dt && !(r.__d >= a && r.__d <= b)) return false;
      for (const k in F.c) {
        if (r[k] != F.c[k]) return false;
      }
      if (q) {
        let hit = false;
        for (const k of D.keys) {
          const val = r[k];
          if (val != null && String(val).toLowerCase().includes(q)) {
            hit = true;
            break;
          }
        }
        if (!hit) return false;
      }
      return true;
    });
    filterCacheKey = key;
    filterCacheRows = res;
    return res;
  }

  function applyPendingShareIfAny() {
    const sh = state.pendingShare;
    if (!sh || !state.D) return;
    if (Array.isArray(sh.cc)) {
      sh.cc.forEach((c) => {
        try {
          if (!state.D.keys.includes(c.name)) {
            DA.prof.applyCalculatedColumn(state.D, c);
          }
        } catch (_) { }
      });
    }
    state.P = sh.p || [];
    state.F = { from: '', to: '', c: {}, q: '', ...(sh.f || {}) };
    state.pendingShare = null;
    toast('Loaded shared dashboard configuration');
  }

  function loadSampleDataset() {
    let s = 7;
    const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const reg = ['North', 'South', 'East', 'West'];
    const cat = {
      Furniture: ['Desk', 'Chair', 'Bookcase'],
      Technology: ['Laptop', 'Monitor', 'Headset', 'Phone'],
      Supplies: ['Paper', 'Binders', 'Labels'],
    };
    const base = { Furniture: 260, Technology: 540, Supplies: 40 };
    const mar = { Furniture: 0.12, Technology: 0.2, Supplies: 0.32 };
    const cs = Object.keys(cat);
    const out = [];
    for (let i = 0; i < 2400; i++) {
      const m = Math.floor(R() * 24);
      const day = 1 + Math.floor(R() * 28);
      const c = cs[Math.floor(R() * 3)];
      const q = 1 + Math.floor(R() * 5);
      const price = base[c] * (0.7 + R() * 0.6) * (1 + m * 0.025) * (1 + 0.15 * Math.sin((m / 12) * 6.28));
      const y = 2023 + Math.floor(m / 12);
      const mo = (m % 12) + 1;
      out.push({
        'Order ID': 'ORD-' + (10000 + i),
        'Order Date': `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        Region: reg[Math.floor(R() * 4)],
        Category: c,
        Product: cat[c][Math.floor(R() * cat[c].length)],
        'Customer ID': 'C' + (100 + Math.floor(R() * 220)),
        Quantity: q,
        Sales: +(price * q).toFixed(2),
        Profit: +(price * q * (mar[c] + (R() - 0.4) * 0.2)).toFixed(2),
      });
    }
    state.D = DA.imp.ingestSampleRows(out, 'Sample retail orders (generated)');
    state.PV = null;
    state.PV_OPTS = null;
    state.F = { from: '', to: '', c: {}, q: '' };
    state.DIS = new Set();
    state.ED = null;
    state.B = null;
    state.ERR = '';
    state.BUSY = '';
    state.P = DA.charts.generateRecommendations(state.D).slice(0, 6);
    applyPendingShareIfAny();
    state.V = 'dash';
    render();
  }

  function fail(msg) {
    state.ERR = msg;
    state.BUSY = '';
    toast(msg);
    render();
  }

  async function handleFileSelect(file) {
    state.ERR = '';
    state.BUSY = `Reading ${file.name}…`;
    render();
    try {
      const sheets = await DA.imp.readFileToSheets(file);
      state.PV_OPTS = {
        fileName: file.name,
        sheets,
        opts: { sheetIndex: 0, dateOrder: 'auto', numFmt: 'auto', typeOverrides: {}, headerOverrides: {} },
      };
      state.PV = DA.imp.buildImportPreview(sheets, file.name, state.PV_OPTS.opts);
      state.BUSY = '';
      render();
    } catch (err) {
      fail(err.message);
    }
  }

  function refreshPreview() {
    if (!state.PV_OPTS) return;
    state.PV = DA.imp.buildImportPreview(state.PV_OPTS.sheets, state.PV_OPTS.fileName, state.PV_OPTS.opts);
    render();
  }

  async function refreshSaves() {
    try {
      state.SAVES = await DA.store.listDashboards();
    } catch (err) {
      console.warn('IndexedDB unavailable:', err);
      state.SAVES = [];
    }
    if (state.V === 'sav') render();
  }

  function render() {
    state.CH.forEach((c) => c.destroy());
    state.CH = [];

    $('#nv').innerHTML = NAV.map(
      ([v, t]) =>
        `<button class="${v === state.V ? 'on' : ''}" data-a="nv" data-v="${v}"><svg viewBox="0 0 24 24"><path d="${IC[v]}"/></svg><span>${t}</span></button>`
    ).join('');

    $('#dsn').innerHTML = state.D
      ? `<b>${esc(state.D.name)}</b><br>${state.D.rows.length.toLocaleString()} rows • ${state.D.keys.length} cols`
      : 'No dataset loaded';

    const m = $('#main');
    m.innerHTML = '';

    if (state.PV) {
      DA.view.renderImportPreview(m, state);
      return;
    }
    if (state.V === 'sav') {
      DA.view.renderSaved(m, state);
      return;
    }
    if (!state.D) {
      DA.view.renderEmpty(m, state);
      return;
    }

    const rows = filteredRows();
    if (state.V === 'dash') DA.view.renderDashboard(m, state, rows);
    else if (state.V === 'data') DA.view.renderDataTable(m, state, rows);
    else if (state.V === 'rec') DA.view.renderRecommendations(m, state, rows);
    else if (state.V === 'bld') DA.view.renderChartBuilder(m, state, rows);
    else if (state.V === 'dq') DA.view.renderDataQuality(m, state);
  }

  function runCommandText(cmdText) {
    state.CMD_TEXT = cmdText;
    const res = DA.cmd.execute(cmdText, state);
    state.CMD_OUT = res;
    if (res.openAddRow) {
      DA.view.openAddRowModal(state.D, () => render());
      return;
    }
    if (res.ok) {
      toast(res.message);
      if (res.changed) state.DT.sel.clear();
    } else {
      toast(res.message);
    }
    render();
  }

  const actions = {
    theme: () => DA.ui.toggleTheme(),
    nv: (d) => {
      if (d.v === 'bld' && state.V !== 'bld') state.ED = null;
      state.PV = null;
      state.V = d.v;
      if (d.v === 'sav') refreshSaves();
      render();
    },
    up: () => $('#fi').click(),
    impdash: () => $('#fi-dash').click(),
    smp: () => loadSampleDataset(),
    runcmd: () => {
      const inp = $('#cmd-input');
      runCommandText(inp ? inp.value : state.CMD_TEXT);
    },
    trycmd: (d) => {
      runCommandText(d.cmd || '');
    },
    swsheet: (d) => {
      const D = state.D;
      if (!D || !D.rawSheets) return;
      const idx = +d.i;
      if (idx < 0 || idx >= D.rawSheets.length || idx === D.sheetIndex) return;
      const pv = DA.imp.buildImportPreview(D.rawSheets, D.fileName || D.name, { sheetIndex: idx });
      state.D = DA.imp.commitImport(pv);
      state.F = { from: '', to: '', c: {}, q: '' };
      state.DT = { page: 0, pageSize: 50, sortCol: '', sortDir: 'asc', sel: new Set() };
      state.DIS = new Set();
      state.ED = null;
      state.B = null;
      state.CMD_OUT = null;
      state.P = DA.charts.generateRecommendations(state.D).slice(0, 6);
      toast(`Switched to worksheet "${D.rawSheets[idx].name}"`);
      render();
    },
    dtaddrow: () => DA.view.openAddRowModal(state.D, () => render()),
    dtaddcol: () => DA.view.openAddColumnModal(state.D, () => render()),
    dtdelrows: () => {
      const indices = [...state.DT.sel];
      const res = DA.clean.deleteRowsByIndices(state.D, indices);
      state.DT.sel.clear();
      toast(`Removed ${res.rowsAffected.toLocaleString()} row(s)`);
      render();
    },
    dtdelone: (d) => {
      const idx = +d.idx;
      DA.clean.deleteRowsByIndices(state.D, [idx]);
      state.DT.sel.clear();
      toast('Removed 1 row');
      render();
    },
    dtrmcol: () => {
      const col = $('#dt-rmcol') && $('#dt-rmcol').value;
      if (!col) return;
      DA.clean.removeColumns(state.D, [col], state);
      toast(`Removed column "${col}"`);
      render();
    },
    dtpage: (d) => {
      state.DT.page = Math.max(0, (state.DT.page || 0) + +d.d);
      render();
    },
    pvcancel: () => {
      state.PV = null;
      state.PV_OPTS = null;
      render();
    },
    pvconfirm: () => {
      if (!state.PV) return;
      state.D = DA.imp.commitImport(state.PV);
      state.PV = null;
      state.PV_OPTS = null;
      state.F = { from: '', to: '', c: {}, q: '' };
      state.DT = { page: 0, pageSize: 50, sortCol: '', sortDir: 'asc', sel: new Set() };
      state.CMD_TEXT = '';
      state.CMD_OUT = null;
      state.DIS = new Set();
      state.ED = null;
      state.B = null;
      state.ERR = '';
      state.P = DA.charts.generateRecommendations(state.D).slice(0, 6);
      applyPendingShareIfAny();
      state.V = 'dash';
      toast('Dataset loaded and dashboard generated');
      render();
    },
    gen: () => {
      state.P = DA.charts.generateRecommendations(state.D).slice(0, 6);
      state.V = 'dash';
      toast('Dashboard generated from your data');
      render();
    },
    excsv: () => {
      const rows = filteredRows();
      const base = (state.D.name || 'data').replace(/\.\w+$/, '');
      DA.charts.exportRowsCSV(state.D, rows, `${base}-filtered.csv`);
    },
    expdf: () => {
      global.print();
    },
    share: () => {
      const url = DA.store.encodeShareLink(state.D, state.P, state.F);
      const body = H(`<div class="stack">
        <p class="mu">Copy this link to share your dashboard layout, filters, and calculated column formulas. Recipients can open it with the same spreadsheet or sample dataset.</p>
        <textarea id="share-url" rows="3" readonly>${esc(url)}</textarea>
      </div>`);
      const foot = H('<div class="act"><button class="btn pri" id="copy-share">Copy link</button></div>');
      foot.querySelector('#copy-share').addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(url);
          toast('Shareable link copied to clipboard');
        } catch (_) {
          $('#share-url').select();
          document.execCommand('copy');
          toast('Shareable link copied');
        }
      });
      showModal('Share dashboard link', body, foot);
    },
    rf: () => {
      state.F = { from: '', to: '', c: {}, q: '' };
      render();
    },
    rc: (d) => {
      delete state.F.c[d.k];
      render();
    },
    dd: (d) => {
      const p = state.P[+d.i];
      if (!p) return;
      const rows = filteredRows();
      const filtered = p.filterCol && p.filterVal !== '' ? DA.charts.aggregateChart(state.D, rows, p) : null;
      const col = p.filterCol;
      const op = p.filterOp || 'eq';
      const target = String(p.filterVal || '').toLowerCase();
      const matching = !col || p.filterVal === ''
        ? rows
        : rows.filter((r) => {
          const s = r[col] == null ? '' : String(r[col]).toLowerCase();
          if (op === 'neq') return s !== target;
          if (op === 'contains') return s.includes(target);
          return s === target;
        });
      void filtered;
      DA.view.openDrillDownModal(state.D, `${DA.charts.panelTitle(p)} — Underlying rows`, matching);
    },
    png: (d) => {
      const p = state.P[+d.i];
      const panelEl = document.querySelector(`[data-panel-idx="${d.i}"]`);
      DA.charts.exportChartPNG(panelEl, p ? DA.charts.panelTitle(p) : 'chart');
    },
    ccsv: (d) => {
      const p = state.P[+d.i];
      if (!p) return;
      DA.charts.exportChartCSV(state.D, p, filteredRows());
    },
    mv: (d) => {
      const i = +d.i;
      const j = i + +d.d;
      if (j < 0 || j >= state.P.length) return;
      [state.P[i], state.P[j]] = [state.P[j], state.P[i]];
      render();
    },
    sz: (d) => {
      const sizes = [4, 6, 8, 12];
      const p = state.P[+d.i];
      p.w = sizes[(sizes.indexOf(p.w) + 1) % 4];
      render();
    },
    rm: (d) => {
      state.P.splice(+d.i, 1);
      render();
    },
    ed: (d) => {
      state.ED = +d.i;
      state.B = { ...state.P[state.ED] };
      state.V = 'bld';
      render();
    },
    ar: (d) => {
      const recs = DA.charts.generateRecommendations(state.D).filter((r) => !state.DIS.has(r.id));
      state.P.push({ ...recs[+d.i] });
      toast('Added to dashboard');
      render();
    },
    cr: (d) => {
      const recs = DA.charts.generateRecommendations(state.D).filter((r) => !state.DIS.has(r.id));
      state.B = { ...recs[+d.i] };
      state.ED = null;
      state.V = 'bld';
      render();
    },
    dr: (d) => {
      const recs = DA.charts.generateRecommendations(state.D).filter((r) => !state.DIS.has(r.id));
      state.DIS.add(recs[+d.i].id);
      render();
    },
    badd: () => {
      if (state.ED != null) {
        state.P[state.ED] = { ...state.P[state.ED], ...state.B };
      } else {
        state.P.push({
          ...state.B,
          id: 'c' + Date.now(),
          w: 6,
          why: 'Custom chart from the chart builder.',
        });
      }
      state.ED = null;
      state.B = null;
      state.V = 'dash';
      toast('Dashboard updated');
      render();
    },
    ap: (d) => {
      const op = DA.clean.scanProposals(state.D).find((x) => x.id === d.id);
      if (!op) return;
      DA.clean.applyProposal(state.D, op);
      toast(`Applied: ${op.t}`);
      render();
    },
    rj: (d) => {
      state.D.rej.add(d.id);
      render();
    },
    undo: () => {
      if (DA.clean.undo(state.D)) {
        toast('Last change undone');
        render();
      }
    },
    orig: () => {
      if (DA.clean.restoreOriginal(state.D)) {
        toast('Original dataset restored');
        render();
      }
    },
    calcpreset: (d) => {
      const preset = DA.prof.getCalculatedPresets(state.D)[+d.i];
      if (!preset) return;
      const cnt = DA.prof.applyCalculatedColumn(state.D, preset);
      toast(`Added "${preset.name}" (${cnt.toLocaleString()} rows computed)`);
      render();
    },
    ccins: (d) => {
      const inp = $('#cc-expr');
      if (!inp) return;
      inp.value = (inp.value ? inp.value + ' ' : '') + `[${d.k}]`;
      inp.focus();
    },
    ccadd: () => {
      const name = $('#cc-name').value;
      const expr = $('#cc-expr').value;
      const format = $('#cc-fmt').value;
      const cnt = DA.prof.applyCalculatedColumn(state.D, { name, expr, format });
      toast(`Added calculated column "${name.trim()}" (${cnt.toLocaleString()} values)`);
      render();
    },
    cltype: () => {
      const col = $('#cl-col').value;
      const targetType = $('#cl-type').value;
      const m = (state.D.meta && state.D.meta[col]) || {};
      const res = DA.clean.changeColumnType(state.D, col, targetType, m.dateOrder || 'MDY', m.numFmt || 'auto');
      toast(`Converted "${col}" to ${targetType} (${res.valuesAffected.toLocaleString()} values affected)`);
      render();
    },
    clmiss: () => {
      const col = $('#cl-col').value;
      const strategy = $('#cl-miss').value;
      const customVal = $('#cl-mval').value;
      const res = DA.clean.handleMissingValues(state.D, col, strategy, customVal);
      toast(res.label || `Updated missing values in "${col}" (${res.valuesAffected.toLocaleString()} affected)`);
      render();
    },
    cldate: () => {
      const col = $('#cl-col').value;
      const m = (state.D.meta && state.D.meta[col]) || {};
      const res = DA.clean.standardizeDates(state.D, col, m.dateOrder || 'MDY');
      toast(`Standardized dates in "${col}" (${res.valuesAffected.toLocaleString()} values updated)`);
      render();
    },
    clcurr: () => {
      const col = $('#cl-col').value;
      const m = (state.D.meta && state.D.meta[col]) || {};
      const res = DA.clean.standardizeCurrency(state.D, col, m.numFmt || 'auto', m.currencySymbol || '$');
      toast(`Standardized currency in "${col}" (${res.valuesAffected.toLocaleString()} values updated)`);
      render();
    },
    cloinspect: () => {
      const col = $('#cl-ocol').value;
      const { stats, rows } = DA.clean.getOutlierRows(state.D, col);
      if (!rows.length) {
        toast(`No IQR outliers detected in "${col}"`);
        return;
      }
      const desc = `IQR bounds: ${DA.prof.nf(stats.loBound, col, state.D)} to ${DA.prof.nf(
        stats.hiBound,
        col,
        state.D
      )}. Found ${rows.length.toLocaleString()} outlier rows.`;
      toast(desc);
      DA.view.openDrillDownModal(
        state.D,
        `Outliers in ${col} (${rows.length} rows)`,
        rows.map((o) => o.row)
      );
    },
    clocap: () => {
      const col = $('#cl-ocol').value;
      const res = DA.clean.handleOutliers(state.D, col, 'cap');
      toast(`Capped ${res.valuesAffected.toLocaleString()} outliers in "${col}"`);
      render();
    },
    clorem: () => {
      const col = $('#cl-ocol').value;
      const res = DA.clean.handleOutliers(state.D, col, 'remove');
      toast(`Removed ${res.rowsAffected.toLocaleString()} outlier rows in "${col}"`);
      render();
    },
    clren: () => {
      const oldName = $('#cl-rcol').value;
      const newName = $('#cl-rname').value;
      DA.clean.renameColumn(state.D, oldName, newName, state);
      toast(`Renamed "${oldName}" to "${newName.trim()}"`);
      render();
    },
    cldel: () => {
      const col = $('#cl-rcol').value;
      DA.clean.removeColumns(state.D, [col], state);
      toast(`Removed column "${col}"`);
      render();
    },
    clsplit: () => {
      const col = $('#cl-scol').value;
      const delim = $('#cl-sdelim').value;
      const nameA = $('#cl-sa').value;
      const nameB = $('#cl-sb').value;
      const res = DA.clean.splitColumn(state.D, col, delim, nameA, nameB);
      toast(`Split "${col}" (${res.rowsAffected.toLocaleString()} rows updated)`);
      render();
    },
    clcomb: () => {
      const colA = $('#cl-ca').value;
      const colB = $('#cl-cb').value;
      const sep = $('#cl-csep').value;
      const newName = $('#cl-cname').value;
      const res = DA.clean.combineColumns(state.D, colA, colB, sep, newName);
      toast(`Combined "${colA}" + "${colB}" (${res.rowsAffected.toLocaleString()} rows)`);
      render();
    },
    sv: async () => {
      const name = $('#sn') ? $('#sn').value.trim() : 'Untitled';
      await DA.store.saveDashboard({ name, dataset: state.D, panels: state.P, filters: state.F });
      await refreshSaves();
      toast('Saved dataset to IndexedDB and dashboard definition separately');
      render();
    },
    op: async (d) => {
      const { dashboard, dataset } = await DA.store.openDashboard(d.id);
      if (dataset) {
        state.D = dataset;
      } else if (!state.D) {
        toast('This save has layout only. Load a spreadsheet first, then open it again.');
        return;
      }
      state.P = dashboard.panels || [];
      state.F = { from: '', to: '', c: {}, q: '', ...(dashboard.filters || {}) };
      state.ED = null;
      state.B = null;
      state.V = 'dash';
      toast(`Opened "${dashboard.name}"`);
      render();
    },
    exsaved: async (d) => {
      const item = state.SAVES.find((s) => s.id === d.id);
      if (!item) return;
      const payload = await DA.store.buildExportPayload(item, true);
      const safeName = (item.name || 'dashboard').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
      DA.ui.downloadText(JSON.stringify(payload, null, 2), `${safeName}.json`, 'application/json;charset=utf-8');
      toast('Exported dashboard JSON');
    },
    dsv: async (d) => {
      await DA.store.deleteDashboard(d.id);
      await refreshSaves();
      toast('Deleted saved dashboard');
      render();
    },
    exdashlayout: () => {
      const name = $('#sn') ? $('#sn').value.trim() : undefined;
      DA.store.exportActiveDashboardJSON(state.D, state.P, state.F, name, false);
      toast('Exported dashboard layout (.json)');
    },
    exdashfull: () => {
      const name = $('#sn') ? $('#sn').value.trim() : undefined;
      DA.store.exportActiveDashboardJSON(state.D, state.P, state.F, name, true);
      toast('Exported dashboard + dataset (.json)');
    },
  };

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || b.disabled) return;
    try {
      const fn = actions[b.dataset.a];
      if (fn) await fn(b.dataset);
    } catch (err) {
      console.error(err);
      toast(err.message || 'Something went wrong');
    }
  });

  document.addEventListener('change', async (e) => {
    const t = e.target;
    if (t.id === 'ff') {
      state.F.from = t.value;
      render();
    } else if (t.id === 'ft') {
      state.F.to = t.value;
      render();
    } else if (t.dataset.f) {
      if (t.value) state.F.c[t.dataset.f] = t.value;
      else delete state.F.c[t.dataset.f];
      render();
    } else if (t.id === 'fi' && t.files[0]) {
      const f = t.files[0];
      t.value = '';
      await handleFileSelect(f);
    } else if (t.id === 'fi-dash' && t.files[0]) {
      const f = t.files[0];
      t.value = '';
      try {
        const { dashboard, dataset } = await DA.store.readDashboardFile(f);
        if (dataset) state.D = dataset;
        state.pendingShare = { p: dashboard.panels, f: dashboard.filters, cc: dashboard.calcCols };
        if (!state.D) {
          toast('Imported layout only — upload your spreadsheet to populate charts.');
          return;
        }
        applyPendingShareIfAny();
        state.V = 'dash';
        toast(`Imported "${dashboard.name}"`);
        render();
      } catch (err) {
        toast(err.message);
      }
    } else if (t.id === 'pv-sheet' && state.PV_OPTS) {
      state.PV_OPTS.opts.sheetIndex = +t.value || 0;
      state.PV_OPTS.opts.typeOverrides = {};
      state.PV_OPTS.opts.headerOverrides = {};
      refreshPreview();
    } else if (t.id === 'pv-datefmt' && state.PV_OPTS) {
      state.PV_OPTS.opts.dateOrder = t.value;
      refreshPreview();
    } else if (t.id === 'pv-numfmt' && state.PV_OPTS) {
      state.PV_OPTS.opts.numFmt = t.value;
      refreshPreview();
    } else if (t.dataset.pvt !== undefined && state.PV_OPTS) {
      state.PV_OPTS.opts.typeOverrides[+t.dataset.pvt] = t.value;
      refreshPreview();
    } else if (t.id === 'dt-psize') {
      state.DT.pageSize = +t.value || 50;
      state.DT.page = 0;
      render();
    } else if (t.dataset.pvh !== undefined && state.PV_OPTS) {
      state.PV_OPTS.opts.headerOverrides[+t.dataset.pvh] = t.value;
      refreshPreview();
    }
  });

  let searchTimer = null;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'cmd-input') {
      state.CMD_TEXT = t.value;
      return;
    }
    if (t.id === 'fq') {
      state.F.q = t.value;
      state.DT.page = 0;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        render();
        const inp = $('#fq');
        if (inp) {
          inp.focus();
          inp.setSelectionRange(inp.value.length, inp.value.length);
        }
      }, 150);
      return;
    }
    if (t.closest('.form') && state.V === 'bld' && state.D) {
      DA.view.updateBuilderPreview(state, filteredRows());
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.id === 'cmd-input') {
      e.preventDefault();
      runCommandText(e.target.value);
    }
  });

  function init() {
    DA.ui.initTheme();
    DA.ui.bindModalEvents();
    refreshSaves();

    const shared = DA.store.decodeShareLink(global.location ? global.location.hash : '');
    if (shared) {
      state.pendingShare = shared;
      if (shared.isSample) {
        loadSampleDataset();
        return;
      }
      toast('Shared dashboard link detected — upload your spreadsheet or open sample data to view it.');
    }
    render();
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);
