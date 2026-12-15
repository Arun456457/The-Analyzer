(function (global) {
  'use strict';

  const DA = (global.DA = global.DA || {});

  const DB_NAME = 'DataAnalyzerDB';
  const DB_VERSION = 1;
  const LEGACY_LS_KEY = 'da:saves';

  let dbPromise = null;

  function openDB() {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is not available in this environment.'));
    }
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('datasets')) {
          db.createObjectStore('datasets', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('dashboards')) {
          db.createObjectStore('dashboards', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
    });
    return dbPromise;
  }

  function idbReq(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed.'));
    });
  }

  function serializeDataset(D) {
    if (!D) return null;
    return {
      id: D.id,
      name: D.name,
      savedAt: Date.now(),
      rowCount: D.rows.length,
      colCount: D.keys.length,
      rows: D.rows,
      cols: D.cols,
      keys: D.keys,
      u: D.u,
      min: D.min,
      max: D.max,
      meta: D.meta || {},
      calcCols: D.calcCols || [],
    };
  }

  function hydrateDataset(raw) {
    if (!raw) return null;
    const D = {
      id: raw.id || 'ds_' + Date.now(),
      name: raw.name,
      rows: raw.rows || [],
      cols: raw.cols,
      keys: raw.keys || [],
      u: raw.u || {},
      min: raw.min || '',
      max: raw.max || '',
      meta: raw.meta || {},
      calcCols: raw.calcCols || [],
      vers: [],
      rej: new Set(),
    };
    if (DA.clean && DA.clean.rebuildColumnIndex) {
      DA.clean.rebuildColumnIndex(D);
    }
    D.vers = [
      {
        n: 'Restored from saved dataset',
        rowsAffected: D.rows.length,
        valuesAffected: 0,
        rows: D.rows.map((r) => ({ ...r })),
        keys: D.keys.slice(),
        cols: JSON.parse(JSON.stringify(D.cols)),
        meta: JSON.parse(JSON.stringify(D.meta)),
      },
    ];
    return D;
  }

  async function migrateLegacyLocalStorage() {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(LEGACY_LS_KEY);
    if (!raw) return;
    let legacy;
    try {
      legacy = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (!Array.isArray(legacy) || !legacy.length) {
      localStorage.removeItem(LEGACY_LS_KEY);
      return;
    }

    const db = await openDB();
    for (let i = 0; i < legacy.length; i++) {
      const s = legacy[i];
      let datasetId = null;
      if (s.d && Array.isArray(s.d.rows)) {
        datasetId = 'ds_mig_' + Date.now() + '_' + i;
        const dsObj = serializeDataset({ ...s.d, id: datasetId });
        const tx = db.transaction('datasets', 'readwrite');
        await idbReq(tx.objectStore('datasets').put(dsObj));
      }
      const dashObj = {
        id: 'dash_mig_' + Date.now() + '_' + i,
        name: s.n || 'Migrated dashboard',
        savedAt: Date.now() - i * 1000,
        updatedAt: Date.now() - i * 1000,
        datasetId,
        datasetName: s.d ? s.d.name : '',
        rowCount: s.d && s.d.rows ? s.d.rows.length : 0,
        panels: s.p || [],
        filters: s.f || { from: '', to: '', c: {}, q: '' },
        calcCols: (s.d && s.d.calcCols) || [],
      };
      const tx2 = db.transaction('dashboards', 'readwrite');
      await idbReq(tx2.objectStore('dashboards').put(dashObj));
    }
    localStorage.removeItem(LEGACY_LS_KEY);
  }

  async function saveDashboard({ name, dataset, panels, filters }) {
    const db = await openDB();
    await migrateLegacyLocalStorage();

    const cleanName = String(name || 'Untitled').trim() || 'Untitled';
    const existingList = await listDashboards();
    const existing = existingList.find((d) => d.name === cleanName);

    let datasetId = null;
    if (dataset) {
      datasetId = dataset.id || 'ds_' + Date.now();
      dataset.id = datasetId;
      const dsRecord = serializeDataset(dataset);
      const txDs = db.transaction('datasets', 'readwrite');
      await idbReq(txDs.objectStore('datasets').put(dsRecord));
    }

    const now = Date.now();
    const dashRecord = {
      id: existing ? existing.id : 'dash_' + now + '_' + Math.random().toString(36).slice(2, 6),
      name: cleanName,
      savedAt: existing ? existing.savedAt : now,
      updatedAt: now,
      datasetId,
      datasetName: dataset ? dataset.name : existing ? existing.datasetName : '',
      rowCount: dataset ? dataset.rows.length : existing ? existing.rowCount : 0,
      panels: JSON.parse(JSON.stringify(panels || [])),
      filters: JSON.parse(JSON.stringify(filters || { from: '', to: '', c: {}, q: '' })),
      calcCols: JSON.parse(JSON.stringify((dataset && dataset.calcCols) || [])),
    };

    const txDash = db.transaction('dashboards', 'readwrite');
    await idbReq(txDash.objectStore('dashboards').put(dashRecord));
    return dashRecord;
  }

  async function listDashboards() {
    const db = await openDB();
    await migrateLegacyLocalStorage();
    const tx = db.transaction('dashboards', 'readonly');
    const items = await idbReq(tx.objectStore('dashboards').getAll());
    return (items || []).sort((a, b) => (b.updatedAt || b.savedAt || 0) - (a.updatedAt || a.savedAt || 0));
  }

  async function openDashboard(id) {
    const db = await openDB();
    const txDash = db.transaction('dashboards', 'readonly');
    const dash = await idbReq(txDash.objectStore('dashboards').get(id));
    if (!dash) throw new Error('Saved dashboard not found.');
    let dataset = null;
    if (dash.datasetId) {
      const txDs = db.transaction('datasets', 'readonly');
      const rawDs = await idbReq(txDs.objectStore('datasets').get(dash.datasetId));
      if (rawDs) dataset = hydrateDataset(rawDs);
    }
    return { dashboard: dash, dataset };
  }

  async function deleteDashboard(id) {
    const db = await openDB();
    const txDash = db.transaction('dashboards', 'readonly');
    const dash = await idbReq(txDash.objectStore('dashboards').get(id));
    if (!dash) return;

    const txDel = db.transaction('dashboards', 'readwrite');
    await idbReq(txDel.objectStore('dashboards').delete(id));

    // Only delete dataset if no other dashboard references it
    if (dash.datasetId) {
      const remaining = await listDashboards();
      if (!remaining.some((d) => d.datasetId === dash.datasetId)) {
        const txDelDs = db.transaction('datasets', 'readwrite');
        await idbReq(txDelDs.objectStore('datasets').delete(dash.datasetId));
      }
    }
  }

  async function buildExportPayload(dashRecord, includeDataset = false) {
    let datasetPayload = null;
    if (includeDataset && dashRecord.datasetId) {
      const db = await openDB();
      const tx = db.transaction('datasets', 'readonly');
      const ds = await idbReq(tx.objectStore('datasets').get(dashRecord.datasetId));
      if (ds) datasetPayload = ds;
    }
    return {
      format: 'data-analyzer-dashboard',
      version: 2,
      exportedAt: new Date().toISOString(),
      dashboard: {
        name: dashRecord.name,
        datasetName: dashRecord.datasetName,
        panels: dashRecord.panels,
        filters: dashRecord.filters,
        calcCols: dashRecord.calcCols || [],
      },
      dataset: datasetPayload,
    };
  }

  function exportActiveDashboardJSON(D, P, F, name, includeDataset) {
    const payload = {
      format: 'data-analyzer-dashboard',
      version: 2,
      exportedAt: new Date().toISOString(),
      dashboard: {
        name: name || (D ? D.name.replace(/\.\w+$/, '') + ' dashboard' : 'Dashboard'),
        datasetName: D ? D.name : '',
        panels: P,
        filters: F,
        calcCols: D ? D.calcCols || [] : [],
      },
      dataset: includeDataset && D ? serializeDataset(D) : null,
    };
    const safeName = (payload.dashboard.name || 'dashboard').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase();
    DA.ui.downloadText(JSON.stringify(payload, null, 2), `${safeName}.json`, 'application/json;charset=utf-8');
  }

  function readDashboardFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const obj = JSON.parse(e.target.result);
          if (!obj || obj.format !== 'data-analyzer-dashboard' || !obj.dashboard) {
            return reject(new Error('Invalid dashboard file. Export a dashboard JSON file from Data Analyzer first.'));
          }
          const dataset = obj.dataset ? hydrateDataset(obj.dataset) : null;
          resolve({
            dashboard: obj.dashboard,
            dataset,
          });
        } catch (err) {
          reject(new Error('Could not parse dashboard file: ' + err.message));
        }
      };
      reader.onerror = () => reject(new Error('Could not read dashboard file.'));
      reader.readAsText(file);
    });
  }

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(b64) {
    const pad = b64.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function encodeShareLink(D, P, F) {
    const payload = {
      v: 2,
      dn: D ? D.name : '',
      isSample: !!(D && D.name && D.name.includes('Sample retail orders')),
      p: P,
      f: F,
      cc: (D && D.calcCols) || [],
    };
    const encoded = toBase64Url(JSON.stringify(payload));
    const base =
      typeof window !== 'undefined' && window.location
        ? window.location.href.split('#')[0]
        : 'index.html';
    return `${base}#share=${encoded}`;
  }

  function decodeShareLink(hashStr) {
    if (!hashStr || !hashStr.startsWith('#share=')) return null;
    try {
      const json = fromBase64Url(hashStr.slice('#share='.length));
      const obj = JSON.parse(json);
      if (!obj || !Array.isArray(obj.p)) return null;
      return obj;
    } catch (_) {
      return null;
    }
  }

  DA.store = {
    openDB,
    saveDashboard,
    listDashboards,
    openDashboard,
    deleteDashboard,
    buildExportPayload,
    exportActiveDashboardJSON,
    readDashboardFile,
    encodeShareLink,
    decodeShareLink,
  };
})(typeof window !== 'undefined' ? window : globalThis);

