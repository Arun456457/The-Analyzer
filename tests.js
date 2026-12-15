'use strict';

const assert = require('assert');
require('./ui.js');
require('./data-import.js');
require('./data-profile.js');
require('./data-cleaning.js');
require('./commands.js');
require('./charts.js');

const { imp, prof, clean, charts, cmd } = global.DA;

function runTests() {
  // 1. Numeric parsing tests
  assert.strictEqual(imp.parseNumber('$1,234.50').value, 1234.5);
  assert.strictEqual(imp.parseNumber('$1,234.50').isCurrency, true);
  assert.strictEqual(imp.parseNumber('1,234').value, 1234);
  assert.strictEqual(imp.parseNumber('(250.00)').value, -250);
  assert.strictEqual(imp.parseNumber('($1,234.50)').value, -1234.5);
  assert.strictEqual(imp.parseNumber('15%').value, 0.15);
  assert.strictEqual(imp.parseNumber('15%').isPercent, true);
  assert.strictEqual(imp.parseNumber('1.234,50').value, 1234.5);
  assert.strictEqual(imp.parseNumber('1.234.567,89').value, 1234567.89);
  assert.strictEqual(imp.parseNumber('12,50', 'eu').value, 12.5);
  assert.strictEqual(imp.parseNumber('N/A').empty, true);
  assert.strictEqual(imp.parseNumber('not-a-num').ok, false);

  // 2. Date parsing tests (DMY vs MDY)
  assert.strictEqual(imp.parseDate('01/02/2024', 'DMY').iso, '2024-02-01');
  assert.strictEqual(imp.parseDate('01/02/2024', 'MDY').iso, '2024-01-02');
  assert.strictEqual(imp.parseDate('2024-03-15', 'MDY').iso, '2024-03-15');
  assert.strictEqual(imp.parseDate('02/30/2024', 'MDY').ok, false);

  // 3. Header normalization (duplicates and empty headers)
  const hdr = imp.normalizeHeaders(['Sales', '', 'Sales', 'Region']);
  assert.deepStrictEqual(hdr.headers, ['Sales', 'Column 2', 'Sales (2)', 'Region']);
  assert.strictEqual(hdr.issues.length, 2);

  // 4. Import preview + commit
  const sheet = {
    name: 'Sheet1',
    rawHeaders: ['Order Date', 'Region', 'Sales', 'Profit', 'Margin'],
    rawRows: [
      ['01/02/2024', 'North', '$1,234.50', '300.00', '24.3%'],
      ['15/02/2024', 'South', '€2.000,00', '(150.00)', '-7.5%'],
      ['bad-date', 'East', 'bad-num', '', '10%'],
    ],
    emptyRowsSkipped: 0,
  };
  const pv = imp.buildImportPreview([sheet], 'test.csv', { dateOrder: 'DMY', numFmt: 'auto' });
  assert.strictEqual(pv.confirmedRowCount, 3);
  assert.strictEqual(pv.previewRows.length, 3);
  assert.strictEqual(pv.columns[0].effectiveType, 'date');
  assert.strictEqual(pv.columns[0].invalidCount, 1);
  assert.strictEqual(pv.columns[4].effectiveType, 'percent');

  const D = imp.commitImport(pv);
  assert.strictEqual(D.rows[0].Sales, 1234.5);
  assert.strictEqual(D.rows[1].Profit, -150);
  assert.strictEqual(D.rows[0].Margin, 0.243);
  assert.strictEqual(D.rows[0].__iso, '2024-02-01');

  // 5. Calculated column formula test
  const computed = prof.applyCalculatedColumn(D, {
    name: 'Calc Margin',
    expr: '[Profit] / [Sales]',
    format: 'percent',
  });
  assert.strictEqual(computed, 2);
  assert.ok(Math.abs(D.rows[0]['Calc Margin'] - 300 / 1234.5) < 1e-6);

  // 6. Cleaning operations + exact row/value counts + undo
  const missRes = clean.handleMissingValues(D, 'Profit', 'zero');
  assert.strictEqual(missRes.rowsAffected, 1);
  assert.strictEqual(D.rows[2].Profit, 0);
  assert.strictEqual(clean.undo(D), true);
  assert.strictEqual(D.rows[2].Profit, null);

  // 7. Split and combine columns
  const combRes = clean.combineColumns(D, 'Region', 'Order Date', ' | ', 'RegionDate');
  assert.strictEqual(combRes.rowsAffected, 3);
  assert.strictEqual(D.rows[0].RegionDate, 'North | 01/02/2024');
  const splitRes = clean.splitColumn(D, 'RegionDate', ' | ', 'RPart', 'DPart');
  assert.strictEqual(splitRes.rowsAffected, 3);
  assert.strictEqual(D.rows[0].RPart, 'North');

  // 8. Chart date grouping (quarter & year) and ratio measure
  const aggQ = charts.aggregateChart(D, D.rows, {
    type: 'bar',
    x: 'Order Date',
    gran: 'quarter',
    m: 'Profit',
    m2: 'Sales',
    fn: 'ratio',
  });
  assert.strictEqual(aggQ.length, 1);
  assert.strictEqual(aggQ[0].k, '2024-Q1');

  // 9. Dataset explanation & Chart explanation
  const dsExp = prof.explainDataset(D, D.rows);
  assert.ok(dsExp.overview.includes('test.csv'));
  assert.ok(dsExp.bullets.length >= 3);
  const chExp = charts.explainChart(D, { type: 'bar', x: 'Region', m: 'Sales', fn: 'sum' }, [
    { k: 'North', v: 1234.5, count: 1 },
    { k: 'South', v: 2000, count: 1 },
  ]);
  assert.ok(chExp.whyChosen.includes('Bar chart'));
  assert.ok(chExp.insight.includes('South'));

  // 10. Text-only dataset (0 numeric columns) opens cleanly & recommends count charts
  const textSheet = {
    name: 'Contacts',
    rawHeaders: ['Name', 'Department', 'City'],
    rawRows: [
      ['Alice', 'Sales', 'NYC'],
      ['Bob', 'Engineering', 'SF'],
    ],
    emptyRowsSkipped: 0,
  };
  const textPv = imp.buildImportPreview([textSheet], 'contacts.xlsx');
  const textD = imp.commitImport(textPv);
  assert.strictEqual(textD.cols.num.length, 0);
  const textRecs = charts.generateRecommendations(textD);
  assert.ok(textRecs.length >= 1);
  assert.strictEqual(textRecs[0].fn, 'count');

  // 11. Interactive row & cell editing + removeRowsWhere + addBlankColumn
  clean.addRow(D, { 'Order Date': '2024-04-01', Region: 'West', Sales: '500', Profit: '100', Margin: '20%' });
  assert.strictEqual(D.rows.length, 4);
  clean.updateCell(D, 3, 'Region', 'Central');
  assert.strictEqual(D.rows[3].Region, 'Central');
  clean.addBlankColumn(D, 'Status', 'Open', 'category');
  assert.strictEqual(D.rows[0].Status, 'Open');
  clean.removeRowsWhere(D, 'Region', '=', 'Central');
  assert.strictEqual(D.rows.length, 3);

  // 12. Command interpreter
  const fakeState = { D, P: [], F: { from: '', to: '', c: {}, q: '' }, V: 'dash' };
  let cmdRes = cmd.execute('add bar chart of Sales by Region', fakeState);
  assert.strictEqual(cmdRes.ok, true);
  assert.strictEqual(fakeState.P.length, 1);
  cmdRes = cmd.execute('remove chart 1', fakeState);
  assert.strictEqual(cmdRes.ok, true);
  assert.strictEqual(fakeState.P.length, 0);
  cmdRes = cmd.execute('remove column Status', fakeState);
  assert.strictEqual(cmdRes.ok, true);
  assert.ok(!D.keys.includes('Status'));
  cmdRes = cmd.execute('undo', fakeState);
  assert.strictEqual(cmdRes.ok, true);
  assert.ok(D.keys.includes('Status'));

  console.log('All 12 test suites passed successfully.');
}

runTests();

