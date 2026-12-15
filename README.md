# Data Analyzer

Upload a CSV or Excel spreadsheet and get useful business insights and a shareable dashboard in five minutes. Built for small teams and students who want answers from spreadsheet data without learning a complex BI tool.

## Run it
Open `index.html` in a browser. No build step or server is needed.
It loads Chart.js 4.4.1, PapaParse 5.4.1, and SheetJS 0.18.5 from cdnjs, so you need internet the first time.

To run the logic test suite (requires Node.js):
```
node tests.js
```

## Files
- `index.html` - page structure, library imports, and module scripts
- `style.css` - design tokens (light and dark), responsive grid, print/PDF styles
- `ui.js` - DOM helpers, theme toggle, modal dialogs, toast notifications, file download helpers
- `data-import.js` - CSV/TSV/Excel ingestion, robust numeric/currency/percentage/European parsing, DMY/MDY date parsing, and Import Preview
- `data-profile.js` - number/currency/percent formatting, column profiling, IQR outliers, KPI & YoY/MoM calculations, calculated columns formula engine
- `data-cleaning.js` - duplicate/label proposals, type conversion, missing-value strategies, outlier review/capping, date/currency standardization, split/combine/rename/remove columns, row/cell editing, undo & version history
- `commands.js` - interactive command bar parser for plain-English add/remove/filter/explain requests
- `storage.js` - IndexedDB dataset storage separated from dashboard definitions, JSON dashboard export/import, and shareable URL hash links
- `charts.js` - Chart.js visualizations (line, bar, stacked bar, ranked bar, doughnut, summary table), day/week/month/quarter/year grouping, multi-measure & ratio aggregations, conditional colors, data labels, chart-level filters, plain-English chart explanations, PNG/CSV export
- `dashboard.js` - Import Preview, Executive overview with dataset summary & chart explanations, Data table spreadsheet editor, drill-down modal, Recommendations, Chart builder, Data quality workspace, and Saved dashboards views
- `app.js` - application state, filters, sample dataset generator, and event wiring
- `tests.js` - unit tests for parsing, import preview, calculations, cleaning, and chart aggregation

## Key capabilities
- **Reliable parsing & Import Preview**: supports `$1,234.50`, `1,234`, `(250.00)` negatives, `15%` percentages, and European `1.234,50` formatting. Previews the first 20 rows, detected types, missing/invalid cells, duplicate/empty column names, confirmed row count, and DMY vs MDY date selection before analysis.
- **Data quality & calculated columns**: approve/reject cleaning proposals, convert types, handle missing values (remove, replace, keep), inspect/cap/remove outliers, standardize dates and currencies, split/combine/rename/remove columns, and create calculated columns (e.g. Profit Margin, Unit Price). Every step tracks rows and values affected with full undo.
- **Interactive dashboards & exports**: click charts to filter, double-click or click 🔍 to drill down into rows, drag panels to reorder, group dates by day/week/month/quarter/year, build stacked or multi-measure charts, and export PNG, CSV, PDF (via print), JSON dashboard files, or shareable links.
- **Local persistence**: raw datasets are stored in browser IndexedDB separately from dashboard definitions (up to 25 MB per uploaded spreadsheet).

## Privacy note
Datasets and saved dashboards stay locally in your browser's IndexedDB. Do not save sensitive data on a shared computer.

## Future roadmap
Multiple datasets and joins, user accounts with cloud storage for cross-device access, and an AI analyst for natural-language questions after the underlying numbers are verified.
