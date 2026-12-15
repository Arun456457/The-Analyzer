(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  function effectiveWidths(panels) {
    const e = panels.map((p) => p.w || 6);
    const rows = [];
    let cur = [];
    let sum = 0;
    panels.forEach((_, i) => {
      if (sum + e[i] > 12) {
        rows.push(cur);
        cur = [];
        sum = 0;
      }
      cur.push(i);
      sum += e[i];
    });
    if (cur.length) rows.push(cur);
    rows.forEach((r) => {
      const rem = 12 - r.reduce((a, i) => a + e[i], 0);
      e[r[r.length - 1]] += rem;
    });
    return e;
  }

  function renderEmpty(m, state) {
    const { H, esc } = DA.ui;
    m.append(
      H(`<div class="card hero">
        <h1>Turn a spreadsheet into a shareable dashboard in 5 minutes</h1>
        <p class="promise">Built for small teams and students who want clear answers from CSV or Excel data without learning a complex BI tool.</p>
        <div class="hero-steps">
          <div><b>1. Preview & verify</b><span>Check numbers, dates, and missing values before analysis.</span></div>
          <div><b>2. Clean & calculate</b><span>Fix labels, add profit margins, and track every change with undo.</span></div>
          <div><b>3. Explore & share</b><span>Click charts to filter, drill into rows, or export PDF, PNG & CSV.</span></div>
        </div>
        <div class="act">
          <button class="btn pri" data-a="up">Upload CSV or Excel</button>
          <button class="btn" data-a="smp">Use generated sample data</button>
          <button class="btn" data-a="impdash">Import dashboard (.json)</button>
        </div>
        <p class="mu" style="margin-top:12px">Supports .csv, .tsv, .xlsx, and .xls up to 25 MB. Your data stays in this browser.</p>
        ${state.ERR ? `<p class="err">${esc(state.ERR)}</p>` : ''}
        ${state.BUSY ? `<p class="mu">${esc(state.BUSY)}</p>` : ''}
      </div>`)
    );
  }

  function renderImportPreview(m, state) {
    const { H, esc } = DA.ui;
    const pv = state.PV;
    if (!pv) return;

    const totalInvalid = pv.columns.reduce((a, c) => a + c.invalidCount, 0);
    const totalMissing = pv.columns.reduce((a, c) => a + c.missingCount, 0);
    const typeOpts = [
      ['number', 'Number'],
      ['currency', 'Currency ($)'],
      ['percent', 'Percent (%)'],
      ['date', 'Date'],
      ['category', 'Category'],
      ['text', 'Text'],
      ['id', 'ID'],
    ];

    m.append(
      H(`<header class="top">
        <div>
          <h1>Import preview</h1>
          <p class="mu">${esc(pv.fileName)} • <b>${pv.confirmedRowCount.toLocaleString()}</b> confirmed data rows${
        pv.emptyRowsSkipped ? ` (${pv.emptyRowsSkipped} blank rows skipped)` : ''
      } • ${pv.columns.length} columns</p>
        </div>
        <div class="act">
          <button class="btn" data-a="pvcancel">Cancel</button>
          <button class="btn pri" data-a="pvconfirm">Confirm & Analyze</button>
        </div>
      </header>`)
    );

    // Format & sheet controls
    m.append(
      H(`<div class="card flt">
        ${
          pv.sheets.length > 1
            ? `<label>Worksheet
                <select id="pv-sheet">
                  ${pv.sheets
                    .map(
                      (s, i) =>
                        `<option value="${i}" ${i === pv.sheetIndex ? 'selected' : ''}>${esc(
                          s.name
                        )} (${s.rawRows.length.toLocaleString()} rows)</option>`
                    )
                    .join('')}
                </select>
              </label>`
            : ''
        }
        <label>Date format
          <select id="pv-datefmt">
            <option value="auto" ${pv.dateOrder === 'auto' ? 'selected' : ''}>Auto-detect (${pv.effectiveDateOrder})</option>
            <option value="DMY" ${pv.dateOrder === 'DMY' ? 'selected' : ''}>Day / Month / Year (DD/MM/YYYY)</option>
            <option value="MDY" ${pv.dateOrder === 'MDY' ? 'selected' : ''}>Month / Day / Year (MM/DD/YYYY)</option>
          </select>
        </label>
        <label>Number format
          <select id="pv-numfmt">
            <option value="auto" ${pv.numFmt === 'auto' ? 'selected' : ''}>Auto-detect</option>
            <option value="us" ${pv.numFmt === 'us' ? 'selected' : ''}>US / UK (1,234.50)</option>
            <option value="eu" ${pv.numFmt === 'eu' ? 'selected' : ''}>European (1.234,50)</option>
          </select>
        </label>
        <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
          <span class="tag">${pv.confirmedRowCount.toLocaleString()} rows</span>
          <span class="tag ${totalMissing ? 'warn' : ''}">${totalMissing.toLocaleString()} missing cells</span>
          <span class="tag ${totalInvalid ? 'bad' : ''}">${totalInvalid.toLocaleString()} invalid values</span>
        </div>
      </div>`)
    );

    if (pv.headerIssues.length || pv.anyAmbiguousDates) {
      const notes = [];
      if (pv.headerIssues.length) {
        notes.push(
          `<b>Column header issues fixed:</b> ${pv.headerIssues
            .map((h) =>
              h.kind === 'empty'
                ? `empty column #${h.index + 1} named “${esc(h.resolved)}”`
                : `duplicate “${esc(h.original)}” renamed to “${esc(h.resolved)}”`
            )
            .join('; ')}. You can rename any column below.`
        );
      }
      if (pv.anyAmbiguousDates && pv.dateOrder === 'auto') {
        notes.push(
          `<b>Check date order:</b> Dates like 01/02/2024 can mean Jan 2 (MM/DD/YYYY) or 1 Feb (DD/MM/YYYY). Currently using <b>${pv.effectiveDateOrder}</b> — change Date format above if needed.`
        );
      }
      m.append(H(`<div class="banner-warn">${notes.join('<br>')}</div>`));
    }

    // Column summary
    m.append(
      H(`<div class="card" style="margin-bottom:14px">
        <div class="ph"><h3>Detected columns & data quality</h3><span class="mu">Review types, missing cells, and invalid values</span></div>
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>Column name</th>
                <th>Detected type</th>
                <th class="r">Missing</th>
                <th class="r">Invalid</th>
                <th class="r">Distinct</th>
              </tr>
            </thead>
            <tbody>
              ${pv.columns
                .map(
                  (c) => `<tr>
                    <td><input type="text" data-pvh="${c.index}" value="${esc(c.name)}" style="width:100%;max-width:220px;padding:4px 7px"></td>
                    <td>
                      <select data-pvt="${c.index}" style="padding:4px 7px">
                        ${typeOpts
                          .map(
                            ([val, lbl]) =>
                              `<option value="${val}" ${c.effectiveType === val ? 'selected' : ''}>${lbl}${
                                val === c.detectedType ? ' (auto)' : ''
                              }</option>`
                          )
                          .join('')}
                      </select>
                    </td>
                    <td class="r">${c.missingCount.toLocaleString()}</td>
                    <td class="r">${
                      c.invalidCount
                        ? `<span class="tag bad" title="Examples: ${esc(
                            c.invalidExamples.join(', ')
                          )}">${c.invalidCount.toLocaleString()}</span>`
                        : '0'
                    }</td>
                    <td class="r">${c.distinctCount.toLocaleString()}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`)
    );

    // First 20 rows preview
    m.append(
      H(`<div class="card">
        <div class="ph"><h3>First ${Math.min(20, pv.confirmedRowCount)} rows</h3><span class="mu">Invalid values are highlighted in red</span></div>
        <div class="tw" style="max-height:380px">
          <table>
            <thead>
              <tr><th>#</th>${pv.columns.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${pv.previewRows
                .map(
                  (row, rIdx) => `<tr>
                    <td class="mu">${rIdx + 1}</td>
                    ${row
                      .map((cell) => {
                        if (cell.status === 'missing') return '<td class="cell-miss">empty</td>';
                        if (cell.status === 'invalid') {
                          return `<td class="cell-bad" title="Invalid value for selected column type">${esc(
                            cell.raw
                          )}</td>`;
                        }
                        return `<td>${esc(cell.raw)}</td>`;
                      })
                      .join('')}
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`)
    );
  }

  function getCatValues(D, col) {
    if (!D._catCache || D._catCacheVer !== D.vers.length) {
      D._catCache = {};
      D._catCacheVer = D.vers.length;
    }
    if (!D._catCache[col]) {
      D._catCache[col] = [...new Set(D.rows.map((r) => r[col]))]
        .filter((v) => v != null && v !== '')
        .sort();
    }
    return D._catCache[col];
  }

  function renderFiltersBar(D, F) {
    const { H, esc } = DA.ui;
    const c = D.cols;
    const catDropdowns = c.cat.filter((k) => (D.u[k] || 0) <= 40).slice(0, 3);
    let h = '<div class="card flt">';
    if (c.date) {
      h += `<label>From<input type="date" id="ff" value="${esc(F.from)}" min="${esc(D.min)}" max="${esc(D.max)}"></label>
            <label>To<input type="date" id="ft" value="${esc(F.to)}" min="${esc(D.min)}" max="${esc(D.max)}"></label>`;
    }
    catDropdowns.forEach((k) => {
      const vals = getCatValues(D, k);
      h += `<label>${esc(k)}<select data-f="${esc(k)}"><option value="">All</option>${vals
        .map((v) => `<option value="${esc(v)}" ${F.c[k] == v ? 'selected' : ''}>${esc(v)}</option>`)
        .join('')}</select></label>`;
    });
    h += `<label>Search<input type="search" id="fq" placeholder="Filter rows..." value="${esc(F.q || '')}"></label>`;
    Object.keys(F.c).forEach((k) => {
      if (!catDropdowns.includes(k)) {
        h += `<span class="chip">${esc(k)}: ${esc(F.c[k])} <button data-a="rc" data-k="${esc(
          k
        )}" aria-label="Remove filter">×</button></span>`;
      }
    });
    h += `<button class="btn" data-a="rf">Reset filters</button></div>`;
    return H(h);
  }

  function renderSheetTabs(D) {
    const { H, esc } = DA.ui;
    if (!D.rawSheets || D.rawSheets.length <= 1) return null;
    return H(`<div class="sheet-tabs">
      <span class="mu" style="margin-right:4px">Excel sheets:</span>
      ${D.rawSheets
        .map(
          (s, i) =>
            `<button class="sheet-tab ${i === D.sheetIndex ? 'on' : ''}" data-a="swsheet" data-i="${i}">${esc(
              s.name
            )} (${s.rawRows.length.toLocaleString()})</button>`
        )
        .join('')}
    </div>`);
  }

  function renderCommandBar(state) {
    const { H, esc } = DA.ui;
    const D = state.D;
    const firstCol = D.cols.cat[0] || D.keys[0] || 'Column';
    const firstNum = D.cols.num[0] || '';
    const examples = [
      'explain',
      'add row',
      `remove column ${firstCol}`,
      firstNum && D.cols.cat[0] ? `add bar chart of ${firstNum} by ${D.cols.cat[0]}` : 'remove duplicates',
      'undo',
    ];
    return H(`<div class="card cmd-card">
      <div class="cmd-row">
        <input id="cmd-input" type="text" value="${esc(state.CMD_TEXT || '')}" placeholder="Ask or edit anything (e.g. &quot;remove column ${esc(
      firstCol
    )}&quot;, &quot;remove rows where ${esc(firstCol)} is ...&quot;, &quot;add row&quot;, &quot;add column Total = ...&quot;)">
        <button class="btn pri" data-a="runcmd">Run</button>
      </div>
      <div class="cmd-chips">
        <span class="mu">Try:</span>
        ${examples
          .map((ex) => `<button class="btn sm" data-a="trycmd" data-cmd="${esc(ex)}">${esc(ex)}</button>`)
          .join('')}
      </div>
      ${
        state.CMD_OUT
          ? `<div class="cmd-out ${state.CMD_OUT.ok ? '' : 'err'}">
              <b>${esc(state.CMD_OUT.message)}</b>${
              state.CMD_OUT.detail ? `<div style="margin-top:4px">${esc(state.CMD_OUT.detail)}</div>` : ''
            }
            </div>`
          : ''
      }
    </div>`);
  }

  function renderExplainCard(D, rows) {
    const { H, esc } = DA.ui;
    const exp = DA.prof.explainDataset(D, rows);
    return H(`<div class="card explain-card">
      <div class="ph" style="margin-bottom:4px">
        <h3>What this file is & key insights</h3>
        <span class="tag">${D.rows.length.toLocaleString()} rows × ${D.keys.length} cols</span>
      </div>
      <p style="margin:4px 0 0">${esc(exp.overview)}</p>
      <ul>${exp.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
    </div>`);
  }

  function sparklineSVG(series) {
    const s = series.filter((x) => x != null && Number.isFinite(x));
    if (s.length < 3) return '';
    const mn = Math.min(...s);
    const r = Math.max(...s) - mn || 1;
    const pts = s
      .map((v, i) => `${((i / (s.length - 1)) * 100).toFixed(1)},${(26 - ((v - mn) / r) * 24).toFixed(1)}`)
      .join(' ');
    return `<svg class="sp" viewBox="0 0 100 28" preserveAspectRatio="none"><polyline points="${pts}"/></svg>`;
  }

  function renderKPIRow(D, rows) {
    const { H, esc } = DA.ui;
    const kpis = DA.prof.computeKPIs(D, rows);
    return H(
      `<section class="kpis">${kpis
        .map((k) => {
          const deltas = [];
          if (k.momDelta != null) {
            const up = k.momDelta >= 0;
            deltas.push(
              `<small class="${up ? 'up' : 'dn'}">${up ? '▲' : '▼'} ${Math.abs(k.momDelta).toFixed(
                1
              )}% vs prior month</small>`
            );
          }
          if (k.yoyDelta != null) {
            const up = k.yoyDelta >= 0;
            deltas.push(
              `<small class="${up ? 'up' : 'dn'}">${up ? '▲' : '▼'} ${Math.abs(k.yoyDelta).toFixed(
                1
              )}% YoY</small>`
            );
          }
          return `<div class="card kpi">
            <span class="mu">${esc(k.title)}</span>
            <b>${esc(k.formatted)}</b>
            ${deltas.join('')}
            ${sparklineSVG(k.series)}
          </div>`;
        })
        .join('')}</section>`
    );
  }

  function renderDashboard(m, state, filteredRows) {
    const { H, esc } = DA.ui;
    const { D, F, P, CH } = state;

    m.append(
      H(`<header class="top">
        <div>
          <h1>Executive overview</h1>
          <p class="mu">${esc(D.name)} • Showing ${filteredRows.length.toLocaleString()} of ${D.rows.length.toLocaleString()} rows</p>
        </div>
        <div class="act">
          <button class="btn" data-a="nv" data-v="data">View rows & columns</button>
          <button class="btn" data-a="up">Upload file</button>
          <button class="btn pri" data-a="gen">Auto-generate</button>
          <button class="btn" data-a="excsv">Export CSV</button>
          <button class="btn" data-a="expdf">Export PDF</button>
          <button class="btn" data-a="share">Share link</button>
          <button class="btn" data-a="nv" data-v="sav">Save</button>
        </div>
      </header>`)
    );

    const sheetTabs = renderSheetTabs(D);
    if (sheetTabs) m.append(sheetTabs);

    m.append(renderCommandBar(state));
    m.append(renderExplainCard(D, filteredRows));
    m.append(renderFiltersBar(D, F));

    if (!filteredRows.length) {
      m.append(
        H(
          '<div class="card empty"><h3>No rows match these filters</h3><p>Widen the date range, clear search text, or reset filters.</p></div>'
        )
      );
      return;
    }

    m.append(renderKPIRow(D, filteredRows));

    if (!P.length) {
      m.append(
        H(`<div class="card empty">
          <h3>No charts yet</h3>
          <p>Generate a dashboard automatically from your columns, or pick charts one at a time.</p>
          <div class="act" style="justify-content:center;margin-top:10px">
            <button class="btn pri" data-a="gen">Generate dashboard automatically</button>
            <button class="btn" data-a="nv" data-v="rec">Browse recommendations</button>
          </div>
        </div>`)
      );
      return;
    }

    m.append(
      H(
        '<div class="hint-bar"><span>💡 Tip: Click a bar or slice to filter the dashboard. Double-click a bar or click 🔍 to inspect underlying rows.</span><span>Drag ⋮⋮ to reorder panels</span></div>'
      )
    );

    const e = effectiveWidths(P);
    const grid = H('<section class="grid" id="dash-grid"></section>');

    P.forEach((p, i) => {
      const el = H(`<article class="card panel ${e[i] >= 8 ? 'big' : ''}" style="grid-column:span ${
        e[i]
      }" draggable="true" data-panel-idx="${i}">
        <div class="ph">
          <div class="ph-title">
            <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
            <div>
              <h3>${esc(DA.charts.panelTitle(p))}</h3>
              <p class="mu">${esc(p.why || '')}</p>
            </div>
          </div>
          <div class="pc">
            <button title="Inspect underlying rows" aria-label="Inspect rows" data-a="dd" data-i="${i}">🔍</button>
            <button title="Export chart PNG" aria-label="Export PNG" data-a="png" data-i="${i}">PNG</button>
            <button title="Export chart CSV" aria-label="Export CSV" data-a="ccsv" data-i="${i}">CSV</button>
            <button title="Move earlier" aria-label="Move earlier" data-a="mv" data-i="${i}" data-d="-1">‹</button>
            <button title="Move later" aria-label="Move later" data-a="mv" data-i="${i}" data-d="1">›</button>
            <button title="Resize" aria-label="Resize" data-a="sz" data-i="${i}">⤢</button>
            <button title="Customize" aria-label="Customize" data-a="ed" data-i="${i}">✎</button>
            <button title="Remove" aria-label="Remove" data-a="rm" data-i="${i}">×</button>
          </div>
        </div>
        <div class="pb"></div>
        <div class="chart-explain"></div>
      </article>`);

      grid.append(el);
      const aggData = DA.charts.renderChartBody(el.querySelector('.pb'), D, p, filteredRows, CH, {
        onFilter: (col, val) => {
          if (F.c[col] === val) delete F.c[col];
          else F.c[col] = val;
          state.render();
        },
        onDrillDown: (panel, bucketKey, label) => {
          const matching = DA.charts.getMatchingRowsForBucket(D, filteredRows, panel, bucketKey);
          openDrillDownModal(D, `${DA.charts.panelTitle(panel)} — ${label}`, matching);
        },
      });
      const exp = DA.charts.explainChart(D, p, aggData || []);
      el.querySelector('.chart-explain').innerHTML = `<div><b>Why this chart:</b> ${esc(exp.whyChosen)}</div><div class="insight"><b>What it shows:</b> ${esc(exp.insight)}</div>`;
    });

    bindDragAndDrop(grid, state);
    m.append(grid);
  }

  function bindDragAndDrop(grid, state) {
    let dragIdx = null;
    grid.addEventListener('dragstart', (e) => {
      const panel = e.target.closest('.panel');
      if (!panel) return;
      dragIdx = Number(panel.dataset.panelIdx);
      panel.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(dragIdx));
    });
    grid.addEventListener('dragend', () => {
      dragIdx = null;
      grid.querySelectorAll('.panel').forEach((el) => el.classList.remove('dragging', 'drag-over'));
    });
    grid.addEventListener('dragover', (e) => {
      const panel = e.target.closest('.panel');
      if (!panel || dragIdx == null) return;
      e.preventDefault();
      grid.querySelectorAll('.panel.drag-over').forEach((el) => el.classList.remove('drag-over'));
      if (Number(panel.dataset.panelIdx) !== dragIdx) panel.classList.add('drag-over');
    });
    grid.addEventListener('drop', (e) => {
      const panel = e.target.closest('.panel');
      if (!panel || dragIdx == null) return;
      e.preventDefault();
      const targetIdx = Number(panel.dataset.panelIdx);
      if (Number.isFinite(targetIdx) && targetIdx !== dragIdx) {
        const [moved] = state.P.splice(dragIdx, 1);
        state.P.splice(targetIdx, 0, moved);
        state.render();
      }
    });
  }

  function openDrillDownModal(D, title, rows) {
    const { H, esc, showModal } = DA.ui;
    const shown = rows.slice(0, 250);
    const body = H(`<div>
      <p class="mu" style="margin-bottom:10px">Showing ${shown.length.toLocaleString()} of ${rows.length.toLocaleString()} matching rows.</p>
      <div class="tw" style="max-height:55vh">
        <table>
          <thead><tr>${D.keys.map((k) => `<th>${esc(k)}</th>`).join('')}</tr></thead>
          <tbody>
            ${shown
              .map(
                (r) =>
                  `<tr>${D.keys
                    .map((k) => {
                      const v = r[k];
                      if (v == null || v === '') return '<td class="cell-miss">–</td>';
                      if (D.cols.num.includes(k)) return `<td class="r">${esc(DA.prof.nf(v, k, D))}</td>`;
                      return `<td>${esc(v)}</td>`;
                    })
                    .join('')}</tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>`);

    const foot = H('<div class="act"><button class="btn pri" id="dd-export">Export rows to CSV</button></div>');
    foot.querySelector('#dd-export').addEventListener('click', () => {
      DA.charts.exportRowsCSV(D, rows, 'drilldown-rows.csv');
    });
    showModal(title, body, foot);
  }

  function renderRecommendations(m, state, filteredRows) {
    const { H, esc } = DA.ui;
    const { D, P, DIS, CH } = state;
    const recs = DA.charts.generateRecommendations(D).filter((r) => !DIS.has(r.id));

    m.append(
      H(
        '<header class="top"><div><h1>Recommended charts</h1><p class="mu">Ranked by usefulness for this dataset. Every preview uses your actual data.</p></div></header>'
      )
    );

    if (!recs.length) {
      m.append(
        H(
          '<div class="card empty"><h3>No recommendations left</h3><p>Dismissed charts return when you load a new dataset.</p></div>'
        )
      );
      return;
    }

    const gal = H('<section class="gal"></section>');
    recs.forEach((r, i) => {
      const on = P.some((p) => p.id === r.id);
      const el = H(`<article class="card rc">
        <div><h3>${esc(r.title)}</h3><span class="tag">${esc(DA.charts.TN[r.type])}</span></div>
        <div class="pb"></div>
        <p class="mu">${esc(r.why)}</p>
        <p class="fl">Fields: ${esc(r.x)}, ${esc(r.m)} (${esc(DA.charts.AN[r.fn])})</p>
        <div class="act">
          <button class="btn pri" data-a="ar" data-i="${i}" ${on ? 'disabled' : ''}>${
        on ? 'Added' : 'Add to dashboard'
      }</button>
          <button class="btn" data-a="cr" data-i="${i}">Customize</button>
          <button class="btn" data-a="dr" data-i="${i}">Dismiss</button>
        </div>
      </article>`);
      gal.append(el);
      DA.charts.renderChartBody(el.querySelector('.pb'), D, r, filteredRows, CH, {});
    });
    m.append(gal);
  }

  function chartWarnings(D, p, aggregated) {
    const w = [];
    const tm = p.x === D.cols.date;
    if (p.type === 'line' && !tm) {
      w.push('Lines imply time order. Group by a date column, or switch to a bar chart.');
    }
    if (p.type === 'doughnut') {
      if (aggregated.length > 8) w.push('More than 8 slices are hard to read. Use a bar chart or set Top N.');
      if (!['sum', 'count'].includes(p.fn)) w.push('Shares only make sense for totals and counts.');
      if (aggregated.some((o) => o.v < 0)) w.push('A doughnut chart cannot show negative values.');
    }
    if (p.fn === 'sum' && DA.prof.isRatioPct(p.m, D)) {
      w.push(`${p.m} is a rate/percentage. Summing percentages is misleading; use Average or Ratio instead.`);
    }
    if (p.type === 'stacked' && !p.stackBy) {
      w.push('Choose a "Stack by" category column for stacked bars.');
    }
    if (p.fn === 'ratio' && !p.m2) {
      w.push('Choose a second measure (denominator) for the ratio calculation.');
    }
    if (tm && p.type === 'hbar') w.push('Time reads best left to right. Use a line or bar chart.');
    if (!aggregated.length) w.push('No data matches this combination.');
    return w;
  }

  function renderChartBuilder(m, state, filteredRows) {
    const { H, esc } = DA.ui;
    const { D } = state;
    const c = D.cols;
    const hasNum = c.num.length > 0;
    const fallbackDims = [...(c.date ? [c.date] : []), ...c.cat];
    const dimsList = fallbackDims.length ? fallbackDims : D.keys;

    state.B = state.B || {
      type: 'bar',
      x: dimsList[0],
      gran: 'month',
      stackBy: c.cat[1] || c.cat[0] || '',
      m: c.num[0] || '',
      fn: hasNum ? 'sum' : 'count',
      m2: '',
      fn2: 'sum',
      sort: 'desc',
      top: 10,
      title: '',
      condColor: 'none',
      targetVal: '',
      showLabels: false,
      filterCol: '',
      filterOp: 'eq',
      filterVal: '',
      w: 6,
    };

    const B = state.B;
    const opt = (arr, sel) =>
      arr
        .map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`)
        .join('');
    const dims = dimsList.map((k) => [k, k]);
    const nums = c.num.length ? c.num.map((k) => [k, k]) : [['', 'No numeric columns']];
    const allCols = D.keys.map((k) => [k, k]);

    m.append(
      H(`<header class="top">
        <div>
          <h1>${state.ED != null ? 'Edit chart' : 'Chart builder'}</h1>
          <p class="mu">Configure grouping, multiple or calculated measures, conditional colors, and chart filters.</p>
        </div>
      </header>`)
    );

    const w = H(`<section class="bld">
      <div class="card form">
        <label>Chart type<select id="b-t">${opt(Object.entries(DA.charts.TN), B.type)}</select></label>
        <div class="form-row">
          <label>Group by<select id="b-x">${opt(dims, B.x)}</select></label>
          <label id="b-gran-wrap">Date grouping<select id="b-gran">${opt(Object.entries(DA.charts.GRAN), B.gran || 'month')}</select></label>
        </div>
        <label id="b-stack-wrap">Stack by<select id="b-stack">${opt([['', 'None'], ...c.cat.map((k) => [k, k])], B.stackBy || '')}</select></label>
        <div class="form-row">
          <label>Measure<select id="b-m">${opt(nums, B.m)}</select></label>
          <label>Aggregation<select id="b-f">${opt(
            Object.entries(DA.charts.AN).map(([k, v]) => [k, v[0].toUpperCase() + v.slice(1)]),
            B.fn
          )}</select></label>
        </div>
        <label id="b-m2-wrap">2nd Measure / Ratio denominator
          <select id="b-m2">${opt([['', 'None'], ...c.num.map((k) => [k, k])], B.m2 || '')}</select>
        </label>
        <div class="form-row">
          <label>Sort<select id="b-s">${opt(
            [
              ['desc', 'Highest first'],
              ['asc', 'Lowest first'],
              ['label', 'A to Z'],
            ],
            B.sort
          )}</select></label>
          <label>Top N (0 = all)<input id="b-n" type="number" min="0" max="100" value="${B.top || 0}"></label>
        </div>
        <div class="form-row">
          <label>Conditional colors
            <select id="b-cc">${opt(
              [
                ['none', 'Standard'],
                ['posneg', 'Positive green / Negative red'],
                ['target', 'Above/below target'],
              ],
              B.condColor || 'none'
            )}</select>
          </label>
          <label id="b-tgt-wrap">Target value<input id="b-tgt" type="number" step="any" value="${esc(
            B.targetVal ?? ''
          )}"></label>
        </div>
        <label class="chk"><input type="checkbox" id="b-lbl" ${B.showLabels ? 'checked' : ''}>Show value labels on chart</label>
        <div class="sep"></div>
        <label>Chart-level filter column
          <select id="b-fc">${opt([['', 'No chart filter'], ...allCols], B.filterCol || '')}</select>
        </label>
        <div class="form-row" id="b-fv-wrap">
          <select id="b-fo">${opt(
            [
              ['eq', 'Equals'],
              ['neq', 'Not equals'],
              ['contains', 'Contains'],
            ],
            B.filterOp || 'eq'
          )}</select>
          <input id="b-fv" placeholder="Filter value" value="${esc(B.filterVal || '')}">
        </div>
        <label>Title (optional)<input id="b-h" value="${esc(B.title || '')}"></label>
        <button class="btn pri" data-a="badd">${state.ED != null ? 'Update chart' : 'Add to dashboard'}</button>
      </div>
      <div class="card">
        <div class="ph"><h3 id="bt"></h3></div>
        <div class="pb"></div>
        <div class="chart-explain" id="b-exp"></div>
        <ul class="warn" id="bw"></ul>
      </div>
    </section>`);

    m.append(w);
    updateBuilderPreview(state, filteredRows);
  }

  function updateBuilderPreview(state, filteredRows) {
    const { $, esc } = DA.ui;
    const { D, CH } = state;
    const g = (id) => $('#' + id).value;
    state.B = {
      ...state.B,
      type: g('b-t'),
      x: g('b-x'),
      gran: g('b-gran'),
      stackBy: g('b-stack'),
      m: g('b-m'),
      fn: g('b-f'),
      m2: g('b-m2'),
      sort: g('b-s'),
      top: +g('b-n') || 0,
      condColor: g('b-cc'),
      targetVal: g('b-tgt'),
      showLabels: $('#b-lbl').checked,
      filterCol: g('b-fc'),
      filterOp: g('b-fo'),
      filterVal: g('b-fv'),
      title: g('b-h'),
    };
    const B = state.B;
    $('#b-m').disabled = B.fn === 'count' || !D.cols.num.length;
    $('#b-gran-wrap').style.display = B.x === D.cols.date ? '' : 'none';
    $('#b-stack-wrap').style.display = B.type === 'stacked' ? '' : 'none';
    $('#b-m2-wrap').style.display =
      B.fn === 'count' || B.type === 'doughnut' || B.type === 'stacked' || !D.cols.num.length ? 'none' : '';
    $('#b-tgt-wrap').style.display = B.condColor === 'target' ? '' : 'none';
    $('#b-fv-wrap').style.display = B.filterCol ? '' : 'none';

    CH.forEach((c) => c.destroy());
    state.CH = [];
    const aggData = DA.charts.renderChartBody($('.bld .pb'), D, B, filteredRows, state.CH, {}) || [];
    $('#bt').textContent = DA.charts.panelTitle(B);
    const exp = DA.charts.explainChart(D, B, aggData);
    $('#b-exp').innerHTML = `<div><b>Why this chart:</b> ${esc(exp.whyChosen)}</div><div class="insight"><b>What it shows:</b> ${esc(exp.insight)}</div>`;
    $('#bw').innerHTML = chartWarnings(D, B, aggData)
      .map((x) => `<li>${esc(x)}</li>`)
      .join('');
  }

  function renderDataQuality(m, state) {
    const { H, esc } = DA.ui;
    const { D } = state;
    const R = D.rows;
    const profile = DA.prof.profileDataset(D);
    const missingTotal = profile.reduce((a, p) => a + p.missing, 0);
    const outliersTotal = profile.reduce((a, p) => a + p.outliersCount, 0);
    const ops = DA.clean.scanProposals(D);
    const undoOff = D.vers.length < 2 ? 'disabled' : '';
    const presets = DA.prof.getCalculatedPresets(D);

    m.append(
      H(`<header class="top">
        <div>
          <h1>Data quality & cleaning</h1>
          <p class="mu">Review column health, create calculated columns, and clean data safely with full undo.</p>
        </div>
        <div class="act">
          <button class="btn" data-a="undo" ${undoOff}>Undo last change</button>
          <button class="btn" data-a="orig" ${undoOff}>Restore original</button>
        </div>
      </header>`)
    );

    m.append(
      H(`<section class="kpis">
        <div class="card kpi"><span class="mu">Rows</span><b>${R.length.toLocaleString()}</b></div>
        <div class="card kpi"><span class="mu">Columns</span><b>${D.keys.length}</b></div>
        <div class="card kpi"><span class="mu">Missing cells</span><b>${missingTotal.toLocaleString()}</b></div>
        <div class="card kpi"><span class="mu">Potential outliers</span><b>${outliersTotal.toLocaleString()}</b></div>
        <div class="card kpi"><span class="mu">Dataset version</span><b>${D.vers.length}</b></div>
      </section>`)
    );

    // Calculated Columns card
    m.append(
      H(`<div class="card" style="margin-bottom:14px">
        <div class="ph"><div><h3>Calculated columns</h3><p class="mu">Create business metrics like Profit Margin or Unit Price using [Column Name] syntax.</p></div></div>
        ${
          presets.length
            ? `<div class="act" style="margin-bottom:10px">${presets
                .map(
                  (p, i) =>
                    `<button class="btn sm" data-a="calcpreset" data-i="${i}">+ ${esc(p.label)}</button>`
                )
                .join('')}</div>`
            : ''
        }
        <div class="flt" style="padding:0;margin:0">
          <label>New column name<input id="cc-name" placeholder="e.g. Profit Margin"></label>
          <label style="flex:1;min-width:220px">Formula<input id="cc-expr" placeholder="e.g. [Profit] / [Sales]"></label>
          <label>Format
            <select id="cc-fmt">
              <option value="number">Number</option>
              <option value="currency">Currency ($)</option>
              <option value="percent">Percent (%)</option>
            </select>
          </label>
          <button class="btn pri" data-a="ccadd">Add column</button>
        </div>
        <div class="act" style="margin-top:8px">
          <span class="mu">Click to insert:</span>
          ${D.cols.num
            .map((k) => `<button class="btn sm" data-a="ccins" data-k="${esc(k)}">[${esc(k)}]</button>`)
            .join('')}
        </div>
      </div>`)
    );

    // Proposed cleaning card
    m.append(
      H(`<div class="card" style="margin-bottom:14px">
        <h3>Proposed cleaning</h3>
        <div class="list">
          ${
            ops.length
              ? ops
                  .map(
                    (o) => `<div class="row">
                    <div>
                      <b>${esc(o.t)}</b>
                      <p class="mu">${esc(o.d)} Rows: ${R.length.toLocaleString()} → ${o.n.toLocaleString()} (${o.valuesAffected.toLocaleString()} values affected)</p>
                    </div>
                    <div class="act">
                      <button class="btn pri sm" data-a="ap" data-id="${esc(o.id)}">Approve</button>
                      <button class="btn sm" data-a="rj" data-id="${esc(o.id)}">Reject</button>
                    </div>
                  </div>`
                  )
                  .join('')
              : '<p class="mu" style="margin-top:8px">No duplicates, inconsistent labels, or missing numeric measures detected.</p>'
          }
        </div>
      </div>`)
    );

    // Interactive cleaning tools grid
    const colOptions = D.keys.map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join('');
    const numOptions = D.cols.num.map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join('');

    m.append(
      H(`<div class="tool-grid">
        <div class="card stack">
          <h3>Type, missing values & standardization</h3>
          <label>Column<select id="cl-col">${colOptions}</select></label>
          <div class="form-row">
            <label>Convert type
              <select id="cl-type">
                <option value="number">Number</option>
                <option value="currency">Currency</option>
                <option value="percent">Percent</option>
                <option value="date">Date</option>
                <option value="category">Category</option>
                <option value="text">Text</option>
              </select>
            </label>
            <div style="display:flex;align-items:flex-end">
              <button class="btn sm" style="width:100%" data-a="cltype">Apply type</button>
            </div>
          </div>
          <div class="form-row">
            <label>Missing values
              <select id="cl-miss">
                <option value="remove">Remove rows</option>
                <option value="mean">Replace with mean</option>
                <option value="median">Replace with median</option>
                <option value="zero">Replace with 0</option>
                <option value="value">Replace with custom</option>
                <option value="keep">Keep as missing</option>
              </select>
            </label>
            <label>Custom value<input id="cl-mval" placeholder="e.g. Unknown"></label>
          </div>
          <div class="act">
            <button class="btn sm" data-a="clmiss">Apply missing choice</button>
            <button class="btn sm" data-a="cldate">Standardize dates</button>
            <button class="btn sm" data-a="clcurr">Standardize currency</button>
          </div>
        </div>

        <div class="card stack">
          <h3>Outliers, rename & remove</h3>
          <label>Numeric column for outliers<select id="cl-ocol">${numOptions}</select></label>
          <div class="act">
            <button class="btn sm" data-a="cloinspect">Review outliers</button>
            <button class="btn sm" data-a="clocap">Cap to IQR bounds</button>
            <button class="btn sm dn" data-a="clorem">Remove outlier rows</button>
          </div>
          <div class="sep"></div>
          <div class="form-row">
            <label>Rename column<select id="cl-rcol">${colOptions}</select></label>
            <label>New name<input id="cl-rname" placeholder="New column name"></label>
          </div>
          <div class="act">
            <button class="btn sm" data-a="clren">Rename</button>
            <button class="btn sm dn" data-a="cldel">Remove column</button>
          </div>
        </div>

        <div class="card stack">
          <h3>Split or combine columns</h3>
          <label>Column to split<select id="cl-scol">${colOptions}</select></label>
          <div class="form-row">
            <label>Delimiter<input id="cl-sdelim" value=","></label>
            <label>New col 1<input id="cl-sa" placeholder="Part 1"></label>
          </div>
          <div class="form-row">
            <label>New col 2<input id="cl-sb" placeholder="Part 2"></label>
            <div style="display:flex;align-items:flex-end">
              <button class="btn sm" style="width:100%" data-a="clsplit">Split column</button>
            </div>
          </div>
          <div class="sep"></div>
          <div class="form-row">
            <label>Combine col A<select id="cl-ca">${colOptions}</select></label>
            <label>Combine col B<select id="cl-cb">${colOptions}</select></label>
          </div>
          <div class="form-row">
            <label>Separator<input id="cl-csep" value=" - "></label>
            <label>New name<input id="cl-cname" placeholder="Combined"></label>
          </div>
          <button class="btn sm" data-a="clcomb">Combine columns</button>
        </div>
      </div>`)
    );

    // Column profile table
    m.append(
      H(`<div class="card" style="margin-bottom:14px">
        <h3>Column profile</h3>
        <div class="tw">
          <table>
            <thead><tr><th>Column</th><th>Type</th><th class="r">Missing</th><th class="r">Invalid</th><th class="r">Outliers</th><th>Details</th></tr></thead>
            <tbody>
              ${profile
                .map(
                  (p) => `<tr>
                  <td><b>${esc(p.key)}</b>${p.isCalculated ? ' <span class="tag">fx</span>' : ''}</td>
                  <td>${esc(p.type)}</td>
                  <td class="r">${p.missing.toLocaleString()} (${((p.missing / Math.max(1, R.length)) * 100).toFixed(1)}%)</td>
                  <td class="r">${p.invalid ? `<span class="tag bad">${p.invalid}</span>` : '0'}</td>
                  <td class="r">${p.outliersCount ? `<span class="tag warn">${p.outliersCount}</span>` : '0'}</td>
                  <td>${esc(p.details)}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>`)
    );

    // Visible cleaning & version history
    m.append(
      H(`<div class="card">
        <h3>Cleaning & version history</h3>
        <div class="list">
          ${D.vers
            .slice()
            .reverse()
            .map((v, revIdx) => {
              const verNum = D.vers.length - revIdx;
              const impact =
                verNum === 1
                  ? `${v.rows.length.toLocaleString()} rows loaded`
                  : `${(v.rowsAffected || 0).toLocaleString()} rows affected • ${(
                      v.valuesAffected || 0
                    ).toLocaleString()} values affected • ${v.rows.length.toLocaleString()} total rows`;
              return `<div class="row">
                <div><b>Version ${verNum}: ${esc(v.n)}</b><p class="mu">${impact}</p></div>
              </div>`;
            })
            .join('')}
        </div>
      </div>`)
    );
  }

  function renderSaved(m, state) {
    const { H, esc } = DA.ui;
    const { D, SAVES } = state;

    m.append(
      H(`<header class="top">
        <div>
          <h1>Saved dashboards</h1>
          <p class="mu">Datasets are stored in browser IndexedDB; dashboard definitions are saved separately and can be exported as JSON files.</p>
        </div>
        <div class="act">
          <button class="btn" data-a="impdash">Import dashboard (.json)</button>
        </div>
      </header>`)
    );

    if (D) {
      const defName = D.name.replace(/\.\w+$/, '') + ' dashboard';
      m.append(
        H(`<div class="card flt">
          <label style="flex:1;min-width:220px">Dashboard name<input id="sn" value="${esc(defName)}"></label>
          <button class="btn pri" data-a="sv">Save to browser (IndexedDB)</button>
          <button class="btn" data-a="exdashlayout">Export layout (.json)</button>
          <button class="btn" data-a="exdashfull">Export layout + data (.json)</button>
        </div>`)
      );
    }

    if (!SAVES.length) {
      m.append(
        H(
          '<div class="card empty"><h3>Nothing saved yet</h3><p>Build a dashboard and save it here, or import a dashboard .json file.</p></div>'
        )
      );
      return;
    }

    m.append(
      H(`<div class="card list">
        ${SAVES.map((s) => {
          const dt = new Date(s.updatedAt || s.savedAt || Date.now()).toLocaleDateString();
          return `<div class="row">
            <div>
              <b>${esc(s.name)}</b>
              <p class="mu">${(s.panels || []).length} charts • ${
            s.datasetId ? `${esc(s.datasetName || 'Dataset')} (${(s.rowCount || 0).toLocaleString()} rows)` : 'Layout only'
          } • Saved ${esc(dt)}</p>
            </div>
            <div class="act">
              <button class="btn pri sm" data-a="op" data-id="${esc(s.id)}">Open</button>
              <button class="btn sm" data-a="exsaved" data-id="${esc(s.id)}">Export JSON</button>
              <button class="btn sm dn" data-a="dsv" data-id="${esc(s.id)}">Delete</button>
            </div>
          </div>`;
        }).join('')}
      </div>`)
    );
  }

  function openAddRowModal(D, onDone) {
    const { H, esc, showModal, closeModal, toast } = DA.ui;
    const body = H(`<div class="stack">${D.keys
      .map((k) => {
        const m = (D.meta && D.meta[k]) || {};
        const placeholder = m.type === 'date' ? 'YYYY-MM-DD' : m.type === 'number' || m.type === 'currency' ? '0' : 'Value';
        return `<label>${esc(k)} <span class="mu">(${esc(m.type || 'text')})</span>
          <input type="text" data-addcol="${esc(k)}" placeholder="${placeholder}">
        </label>`;
      })
      .join('')}</div>`);
    const foot = H('<div class="act"><button class="btn pri" id="save-new-row">Add row</button></div>');
    foot.querySelector('#save-new-row').addEventListener('click', () => {
      try {
        const obj = {};
        body.querySelectorAll('[data-addcol]').forEach((inp) => {
          obj[inp.dataset.addcol] = inp.value;
        });
        DA.clean.addRow(D, obj);
        closeModal();
        toast('Added 1 new row');
        if (onDone) onDone();
      } catch (err) {
        toast(err.message);
      }
    });
    showModal('Add new row', body, foot);
  }

  function openAddColumnModal(D, onDone) {
    const { H, esc, showModal, closeModal, toast } = DA.ui;
    const body = H(`<div class="stack">
      <label>Column name<input id="newcol-name" placeholder="e.g. Notes or Margin"></label>
      <label>Column mode
        <select id="newcol-mode">
          <option value="blank">Plain editable column</option>
          <option value="calc">Calculated formula column</option>
        </select>
      </label>
      <div id="newcol-blank-box" class="stack">
        <label>Default value (optional)<input id="newcol-def" placeholder="Leave empty or enter a value"></label>
        <label>Type
          <select id="newcol-type">
            <option value="text">Text</option>
            <option value="category">Category</option>
            <option value="number">Number</option>
            <option value="currency">Currency</option>
            <option value="percent">Percent</option>
            <option value="date">Date</option>
          </select>
        </label>
      </div>
      <div id="newcol-calc-box" class="stack" style="display:none">
        <label>Formula (e.g. [Profit] / [Sales])<input id="newcol-expr" placeholder="[Profit] / [Sales]"></label>
        <label>Display format
          <select id="newcol-fmt">
            <option value="number">Number</option>
            <option value="currency">Currency ($)</option>
            <option value="percent">Percent (%)</option>
          </select>
        </label>
        <p class="mu">Available columns: ${D.keys.map((k) => `[${esc(k)}]`).join(', ')}</p>
      </div>
    </div>`);

    const modeSel = body.querySelector('#newcol-mode');
    modeSel.addEventListener('change', () => {
      const calc = modeSel.value === 'calc';
      body.querySelector('#newcol-blank-box').style.display = calc ? 'none' : '';
      body.querySelector('#newcol-calc-box').style.display = calc ? '' : 'none';
    });

    const foot = H('<div class="act"><button class="btn pri" id="save-new-col">Add column</button></div>');
    foot.querySelector('#save-new-col').addEventListener('click', () => {
      try {
        const name = body.querySelector('#newcol-name').value;
        if (modeSel.value === 'calc') {
          const expr = body.querySelector('#newcol-expr').value;
          const format = body.querySelector('#newcol-fmt').value;
          DA.prof.applyCalculatedColumn(D, { name, expr, format });
        } else {
          const defVal = body.querySelector('#newcol-def').value;
          const type = body.querySelector('#newcol-type').value;
          DA.clean.addBlankColumn(D, name, defVal, type);
        }
        closeModal();
        toast(`Added column "${name.trim()}"`);
        if (onDone) onDone();
      } catch (err) {
        toast(err.message);
      }
    });
    showModal('Add new column', body, foot);
  }

  function renderDataTable(m, state, filteredRows) {
    const { H, esc, toast } = DA.ui;
    const { D } = state;
    const dt = (state.DT = state.DT || { page: 0, pageSize: 50, sortCol: '', sortDir: 'asc', sel: new Set() });

    // Map filtered rows back to exact index in D.rows for safe inline edit/delete
    const rowIndexMap = new Map();
    D.rows.forEach((r, idx) => rowIndexMap.set(r, idx));

    let viewRows = filteredRows.slice();
    if (dt.sortCol && D.keys.includes(dt.sortCol)) {
      const sc = dt.sortCol;
      const dir = dt.sortDir === 'desc' ? -1 : 1;
      const isNum = D.cols.num.includes(sc);
      viewRows.sort((a, b) => {
        const va = a[sc];
        const vb = b[sc];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (isNum) return (va - vb) * dir;
        return String(va).localeCompare(String(vb)) * dir;
      });
    }

    const totalPages = Math.max(1, Math.ceil(viewRows.length / dt.pageSize));
    if (dt.page >= totalPages) dt.page = totalPages - 1;
    if (dt.page < 0) dt.page = 0;
    const start = dt.page * dt.pageSize;
    const pageRows = viewRows.slice(start, start + dt.pageSize);
    const undoOff = D.vers.length < 2 ? 'disabled' : '';

    m.append(
      H(`<header class="top">
        <div>
          <h1>Spreadsheet & data table</h1>
          <p class="mu">${esc(D.name)} • ${viewRows.length.toLocaleString()} matching rows (${D.rows.length.toLocaleString()} total) • ${D.keys.length} columns. Click any cell to edit.</p>
        </div>
        <div class="act">
          <button class="btn pri" data-a="dtaddrow">+ Add row</button>
          <button class="btn" data-a="dtaddcol">+ Add column</button>
          <button class="btn dn" data-a="dtdelrows" ${dt.sel.size ? '' : 'disabled'}>Remove selected (${dt.sel.size})</button>
          <button class="btn" data-a="undo" ${undoOff}>Undo</button>
          <button class="btn" data-a="excsv">Export CSV</button>
        </div>
      </header>`)
    );

    const sheetTabs = renderSheetTabs(D);
    if (sheetTabs) m.append(sheetTabs);

    m.append(renderCommandBar(state));
    m.append(renderExplainCard(D, filteredRows));

    // Quick toolbar for search, page size, remove column
    m.append(
      H(`<div class="card flt">
        <label style="flex:1;min-width:200px">Search rows<input type="search" id="fq" placeholder="Search any value..." value="${esc(
          state.F.q || ''
        )}"></label>
        <label>Rows per page
          <select id="dt-psize">
            ${[25, 50, 100, 250]
              .map((n) => `<option value="${n}" ${dt.pageSize === n ? 'selected' : ''}>${n}</option>`)
              .join('')}
          </select>
        </label>
        <label>Remove column
          <div class="act">
            <select id="dt-rmcol">${D.keys.map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select>
            <button class="btn sm dn" data-a="dtrmcol">Remove</button>
          </div>
        </label>
      </div>`)
    );

    const tableCard = H(`<div class="card">
      <div class="dt-wrap">
        <table class="dt-table">
          <thead>
            <tr>
              <th style="width:32px"><input type="checkbox" id="dt-selall" aria-label="Select all visible rows"></th>
              <th>#</th>
              ${D.keys
                .map((k) => {
                  const arrow = dt.sortCol === k ? (dt.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
                  const mType = (D.meta && D.meta[k] && D.meta[k].type) || 'text';
                  return `<th data-dtsort="${esc(k)}" title="Click to sort by ${esc(k)}">${esc(k)}${arrow}<div class="mu" style="font-weight:400;font-size:11px">${esc(mType)}</div></th>`;
                })
                .join('')}
              <th style="width:42px"></th>
            </tr>
          </thead>
          <tbody>
            ${
              pageRows.length
                ? pageRows
                    .map((r) => {
                      const rawIdx = rowIndexMap.get(r);
                      const checked = dt.sel.has(rawIdx) ? 'checked' : '';
                      return `<tr data-row-idx="${rawIdx}">
                        <td><input type="checkbox" data-dtsel="${rawIdx}" ${checked} aria-label="Select row ${rawIdx + 1}"></td>
                        <td class="mu">${rawIdx + 1}</td>
                        ${D.keys
                          .map((k) => {
                            const v = r[k];
                            if (v == null || v === '') {
                              return `<td class="dt-cell cell-miss" data-dtcell="${esc(k)}" title="Click to edit">empty</td>`;
                            }
                            const disp = D.cols.num.includes(k) ? DA.prof.nf(v, k, D) : String(v);
                            const cls = D.cols.num.includes(k) ? 'dt-cell r' : 'dt-cell';
                            return `<td class="${cls}" data-dtcell="${esc(k)}" title="${esc(String(v))} (click to edit)">${esc(disp)}</td>`;
                          })
                          .join('')}
                        <td><button class="icon-btn" style="width:24px;height:24px;font-size:14px" title="Delete row" data-a="dtdelone" data-idx="${rawIdx}">×</button></td>
                      </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="${D.keys.length + 3}" class="nd">No rows match your search or filters.</td></tr>`
            }
          </tbody>
        </table>
      </div>
      <div class="dt-pager">
        <span class="mu">Showing ${viewRows.length ? start + 1 : 0}–${Math.min(
      start + dt.pageSize,
      viewRows.length
    )} of ${viewRows.length.toLocaleString()} rows</span>
        <div class="act">
          <button class="btn sm" data-a="dtpage" data-d="-1" ${dt.page === 0 ? 'disabled' : ''}>← Prev</button>
          <span class="mu">Page ${dt.page + 1} of ${totalPages}</span>
          <button class="btn sm" data-a="dtpage" data-d="1" ${dt.page >= totalPages - 1 ? 'disabled' : ''}>Next →</button>
        </div>
      </div>
    </div>`);

    // Bind sorting, selection, and inline cell edit
    tableCard.addEventListener('click', (e) => {
      const th = e.target.closest('[data-dtsort]');
      if (th) {
        const col = th.dataset.dtsort;
        if (dt.sortCol === col) dt.sortDir = dt.sortDir === 'asc' ? 'desc' : 'asc';
        else {
          dt.sortCol = col;
          dt.sortDir = 'asc';
        }
        state.render();
        return;
      }

      const cell = e.target.closest('[data-dtcell]');
      if (cell && !cell.querySelector('input')) {
        const tr = cell.closest('tr');
        const rowIdx = Number(tr.dataset.rowIdx);
        const col = cell.dataset.dtcell;
        const curVal = D.rows[rowIdx][col];
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = curVal == null ? '' : String(curVal);
        inp.style.width = '100%';
        inp.style.minWidth = '90px';
        inp.style.padding = '3px 6px';
        cell.textContent = '';
        cell.appendChild(inp);
        inp.focus();
        inp.select();

        let committed = false;
        const commit = () => {
          if (committed) return;
          committed = true;
          try {
            const res = DA.clean.updateCell(D, rowIdx, col, inp.value);
            if (res.valuesAffected) toast(`Updated "${col}" on row ${rowIdx + 1}`);
            state.render();
          } catch (err) {
            toast(err.message);
            state.render();
          }
        };
        inp.addEventListener('keydown', (ke) => {
          if (ke.key === 'Enter') commit();
          else if (ke.key === 'Escape') {
            committed = true;
            state.render();
          }
        });
        inp.addEventListener('blur', commit);
      }
    });

    tableCard.addEventListener('change', (e) => {
      if (e.target.id === 'dt-selall') {
        pageRows.forEach((r) => {
          const idx = rowIndexMap.get(r);
          if (e.target.checked) dt.sel.add(idx);
          else dt.sel.delete(idx);
        });
        state.render();
      } else if (e.target.dataset.dtsel !== undefined) {
        const idx = Number(e.target.dataset.dtsel);
        if (e.target.checked) dt.sel.add(idx);
        else dt.sel.delete(idx);
        state.render();
      }
    });

    m.append(tableCard);
  }

  DA.view = {
    effectiveWidths,
    renderEmpty,
    renderImportPreview,
    renderDashboard,
    renderDataTable,
    renderRecommendations,
    renderChartBuilder,
    updateBuilderPreview,
    renderDataQuality,
    renderSaved,
    openDrillDownModal,
    openAddRowModal,
    openAddColumnModal,
  };
})(typeof window !== 'undefined' ? window : globalThis);

