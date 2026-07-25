const express = require('express');
const cors = require('cors');
const pool = require('./db');
const { seed } = require('./seed');

const app = express();
const PORT = process.env.BACKEND_PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// ==================== HELPER ====================

function buildWhere(params, allowedFilters) {
  const conditions = [];
  const values = [];
  let idx = 1;
  for (const { field, col } of allowedFilters) {
    const val = params[field];
    if (val) {
      const items = val.split(',').map(v => v.trim()).filter(Boolean);
      if (items.length === 1) {
        conditions.push(`${col} = $${idx++}`);
        values.push(items[0]);
      } else if (items.length > 1) {
        const ph = items.map((_, i) => `$${idx + i}`);
        idx += items.length;
        conditions.push(`${col} IN (${ph.join(',')})`);
        values.push(...items);
      }
    }
  }
  return { where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '', values };
}

// ==================== GRACO ====================

const GRACO_FILTERS = [
  { field: 'mes', col: 'EXTRACT(MONTH FROM d.fecha)::int' },
  { field: 'empresa', col: 'cl.nombre' },
  { field: 'proveedor', col: 'pr.nombre' },
  { field: 'procedencia', col: 'p.nombre' },
  { field: 'producto', col: 'prod.nombre' },
  { field: 'aduana', col: 'a.nombre' },
];

const MESES = [
  { value: '1', label: 'Enero' },
  { value: '2', label: 'Febrero' },
  { value: '3', label: 'Marzo' },
  { value: '4', label: 'Abril' },
  { value: '5', label: 'Mayo' },
  { value: '6', label: 'Junio' },
  { value: '7', label: 'Julio' },
];

app.get('/api/graco/filters', async (req, res) => {
  try {
    const fdefs = [
      { key: 'mes', query: 'SELECT DISTINCT EXTRACT(MONTH FROM fecha)::int as mes FROM detalles WHERE fecha IS NOT NULL ORDER BY mes' },
      { key: 'empresa', query: 'SELECT nombre FROM clientes ORDER BY nombre' },
      { key: 'proveedor', query: 'SELECT nombre FROM proveedores ORDER BY nombre' },
      { key: 'procedencia', query: 'SELECT nombre FROM paises ORDER BY nombre' },
      { key: 'producto', query: 'SELECT nombre FROM productos ORDER BY nombre' },
      { key: 'aduana', query: 'SELECT nombre FROM aduanas ORDER BY nombre' },
    ];
    const result = {};
    for (const { key, query } of fdefs) {
      const { rows } = await pool.query(query);
      if (key === 'mes') {
        result[key] = rows.map(r => {
          const m = MESES.find(x => x.value === String(r.mes));
          return m ? m.label : null;
        }).filter(Boolean);
      } else {
        result[key] = rows.map(r => r.nombre);
      }
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/graco/data', async (req, res) => {
  try {
    // Convert mes names to numbers for SQL
    if (req.query.mes) {
      const mesMap = { 'Enero': '1', 'Febrero': '2', 'Marzo': '3', 'Abril': '4', 'Mayo': '5', 'Junio': '6', 'Julio': '7' };
      req.query.mes = req.query.mes.split(',').map(m => mesMap[m.trim()] || m.trim()).join(',');
    }
    const { where, values } = buildWhere(req.query, GRACO_FILTERS);

    const FROM = `FROM detalles d
      LEFT JOIN clientes cl ON cl.id = d.cliente_id
      LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
      LEFT JOIN productos prod ON prod.id = d.producto_id
      LEFT JOIN aduanas a ON a.id = d.aduana_id
      LEFT JOIN paises p ON p.id = d.pais_procedencia_id`;

    const kpiQuery = `SELECT
      COUNT(*)::int as num_operaciones,
      COUNT(DISTINCT cl.id)::int as importadores_activos,
      ROUND(COALESCE(AVG(NULLIF(d.us_precio_marcador, 0)),0)::numeric, 2) as precio_marcador,
      ROUND(COALESCE(AVG(NULLIF(d.us_unitario, 0)),0)::numeric, 2) as precio_pond,
      ROUND(COALESCE(SUM(d.cantidad),0)::numeric, 2) as volumen_total,
      ROUND(COALESCE(AVG(NULLIF(d.tarifa_flete, 0)),0)::numeric, 2) as tarifa_flete_prom
    ${FROM} ${where}`;

    const [kpi, pe, ve, sp, vp, ft, pem] = await Promise.all([
      pool.query(kpiQuery, values),
      pool.query(`SELECT cl.nombre as label, ROUND(AVG(NULLIF(d.us_unitario,0))::numeric, 2) as valor ${FROM} ${where} AND cl.nombre IS NOT NULL GROUP BY cl.nombre ORDER BY valor DESC LIMIT 7`, values),
      pool.query(`SELECT cl.nombre as label, ROUND(SUM(d.cantidad)::numeric, 2) as valor ${FROM} ${where} AND cl.nombre IS NOT NULL GROUP BY cl.nombre ORDER BY valor DESC LIMIT 7`, values),
      pool.query(`SELECT pr.nombre as label, ROUND(SUM(d.cantidad)::numeric, 2) as valor ${FROM} ${where} AND pr.nombre IS NOT NULL GROUP BY pr.nombre ORDER BY valor DESC LIMIT 7`, values),
      pool.query(`SELECT p.nombre as label, ROUND(SUM(d.cantidad)::numeric, 2) as valor ${FROM} ${where} AND p.nombre IS NOT NULL GROUP BY p.nombre ORDER BY valor DESC`, values),
      pool.query(`SELECT d.tramo_flete as label, ROUND(AVG(NULLIF(d.tarifa_flete,0))::numeric, 2) as valor ${FROM} ${where} AND d.tramo_flete IS NOT NULL AND d.tramo_flete != '' GROUP BY d.tramo_flete ORDER BY valor DESC LIMIT 7`, values),
      pool.query(`SELECT cl.nombre as empresa, EXTRACT(MONTH FROM d.fecha)::int as mes, ROUND(AVG(NULLIF(d.us_unitario,0))::numeric, 2) as valor ${FROM} ${where} AND cl.nombre IS NOT NULL GROUP BY cl.nombre, mes ORDER BY cl.nombre, mes`, values),
    ]);

    function toObj(rows) {
      const obj = {};
      rows.forEach(r => { if (r.valor !== null) obj[r.label] = parseFloat(r.valor); });
      return obj;
    }

    res.json({
      kpis: kpi.rows[0],
      precio_empresa: toObj(pe.rows),
      vol_empresa: toObj(ve.rows),
      share_proveedor: toObj(sp.rows),
      vol_procedencia: toObj(vp.rows),
      flete_tramo: toObj(ft.rows),
      precio_empresa_mes: pem.rows,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==================== FUTURA ====================

const FUTURA_FILTERS = [
  { field: 'mes', col: 'EXTRACT(MONTH FROM d.fecha)::int' },
  { field: 'importador', col: 'cl.nombre' },
  { field: 'proveedor', col: 'pr.nombre' },
  { field: 'pais_origen', col: 'p.nombre' },
  { field: 'producto', col: 'prod.nombre' },
  { field: 'aduana', col: 'a.nombre' },
];

app.get('/api/futura/filters', async (req, res) => {
  try {
    const fdefs = [
      { key: 'mes', query: 'SELECT DISTINCT EXTRACT(MONTH FROM fecha)::int as mes FROM detalles WHERE fecha IS NOT NULL ORDER BY mes' },
      { key: 'importador', query: 'SELECT nombre FROM clientes ORDER BY nombre' },
      { key: 'proveedor', query: 'SELECT nombre FROM proveedores ORDER BY nombre' },
      { key: 'pais_origen', query: 'SELECT nombre FROM paises ORDER BY nombre' },
      { key: 'producto', query: 'SELECT nombre FROM productos ORDER BY nombre' },
      { key: 'aduana', query: 'SELECT nombre FROM aduanas ORDER BY nombre' },
    ];
    const result = {};
    for (const { key, query } of fdefs) {
      const { rows } = await pool.query(query);
      if (key === 'mes') {
        result[key] = rows.map(r => {
          const m = MESES.find(x => x.value === String(r.mes));
          return m ? m.label : null;
        }).filter(Boolean);
      } else {
        result[key] = rows.map(r => r.nombre);
      }
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/futura/data', async (req, res) => {
  try {
    // Convert mes names to numbers for SQL
    if (req.query.mes) {
      const mesMap = { 'Enero': '1', 'Febrero': '2', 'Marzo': '3', 'Abril': '4', 'Mayo': '5', 'Junio': '6', 'Julio': '7' };
      req.query.mes = req.query.mes.split(',').map(m => mesMap[m.trim()] || m.trim()).join(',');
    }
    const { where, values } = buildWhere(req.query, FUTURA_FILTERS);

    const FROM = `FROM detalles d
      LEFT JOIN clientes cl ON cl.id = d.cliente_id
      LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
      LEFT JOIN productos prod ON prod.id = d.producto_id
      LEFT JOIN aduanas a ON a.id = d.aduana_id
      LEFT JOIN paises p ON p.id = d.pais_procedencia_id
      LEFT JOIN incoterms inc ON inc.id = d.incoterm_id
      LEFT JOIN transportes t ON t.id = d.transporte_id`;

    const kpiQuery = `SELECT
      COUNT(*)::int as total_operaciones,
      ROUND(COALESCE(SUM(NULLIF(d.us_unitario, 0) * d.cantidad),0)::numeric, 2) as total_cif,
      ROUND(COALESCE(SUM(NULLIF(d.us_unitario, 0) * d.cantidad * 0.93),0)::numeric, 2) as total_fob,
      ROUND(COALESCE(SUM(d.cantidad),0)::numeric, 2) as volumen_total,
      COUNT(DISTINCT cl.id)::int as importadores,
      COUNT(DISTINCT p.id)::int as paises_origen
    ${FROM} ${where}`;

    const [kpi, mo, cp, ci, vi, pi] = await Promise.all([
      pool.query(kpiQuery, values),
      pool.query(`SELECT cl.nombre as importador, EXTRACT(MONTH FROM d.fecha)::int as mes, COUNT(*)::int as ops ${FROM} ${where} GROUP BY cl.nombre, mes ORDER BY ops DESC`, values),
      pool.query(`SELECT p.nombre as label, ROUND(SUM(NULLIF(d.us_unitario,0) * d.cantidad)::numeric, 2) as valor ${FROM} ${where} AND p.nombre IS NOT NULL GROUP BY p.nombre ORDER BY valor DESC`, values),
      pool.query(`SELECT cl.nombre as label, ROUND(SUM(NULLIF(d.us_unitario,0) * d.cantidad)::numeric, 2) as valor ${FROM} ${where} AND cl.nombre IS NOT NULL GROUP BY cl.nombre ORDER BY valor DESC LIMIT 7`, values),
      pool.query(`SELECT cl.nombre as label, ROUND(SUM(d.cantidad)::numeric, 2) as valor ${FROM} ${where} AND cl.nombre IS NOT NULL GROUP BY cl.nombre ORDER BY valor DESC LIMIT 7`, values),
      pool.query(`SELECT cl.nombre as label, ROUND(AVG(NULLIF(d.us_unitario,0))::numeric, 2) as valor ${FROM} ${where} AND cl.nombre IS NOT NULL GROUP BY cl.nombre ORDER BY valor DESC LIMIT 7`, values),
    ]);

    const monthlyByCompany = {};
    const MONTHS = ['ene','feb','mar','abr','may','jun'];
    mo.rows.forEach(r => {
      if (!monthlyByCompany[r.importador]) monthlyByCompany[r.importador] = { ene:0,feb:0,mar:0,abr:0,may:0,jun:0 };
      const mi = r.mes - 1;
      if (mi >= 0 && mi < 6) monthlyByCompany[r.importador][MONTHS[mi]] = parseInt(r.ops);
    });

    function toObj2(rows) {
      const obj = {};
      rows.forEach(r => { if (r.valor !== null) obj[r.label] = parseFloat(r.valor); });
      return obj;
    }

    res.json({
      kpis: kpi.rows[0],
      monthly_ops: monthlyByCompany,
      cif_pais: toObj2(cp.rows),
      cif_importador: toObj2(ci.rows),
      vol_importador: toObj2(vi.rows),
      precio_importador: toObj2(pi.rows),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ==================== IMPORT / EXPORT ====================
const multer = require('multer');
const XLSX = require('xlsx');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function clean(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseDate(serial) {
  if (!serial || serial < 1) return null;
  const d = new Date((serial - 25569) * 86400 * 1000);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

// GET /api/exportar — Excel con todas las hojas + dropdowns
app.get('/api/exportar', async (req, res) => {
  try {
    const wb = XLSX.utils.book_new();

    const tables = {
      clientes: 'SELECT nombre, nit FROM clientes ORDER BY nombre',
      proveedores: 'SELECT nombre FROM proveedores ORDER BY nombre',
      productos: 'SELECT nombre, nandina FROM productos ORDER BY nombre',
      aduanas: 'SELECT codigo, nombre, tipo, ciudad FROM aduanas ORDER BY codigo',
      paises: 'SELECT nombre, codigo_iso2 FROM paises ORDER BY nombre',
      incoterms: 'SELECT codigo, descripcion FROM incoterms ORDER BY codigo',
      transportes: 'SELECT nombre FROM transportes ORDER BY nombre',
    };

    for (const [name, query] of Object.entries(tables)) {
      const { rows } = await pool.query(query);
      const ws = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, ws, name);
    }

    // Details sheet with FK names
    const { rows: detalles } = await pool.query(`
      SELECT
        d.dim_dam as "DIM_DAM", cl.nombre as "Importador", cl.nit as "Importador_NIT",
        d.fecha as "Fecha", prod.nombre as "Producto", a.nombre as "Aduana",
        pr.nombre as "Proveedor", p.nombre as "Pais_Procedencia",
        d.us_unitario as "US_Unitario", d.us_precio_marcador as "US_Precio_Marcador",
        d.cantidad as "Cantidad_m3", inc.codigo as "Incoterm",
        t.nombre as "Transporte", d.tarifa_flete as "Tarifa_Flete_USD_m3",
        d.tramo_flete as "Tramo_Flete", d.crt as "CRT",
        d.modalidad_despacho as "Modalidad_Despacho", d.lugar_entrega as "Lugar_Entrega",
        d.uso as "Uso"
      FROM detalles d
      LEFT JOIN clientes cl ON cl.id = d.cliente_id
      LEFT JOIN proveedores pr ON pr.id = d.proveedor_id
      LEFT JOIN productos prod ON prod.id = d.producto_id
      LEFT JOIN aduanas a ON a.id = d.aduana_id
      LEFT JOIN paises p ON p.id = d.pais_procedencia_id
      LEFT JOIN incoterms inc ON inc.id = d.incoterm_id
      LEFT JOIN transportes t ON t.id = d.transporte_id
      ORDER BY d.dim_dam NULLS LAST, d.id
    `);
    const wsDe = XLSX.utils.json_to_sheet(detalles);
    XLSX.utils.book_append_sheet(wb, wsDe, 'detalles');

    // Data validation dropdowns in detalles sheet
    const deHeaders = Object.keys(detalles[0] || {});
    const dvMap = {
      'Importador': { sheet: 'clientes', col: 'A' },
      'Proveedor': { sheet: 'proveedores', col: 'A' },
      'Producto': { sheet: 'productos', col: 'A' },
      'Aduana': { sheet: 'aduanas', col: 'B' },
      'Pais_Procedencia': { sheet: 'paises', col: 'A' },
      'Incoterm': { sheet: 'incoterms', col: 'A' },
      'Transporte': { sheet: 'transportes', col: 'A' },
    };
    Object.entries(dvMap).forEach(([colName, ref]) => {
      const colIdx = deHeaders.indexOf(colName);
      if (colIdx < 0) return;
      const colLetter = String.fromCharCode(65 + colIdx);
      if (!wsDe['!dataValidations']) wsDe['!dataValidations'] = [];
      wsDe['!dataValidations'].push({
        sqref: `${colLetter}2:${colLetter}2000`,
        formula1: `${ref.sheet}!$${ref.col}$2:$${ref.col}$200`,
        type: 'list', allowBlank: true, showDropDown: true
      });
    });

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=combustibles_export.xlsx');
    res.send(buf);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// POST /api/importar — procesa todos los catálogos y detalles
app.post('/api/importar', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No se recibió archivo' });
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const client = await pool.connect();
    const results = {};

    try {
      await client.query('BEGIN');

      // 1. Process catalog sheets
      const catalogSheets = ['clientes', 'proveedores', 'productos', 'aduanas', 'paises', 'incoterms', 'transportes'];
      const sheetNames = wb.SheetNames.map(s => s.toLowerCase().trim());

      for (const sheetName of catalogSheets) {
        const actualName = wb.SheetNames.find(n => n.toLowerCase().trim() === sheetName);
        if (!actualName) continue;
        const sheet = wb.Sheets[actualName];
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
        if (!rows.length) continue;
        let inserted = 0, updated = 0;

        for (const row of rows) {
          let table = sheetName, keyVal, cols, vals, keyCol;
          const nombre = clean(row['nombre'] || '');
          const codigo = clean(row['codigo'] || '');

          switch (sheetName) {
            case 'clientes':
              keyVal = nombre; keyCol = 'nombre'; cols = ['nombre','nit'];
              vals = [keyVal, clean(row['nit'])||null]; break;
            case 'proveedores':
              keyVal = nombre; keyCol = 'nombre'; cols = ['nombre'];
              vals = [keyVal]; break;
            case 'productos':
              keyVal = nombre; keyCol = 'nombre'; cols = ['nombre','nandina'];
              vals = [keyVal, clean(row['nandina'])||null]; break;
            case 'aduanas':
              keyVal = codigo; keyCol = 'codigo'; cols = ['codigo','nombre','tipo','ciudad'];
              vals = [codigo, nombre||codigo, clean(row['tipo'])||'', clean(row['ciudad'])||'']; break;
            case 'paises':
              keyVal = nombre; keyCol = 'nombre'; cols = ['nombre','codigo_iso2'];
              vals = [keyVal, clean(row['codigo_iso2'])||'']; break;
            case 'incoterms':
              keyVal = codigo||nombre; keyCol = 'codigo'; cols = ['codigo','descripcion'];
              vals = [keyVal, clean(row['descripcion'])||keyVal]; break;
            case 'transportes':
              keyVal = nombre; keyCol = 'nombre'; cols = ['nombre'];
              vals = [keyVal]; break;
          }
          if (!keyVal) continue;

          const { rows: ex } = await client.query(`SELECT id FROM ${table} WHERE ${keyCol}=$1`, [keyVal]);
          if (ex.length) {
            const setClause = cols.map((c,i) => `${c}=$${i+1}`).join(',');
            await client.query(`UPDATE ${table} SET ${setClause} WHERE ${keyCol}=$${cols.length+1}`, [...vals, keyVal]);
            updated++;
          } else {
            const ph = cols.map((_,i) => '$'+(i+1)).join(',');
            try { await client.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${ph})`, vals); inserted++; } catch(e) {}
          }
        }
        results[sheetName] = { inserted, updated };
      }

      // 2. Rebuild lookup maps
      const lookup = {};
      for (const t of catalogSheets) {
        const { rows } = await client.query(`SELECT * FROM ${t}`);
        lookup[t] = {};
        rows.forEach(r => {
          const key = t === 'aduanas' ? r.codigo : t === 'incoterms' ? r.codigo : t === 'paises' ? r.codigo_iso2 : r.nombre;
          lookup[t][(key||'').trim().toUpperCase()] = r.id;
        });
        // Also index by nombre for name-based lookups
        if (['clientes','proveedores','productos','aduanas','paises','transportes'].includes(t)) {
          lookup[t+'_by_name'] = {};
          rows.forEach(r => { if (r.nombre) lookup[t+'_by_name'][r.nombre.trim().toUpperCase()] = r.id; });
        }
      }

      async function getOrCreate(mapKey, table, nameCol, nameVal, extraCols, extraVals) {
        const key = (nameVal||'').trim().toUpperCase();
        if (!key) return null;
        // Try lookup
        const map = lookup[mapKey] || {};
        if (map[key]) return map[key];
        // Try DB
        const { rows: r } = await client.query(`SELECT id FROM ${table} WHERE ${nameCol} ILIKE $1`, [nameVal]);
        if (r.length) { map[key] = r[0].id; return r[0].id; }
        // Insert
        const allCols = [nameCol, ...extraCols];
        const allVals = [nameVal, ...extraVals];
        const ph = allCols.map((_,i) => '$'+(i+1)).join(',');
        try {
          const { rows: ins } = await client.query(`INSERT INTO ${table} (${allCols.join(',')}) VALUES (${ph}) RETURNING id`, allVals);
          if (ins.length) { map[key] = ins[0].id; return ins[0].id; }
        } catch(e) {}
        return null;
      }

      // 3. Process detalles
      const deName = wb.SheetNames.find(n => n.toLowerCase().trim() === 'detalles');
      if (deName) {
        const deRows = XLSX.utils.sheet_to_json(wb.Sheets[deName], { defval: '', raw: true });
        let dIns = 0, dUpd = 0, dErr = 0;
        for (const r of deRows) {
          try {
            const dimDam = clean(r['DIM_DAM'] || '');
            if (!dimDam) continue; // skip rows without DIM_DAM

            const cid = await getOrCreate('clientes_by_name', 'clientes', 'nombre', clean(r['Importador']||''), ['nit'], [clean(r['Importador_NIT']||'')||null]);
            const prid = await getOrCreate('proveedores_by_name', 'proveedores', 'nombre', clean(r['Proveedor']||''), [], []);
            const pdid = await getOrCreate('productos_by_name', 'productos', 'nombre', clean(r['Producto']||''), ['nandina'], [null]);
            const adid = await getOrCreate('aduanas_by_name', 'aduanas', 'nombre', clean(r['Aduana']||''), ['codigo','tipo','ciudad'], [clean(r['Aduana']||'').replace(/[^a-zA-Z]/g,'').substring(0,3)||'999','Frontera','']);
            const paid = await getOrCreate('paises_by_name', 'paises', 'nombre', clean(r['Pais_Procedencia']||''), ['codigo_iso2'], [(clean(r['Pais_Procedencia']||'')||'XX').substring(0,2).toUpperCase()]);
            const incid = await getOrCreate('incoterms', 'incoterms', 'codigo', clean(r['Incoterm']||'').substring(0,3).toUpperCase(), ['descripcion'], [clean(r['Incoterm']||'').substring(0,3).toUpperCase()]);
            const trid = await getOrCreate('transportes_by_name', 'transportes', 'nombre', clean(r['Transporte']||''), [], []);

            const fecha = typeof r['Fecha'] === 'number' ? parseDate(r['Fecha']) : r['Fecha'];
            const vals = [
              fecha, cid, prid, pdid, adid, paid, incid, trid,
              parseFloat(r['US_Unitario']||r['U$S Unitario']||0)||0,
              parseFloat(r['US_Precio_Marcador']||r['U$S PRECIO MARCADOR']||0)||0,
              parseFloat(r['Cantidad_m3']||r['Cantidad']||0)||0,
              parseFloat(r['Tarifa_Flete_USD_m3']||0)||0,
              clean(r['Tramo_Flete']||'')||null, clean(r['CRT']||'')||null,
              clean(r['Modalidad_Despacho']||'')||null, clean(r['Lugar_Entrega']||'')||null,
              clean(r['Uso']||'')||null
            ];

            const { rows: ex } = await client.query('SELECT id FROM detalles WHERE dim_dam=$1', [dimDam]);
            if (ex.length) {
              await client.query(
                `UPDATE detalles SET fecha=$1,cliente_id=$2,proveedor_id=$3,producto_id=$4,
                 aduana_id=$5,pais_procedencia_id=$6,incoterm_id=$7,transporte_id=$8,
                 us_unitario=$9,us_precio_marcador=$10,cantidad=$11,tarifa_flete=$12,
                 tramo_flete=$13,crt=$14,modalidad_despacho=$15,lugar_entrega=$16,uso=$17
                 WHERE dim_dam=$18`, [...vals, dimDam]);
              dUpd++;
            } else {
              await client.query(
                `INSERT INTO detalles (fecha,cliente_id,proveedor_id,producto_id,aduana_id,
                 pais_procedencia_id,incoterm_id,transporte_id,us_unitario,us_precio_marcador,
                 cantidad,tarifa_flete,tramo_flete,crt,modalidad_despacho,dim_dam,lugar_entrega,uso)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
                [...vals, dimDam]);
              dIns++;
            }
          } catch(e) { dErr++; }
        }
        results['detalles'] = { inserted: dIns, updated: dUpd, errors: dErr, total: deRows.length };
      }

      await client.query('COMMIT');
      res.json({ ok: true, results });
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    } finally {
      client.release();
    }
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// ==================== HEALTH ====================
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  } catch (e) {
    res.status(500).json({ status: 'error', message: e.message });
  }
});

// ==================== START ====================
async function start() {
  let retries = 10;
  while (retries > 0) {
    try {
      await pool.query('SELECT 1');
      console.log('DB connected');
      break;
    } catch (e) {
      retries--;
      console.log(`Waiting for DB... (${retries} retries left)`);
      await new Promise(r => setTimeout(r, 3000));
    }
  }

  await seed();

  app.listen(PORT, () => {
    console.log(`Backend API running on port ${PORT}`);
  });
}

start().catch(e => {
  console.error('Startup error:', e);
  process.exit(1);
});
