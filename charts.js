(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  const PAL = ['#2f6fed', '#5b8def', '#3ec1d3', '#12a150', '#f59e0b', '#7c8cf8', '#ec4899', '#1f4fb5', '#8fb2f7', '#a5b4d6'];

  const TN = {
    line: 'Line chart',
    bar: 'Bar chart',
    stacked: 'Stacked bar chart',
    hbar: 'Ranked bar chart',
    doughnut: 'Doughnut chart',
    table: 'Summary table',
  };

  const AN = {
    sum: 'sum',
    avg: 'average',
    count: 'count',
    min: 'minimum',
    max: 'maximum',
    ratio: 'ratio',
  };

  const GRAN = {
    day: 'Day',
    week: 'Week',
    month: 'Month',
    quarter: 'Quarter',
    year: 'Year',
  };

  function bucketDate(ts, gran = 'month') {
    if (!Number.isFinite(ts)) return null;
    const d = new Date(ts);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();

    if (gran === 'year') return String(y);
    if (gran === 'quarter') return `${y}-Q${Math.ceil(m / 3)}`;
    if (gran === 'day') return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (gran === 'week') {
      const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
      const monday = new Date(ts - dow * 86400000);
      return monday.toISOString().slice(0, 10);
    }
    return `${y}-${String(m).padStart(2, '0')}`;
  }

  function formatBucketLabel(key, gran = 'month') {
    if (!key) return '';
    if (gran === 'year' || gran === 'quarter') return key.replace('-', ' ');
    if (gran === 'day') {
      const [y, m, d] = key.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en', {
        month: 'short',
        day: 'numeric',
        year: '2-digit',
        timeZone: 'UTC',
      });
    }
    if (gran === 'week') {
      const [y, m, d] = key.split('-').map(Number);
      return (
        'Wk ' +
        new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en', {
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        })
      );
    }
    const [y, m] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en', {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    });
  }

  function panelTitle(p) {
    if (p.title) return p.title;
    if (p.fn === 'count') return `Row count by ${p.x}`;
    if (p.fn === 'ratio' && p.m2) return `${p.m} / ${p.m2} by ${p.x}`;
    const base = `${AN[p.fn] || p.fn} of ${p.m}`;
    const extra = p.m2 && p.fn !== 'ratio' && p.type !== 'stacked' && p.type !== 'doughnut' ? ` & ${p.m2}` : '';
    const stack = p.type === 'stacked' && p.stackBy ? ` (by ${p.stackBy})` : '';
    return `${base}${extra} by ${p.x}${stack}`;
  }

  function applyChartFilter(rows, p) {
    if (!p.filterCol || p.filterVal === undefined || p.filterVal === '') return rows;
    const col = p.filterCol;
    const op = p.filterOp || 'eq';
    const target = String(p.filterVal).toLowerCase();
    return rows.filter((r) => {
      const raw = r[col];
      const s = raw == null ? '' : String(raw).toLowerCase();
      if (op === 'neq') return s !== target;
      if (op === 'contains') return s.includes(target);
      return s === target;
    });
  }

  function computeStat(acc, fn) {
    if (fn === 'count') return acc.n;
    if (fn === 'avg') return acc.c ? acc.s / acc.c : 0;
    if (fn === 'min') return acc.c ? acc.mn : 0;
    if (fn === 'max') return acc.c ? acc.mx : 0;
    return acc.s;
  }

  function aggregateChart(D, rows, p) {
    const filtered = applyChartFilter(rows, p);
    const tm = p.x === D.cols.date;
    const gran = p.gran || 'month';
    const g = new Map();

    for (const r of filtered) {
      const k = tm ? bucketDate(r.__d, gran) : r[p.x];
      if (k == null || k === '') continue;
      let a = g.get(k);
      if (!a) {
        a = {
          n: 0,
          c: 0,
          s: 0,
          mn: Infinity,
          mx: -Infinity,
          c2: 0,
          s2: 0,
          mn2: Infinity,
          mx2: -Infinity,
          stacks: new Map(),
        };
        g.set(k, a);
      }
      a.n++;
      const v = r[p.m];
      if (typeof v === 'number' && Number.isFinite(v)) {
        a.c++;
        a.s += v;
        if (v < a.mn) a.mn = v;
        if (v > a.mx) a.mx = v;
      }
      if (p.m2) {
        const v2 = r[p.m2];
        if (typeof v2 === 'number' && Number.isFinite(v2)) {
          a.c2++;
          a.s2 += v2;
          if (v2 < a.mn2) a.mn2 = v2;
          if (v2 > a.mx2) a.mx2 = v2;
        }
      }
      if (p.type === 'stacked' && p.stackBy) {
        const sk = r[p.stackBy] == null || r[p.stackBy] === '' ? 'Other' : String(r[p.stackBy]);
        let sa = a.stacks.get(sk);
        if (!sa) a.stacks.set(sk, (sa = { n: 0, c: 0, s: 0, mn: Infinity, mx: -Infinity }));
        sa.n++;
        if (typeof v === 'number' && Number.isFinite(v)) {
          sa.c++;
          sa.s += v;
          if (v < sa.mn) sa.mn = v;
          if (v > sa.mx) sa.mx = v;
        }
      }
    }

    let out = [...g].map(([k, a]) => {
      let v;
      if (p.fn === 'ratio' && p.m2) {
        v = a.s2 ? a.s / a.s2 : 0;
      } else {
        v = computeStat(a, p.fn);
      }
      const v2 =
        p.m2 && p.fn !== 'ratio'
          ? computeStat({ n: a.n, c: a.c2, s: a.s2, mn: a.mn2, mx: a.mx2 }, p.fn2 || p.fn)
          : null;
      return { k, v, v2, count: a.n, stacks: a.stacks };
    });

    if (tm) {
      out.sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
    } else if (p.sort === 'asc') {
      out.sort((a, b) => a.v - b.v);
    } else if (p.sort === 'label') {
      out.sort((a, b) => String(a.k).localeCompare(String(b.k)));
    } else {
      out.sort((a, b) => b.v - a.v);
    }

    if (p.top && !tm) out = out.slice(0, p.top);
    return out;
  }

  function formatChartValue(D, val, p, useSecond = false) {
    if (val == null || !Number.isFinite(val)) return '–';
    if (p.fn === 'count') return Number(val).toLocaleString();
    if (p.fn === 'ratio') {
      return (val * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + '%';
    }
    const col = useSecond ? p.m2 : p.m;
    return DA.prof.nf(val, col, D);
  }

  function getMatchingRowsForBucket(D, rows, p, bucketKey) {
    const filtered = applyChartFilter(rows, p);
    const tm = p.x === D.cols.date;
    const gran = p.gran || 'month';
    return filtered.filter((r) => {
      const k = tm ? bucketDate(r.__d, gran) : r[p.x];
      return k === bucketKey;
    });
  }

  const dataLabelPlugin = {
    id: 'daDataLabels',
    afterDatasetsDraw(chart, _args, pluginOpts) {
      if (!pluginOpts || !pluginOpts.enabled) return;
      const { ctx } = chart;
      ctx.save();
      ctx.font = '600 11px "Public Sans", system-ui, sans-serif';
      ctx.fillStyle = pluginOpts.color || '#62718f';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';

      chart.data.datasets.forEach((ds, dsIdx) => {
        const meta = chart.getDatasetMeta(dsIdx);
        if (meta.hidden) return;
        meta.data.forEach((el, i) => {
          const val = ds.data[i];
          if (val == null || !Number.isFinite(val)) return;
          const label = pluginOpts.formatter ? pluginOpts.formatter(val, dsIdx) : String(val);
          const pos = el.tooltipPosition();
          if (chart.config.type === 'doughnut') {
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffffff';
            ctx.fillText(label, pos.x, pos.y);
          } else if (chart.config.options.indexAxis === 'y') {
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, pos.x + 5, pos.y);
          } else {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(label, pos.x, pos.y - 3);
          }
        });
      });
      ctx.restore();
    },
  };

  function getBarColors(values, p) {
    if (p.condColor === 'posneg') {
      return values.map((v) => (v < 0 ? '#d92d20' : '#12a150'));
    }
    if (p.condColor === 'target' && p.targetVal !== '' && p.targetVal != null && Number.isFinite(+p.targetVal)) {
      const t = +p.targetVal;
      return values.map((v) => (v >= t ? '#12a150' : '#d92d20'));
    }
    return '#2f6fed';
  }

  function drawChart(canvas, D, p, rows, callbacks = {}, preAgg = null) {
    const d = preAgg || aggregateChart(D, rows, p);
    const tm = p.x === D.cols.date;
    const gran = p.gran || 'month';
    const labels = d.map((o) => (tm ? formatBucketLabel(o.k, gran) : String(o.k)));
    const isStacked = p.type === 'stacked' && p.stackBy;
    const chartType = p.type === 'hbar' || isStacked ? 'bar' : p.type;
    const isLine = chartType === 'line';
    const isDoughnut = chartType === 'doughnut';

    const cs = getComputedStyle(document.documentElement);
    const tc = cs.getPropertyValue('--mu').trim() || '#62718f';
    const gc = 'rgba(120,140,180,.18)';

    let datasets = [];
    if (isStacked) {
      // Collect top stack categories by total
      const stackTotals = new Map();
      d.forEach((o) => {
        o.stacks.forEach((sa, sk) => {
          stackTotals.set(sk, (stackTotals.get(sk) || 0) + computeStat(sa, p.fn));
        });
      });
      const stackKeys = [...stackTotals.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map((e) => e[0]);

      datasets = stackKeys.map((sk, idx) => ({
        label: sk,
        data: d.map((o) => {
          const sa = o.stacks.get(sk);
          return sa ? computeStat(sa, p.fn) : 0;
        }),
        backgroundColor: PAL[idx % PAL.length],
        borderRadius: 3,
      }));
    } else {
      const vals = d.map((o) => o.v);
      datasets.push({
        label: p.fn === 'count' ? 'Rows' : p.fn === 'ratio' ? `${p.m} / ${p.m2}` : p.m,
        data: vals,
        backgroundColor: isDoughnut
          ? PAL
          : isLine
          ? 'rgba(47,111,237,.12)'
          : getBarColors(vals, p),
        borderColor: isDoughnut ? 'transparent' : isLine ? '#2f6fed' : 'transparent',
        borderRadius: isLine ? 0 : 4,
        fill: isLine,
        tension: 0.3,
        pointRadius: isLine ? 3 : 0,
        pointBackgroundColor: isLine ? getBarColors(vals, p) : '#2f6fed',
        borderWidth: isDoughnut ? 0 : 2,
      });

      if (p.m2 && p.fn !== 'ratio' && !isDoughnut && !isStacked) {
        datasets.push({
          label: p.m2,
          data: d.map((o) => o.v2),
          backgroundColor: isLine ? 'rgba(18,161,80,.10)' : '#3ec1d3',
          borderColor: '#3ec1d3',
          borderRadius: isLine ? 0 : 4,
          fill: false,
          tension: 0.3,
          pointRadius: isLine ? 3 : 0,
          borderWidth: 2,
        });
      }
    }

    const valAxis = {
      stacked: !!isStacked,
      ticks: {
        color: tc,
        callback: (v) => formatChartValue(D, v, p, false),
      },
      grid: { color: gc },
    };
    const catAxis = {
      stacked: !!isStacked,
      grid: { display: false },
      ticks: { color: tc, maxTicksLimit: 10 },
    };

    const totalSum = d.reduce((a, o) => a + (o.v || 0), 0);

    const chart = new global.Chart(canvas, {
      type: chartType,
      plugins: [dataLabelPlugin],
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: p.type === 'hbar' ? 'y' : 'x',
        animation: { duration: 220 },
        plugins: {
          legend: {
            display: isDoughnut || isStacked || datasets.length > 1,
            position: 'bottom',
            labels: { boxWidth: 10, color: tc },
          },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const useSecond = ctx.datasetIndex === 1 && p.m2 && p.fn !== 'ratio' && !isStacked;
                const formatted = formatChartValue(D, ctx.raw, p, useSecond);
                const rowItem = d[ctx.dataIndex];
                if (isDoughnut && totalSum > 0) {
                  const share = ((ctx.raw / totalSum) * 100).toFixed(1);
                  return ` ${ctx.label}: ${formatted} (${share}%)`;
                }
                const prefix = ctx.dataset.label ? `${ctx.dataset.label}: ` : '';
                const cnt = rowItem ? ` • ${rowItem.count.toLocaleString()} rows` : '';
                return ` ${prefix}${formatted}${cnt}`;
              },
            },
          },
          daDataLabels: {
            enabled: !!p.showLabels && !isStacked,
            color: tc,
            formatter: (v, dsIdx) => formatChartValue(D, v, p, dsIdx === 1),
          },
        },
        scales: isDoughnut ? {} : p.type === 'hbar' ? { x: valAxis, y: catAxis } : { x: catAxis, y: valAxis },
        onClick: (_evt, els) => {
          if (!els.length) return;
          const bucket = d[els[0].index];
          if (!bucket) return;
          if (!tm && callbacks.onFilter) {
            callbacks.onFilter(p.x, bucket.k);
          } else if (tm && callbacks.onDrillDown) {
            callbacks.onDrillDown(p, bucket.k, formatBucketLabel(bucket.k, gran));
          }
        },
      },
    });

    if (callbacks.onDrillDown) {
      canvas.ondblclick = (evt) => {
        const els = chart.getElementsAtEventForMode(evt, 'nearest', { intersect: true }, true);
        if (!els.length) return;
        const bucket = d[els[0].index];
        if (bucket) {
          const lbl = tm ? formatBucketLabel(bucket.k, gran) : String(bucket.k);
          callbacks.onDrillDown(p, bucket.k, lbl);
        }
      };
    }

    return chart;
  }

  function explainChart(D, p, d) {
    const tm = p.x === D.cols.date;
    const gran = p.gran || 'month';
    const metricLabel = p.fn === 'count' ? 'row count' : p.fn === 'ratio' && p.m2 ? `${p.m} / ${p.m2}` : p.m;

    let whyChosen = '';
    if (p.type === 'line') {
      whyChosen = `Line chart used to show how ${metricLabel} changes over continuous ${gran} intervals, making trends and seasonal shifts easy to spot.`;
    } else if (p.type === 'doughnut') {
      whyChosen = `Doughnut chart used to show each ${p.x} group's share of total ${metricLabel} across a small set of categories.`;
    } else if (p.type === 'stacked') {
      whyChosen = `Stacked bar chart used to compare ${p.x} totals while showing the internal mix across ${p.stackBy || 'sub-categories'}.`;
    } else if (p.type === 'hbar') {
      whyChosen = `Ranked horizontal bar chart used to compare top ${p.x} performers clearly without crowding labels.`;
    } else if (p.type === 'table') {
      whyChosen = `Summary table used to show exact ${metricLabel} values and percentage shares for precise lookup.`;
    } else {
      whyChosen = `Bar chart used to compare ${metricLabel} side by side across ${p.x} groups.`;
    }

    if (!d || !d.length) {
      return { whyChosen, insight: 'No matching records under current filters.' };
    }

    let insight = '';
    if (tm && d.length >= 2) {
      const first = d[0];
      const last = d[d.length - 1];
      let peak = d[0];
      for (const item of d) if (item.v > peak.v) peak = item;
      const pct = first.v ? ((last.v - first.v) / Math.abs(first.v)) * 100 : null;
      const trendStr =
        pct != null && Number.isFinite(pct)
          ? ` (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% from ${formatBucketLabel(first.k, gran)} to ${formatBucketLabel(last.k, gran)})`
          : '';
      insight = `Peak ${gran}: ${formatBucketLabel(peak.k, gran)} at ${formatChartValue(D, peak.v, p, false)}${trendStr}.`;
    } else {
      const sorted = d.slice().sort((a, b) => b.v - a.v);
      const top = sorted[0];
      const low = sorted[sorted.length - 1];
      const sumAll = sorted.reduce((a, o) => a + (o.v > 0 ? o.v : 0), 0);
      const shareStr =
        (p.fn === 'sum' || p.fn === 'count') && sumAll > 0 && top.v >= 0
          ? ` (${((top.v / sumAll) * 100).toFixed(1)}% of displayed total)`
          : '';
      if (sorted.length > 1) {
        insight = `Highest: ${top.k} at ${formatChartValue(D, top.v, p, false)}${shareStr}; lowest: ${low.k} at ${formatChartValue(D, low.v, p, false)}.`;
      } else {
        insight = `${top.k}: ${formatChartValue(D, top.v, p, false)} across ${top.count.toLocaleString()} rows.`;
      }
    }

    return { whyChosen, insight };
  }

  function renderSummaryTable(D, p, rows, preAgg = null) {
    const { esc } = DA.ui;
    const d = preAgg || aggregateChart(D, rows, p);
    const all = p.top ? aggregateChart(D, rows, { ...p, top: 0 }) : d;
    const total = all.reduce((a, o) => a + o.v, 0);
    const showShare = (p.fn === 'sum' || p.fn === 'count') && all.every((o) => o.v >= 0);
    const tm = p.x === D.cols.date;
    const gran = p.gran || 'month';
    const hasSecond = p.m2 && p.fn !== 'ratio';
    const colLabel =
      p.fn === 'count'
        ? 'Rows'
        : p.fn === 'ratio' && p.m2
        ? `${p.m} / ${p.m2}`
        : `${AN[p.fn]} of ${p.m}`;

    return `<div class="tw"><table>
      <thead><tr>
        <th>${esc(p.x)}</th>
        <th class="r">${esc(colLabel)}</th>
        ${hasSecond ? `<th class="r">${esc(AN[p.fn2 || p.fn] + ' of ' + p.m2)}</th>` : ''}
        ${showShare ? '<th class="r">Share</th>' : ''}
      </tr></thead>
      <tbody>
        ${d
          .map(
            (o) => `<tr>
            <td>${esc(tm ? formatBucketLabel(o.k, gran) : o.k)}</td>
            <td class="r">${esc(formatChartValue(D, o.v, p, false))}</td>
            ${hasSecond ? `<td class="r">${esc(formatChartValue(D, o.v2, p, true))}</td>` : ''}
            ${showShare ? `<td class="r">${total ? ((o.v / total) * 100).toFixed(1) : 0}%</td>` : ''}
          </tr>`
          )
          .join('')}
      </tbody>
    </table></div>`;
  }

  function renderChartBody(el, D, p, rows, chartRegistry, callbacks = {}) {
    if (!D.keys.includes(p.x) || (p.fn !== 'count' && !D.keys.includes(p.m))) {
      el.innerHTML = '<div class="nd">These columns are not in the loaded dataset.</div>';
      return null;
    }
    const d = aggregateChart(D, rows, p);
    if (!d.length) {
      el.innerHTML = '<div class="nd">No data matches the current filters.</div>';
      return d;
    }
    if (p.type === 'table') {
      el.innerHTML = renderSummaryTable(D, p, rows, d);
      return d;
    }
    el.innerHTML = '<div class="cv"><canvas></canvas></div>';
    const cv = el.querySelector('canvas');
    const chart = drawChart(cv, D, p, rows, callbacks, d);
    if (chartRegistry) chartRegistry.push(chart);
    return d;
  }

  function csvEscape(v) {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportChartPNG(panelEl, title) {
    const cv = panelEl && panelEl.querySelector('canvas');
    if (!cv) {
      DA.ui.toast('Tables cannot be exported as PNG. Use CSV export instead.');
      return;
    }
    const url = cv.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'chart').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    DA.ui.toast('Chart PNG exported');
  }

  function exportChartCSV(D, p, rows) {
    const d = aggregateChart(D, rows, p);
    const tm = p.x === D.cols.date;
    const gran = p.gran || 'month';
    const hasSecond = p.m2 && p.fn !== 'ratio';
    const headers = [p.x, p.fn === 'count' ? 'Count' : p.fn === 'ratio' ? `${p.m}/${p.m2}` : p.m];
    if (hasSecond) headers.push(p.m2);
    headers.push('Rows');

    const lines = [headers.map(csvEscape).join(',')];
    d.forEach((o) => {
      const row = [tm ? formatBucketLabel(o.k, gran) : o.k, o.v];
      if (hasSecond) row.push(o.v2);
      row.push(o.count);
      lines.push(row.map(csvEscape).join(','));
    });

    const fname = (panelTitle(p) || 'chart').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() + '.csv';
    DA.ui.downloadText(lines.join('\r\n'), fname, 'text/csv;charset=utf-8');
    DA.ui.toast('Chart CSV exported');
  }

  function exportRowsCSV(D, rows, filename) {
    const keys = D.keys;
    const lines = [keys.map(csvEscape).join(',')];
    rows.forEach((r) => {
      lines.push(keys.map((k) => csvEscape(r[k])).join(','));
    });
    DA.ui.downloadText(lines.join('\r\n'), filename || 'data-export.csv', 'text/csv;charset=utf-8');
    DA.ui.toast(`Exported ${rows.length.toLocaleString()} rows to CSV`);
  }

  function generateRecommendations(D) {
    const c = D.cols;
    const m = c.num.slice().sort((a, b) => DA.prof.pri(b) - DA.prof.pri(a));
    const a = m[0] || '';
    const b = m[1] || '';
    const hasNum = m.length > 0;
    const R = [];
    const cats = c.cat.map((k) => [k, D.u[k] || 0]).sort((x, y) => x[1] - y[1]);
    const low = cats.filter((x) => x[1] <= 8);
    const hi = cats.filter((x) => x[1] > 8);

    const mk = (type, x, mm, w, title, why, extra = {}) => ({
      id: `${type}|${x}|${mm || 'count'}|${extra.stackBy || ''}`,
      type,
      x,
      m: mm,
      fn: !hasNum ? 'count' : DA.prof.isRatioPct(mm, D) ? 'avg' : 'sum',
      gran: 'month',
      w,
      sort: 'desc',
      top: type === 'hbar' || type === 'table' ? 10 : 0,
      title,
      why,
      ...extra,
    });

    if (c.date) {
      R.push(
        mk(
          'line',
          c.date,
          a,
          8,
          hasNum ? `${a} by month` : 'Records by month',
          hasNum
            ? `Shows how ${a} moves over time so trends and seasonality stand out.`
            : 'Tracks record volume over time so trends stand out.'
        )
      );
    }
    if (low[0]) {
      R.push(
        mk(
          'doughnut',
          low[0][0],
          a,
          4,
          hasNum ? `${a} share by ${low[0][0]}` : `Share by ${low[0][0]}`,
          `Shows how much each ${low[0][0]} group contributes to the total.`
        )
      );
    }
    if (low.length >= 2) {
      R.push(
        mk(
          'stacked',
          low[1][0],
          a,
          6,
          hasNum ? `${a} by ${low[1][0]} and ${low[0][0]}` : `Records by ${low[1][0]} and ${low[0][0]}`,
          `Breaks down ${low[1][0]} performance across ${low[0][0]} segments.`,
          { stackBy: low[0][0] }
        )
      );
    } else if (low[0]) {
      R.push(
        mk(
          'bar',
          low[0][0],
          a,
          6,
          hasNum ? `${a} by ${low[0][0]}` : `Records by ${low[0][0]}`,
          `Compares ${low[0][0]} groups side by side.`
        )
      );
    }
    if (hi[0]) {
      R.push(
        mk(
          'hbar',
          hi[0][0],
          a,
          6,
          hasNum ? `Top ${hi[0][0]} by ${a}` : `Top ${hi[0][0]} by count`,
          `Ranks the ten biggest contributors in ${hi[0][0]}.`
        )
      );
    }
    const t = hi[0] || low[0];
    if (hasNum && b && t) {
      R.push(
        mk(
          'bar',
          t[0],
          b,
          6,
          `${b} by ${t[0]}`,
          `Checks whether ${b} follows the same pattern as ${a}.`
        )
      );
    }
    if (t) {
      R.push(
        mk(
          'table',
          t[0],
          a,
          12,
          `${t[0]} summary`,
          `Exact figures behind the charts, with each group’s share of the total.`
        )
      );
    }
    return R;
  }

  DA.charts = {
    PAL,
    TN,
    AN,
    GRAN,
    bucketDate,
    formatBucketLabel,
    panelTitle,
    aggregateChart,
    formatChartValue,
    getMatchingRowsForBucket,
    explainChart,
    renderChartBody,
    exportChartPNG,
    exportChartCSV,
    exportRowsCSV,
    generateRecommendations,
  };
})(typeof window !== 'undefined' ? window : globalThis);

