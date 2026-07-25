// Run: node extract-seed.js > sql/003_seed.sql
// This reads the Excel file and generates SQL INSERT statements for Supabase

const XLSX = require('xlsx');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..');
const EXCEL_FILE = path.join(DATA_DIR, 'DASHGRACO-FUTURAMA.xlsx');

function clean(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function esc(v) {
  if (v === null || v === undefined || v === '') return 'NULL';
  if (typeof v === 'number') return String(v);
  return '\'' + String(v).replace(/'/g, '\'\'') + '\'';
}

function parseDate(serial) {
  if (!serial || serial < 1) return null;
  const d = new Date((serial - 25569) * 86400 * 1000);
  if (isNaN(d.getTime())) return null;
  return d.toISOString().split('T')[0];
}

// ==================== NORMALIZATION ====================

const ADUANA_CODES = {
  'F. Pisiga':            { code: '421', name: 'Frontera Pisiga', tipo: 'Frontera', ciudad: 'Pisiga' },
  'F. Avaroa':            { code: '543', name: 'Frontera Avaroa', tipo: 'Frontera', ciudad: 'Avaroa' },
  'F. Apacheta':          { code: '542', name: 'Frontera Apacheta - Hito Cajones', tipo: 'Frontera', ciudad: 'Apacheta' },
  'F. T. Quemado':        { code: '422', name: 'Frontera Tambo Quemado', tipo: 'Frontera', ciudad: 'Tambo Quemado' },
  'F. Desaguadero':       { code: '241', name: 'Frontera Desaguadero', tipo: 'Frontera', ciudad: 'Desaguadero' },
  'F. Puerto Suarez':     { code: '721', name: 'Frontera Puerto Suarez', tipo: 'Frontera', ciudad: 'Puerto Suárez' },
  'F. Yacuiba':           { code: '621', name: 'Frontera Yacuiba', tipo: 'Frontera', ciudad: 'Yacuiba' },
  'F Ca±ada Oruro':       { code: '643', name: 'Frontera Cañada Oruro', tipo: 'Frontera', ciudad: 'Cañada Oruro' },
  'F. Arroyo Concepcion': { code: '743', name: 'Frontera San Vicente', tipo: 'Frontera', ciudad: 'Arroyo Concepción' },
  'I. Santa Cruz':        { code: '701', name: 'Interior Santa Cruz', tipo: 'Interior', ciudad: 'Santa Cruz' },
  'I. Potosi':            { code: '501', name: 'Interior Potosí', tipo: 'Interior', ciudad: 'Potosí' },
};

const PAIS_CODES = {
  'ARGENTINA':'AR','Argentina':'AR','BOLIVIA':'BO','Bolivia':'BO',
  'BRASIL':'BR','Brasil':'BR','CHILE':'CL','Chile':'CL',
  'ESTADOS UNIDOS':'US','Estados Unidos':'US',
  'PARAGUAY':'PY','Paraguay':'PY','PERU':'PE','PERÚ':'PE','Perú':'PE',
};

function normalizeCompany(name) {
  let n = clean(name).toUpperCase().replace(/\./g,'').replace(/\s+/g,' ').replace(/\s*\(.*?\)\s*/g,' ').trim();
  n = n.replace(/\sSRL$/, ' S.R.L.').replace(/\sSA$/, ' S.A.').replace(/\sLTDA$/, ' LTDA.');
  n = n.replace(/-EDWIN FLORES COSSIO$/, '');
  return n;
}

function normalizeProvider(name) {
  let n = clean(name).toUpperCase().replace(/\./g,'').replace(/\s+/g,' ').trim().replace(/´/g,'');
  if (n.includes('COPEC')) return 'COPEC S.A.';
  if (n.includes('PRIMAX')) return 'CORPORACION PRIMAX S.A.';
  if (n.includes('ENEX')) return 'EMPRESA NACIONAL DE ENERGIA ENEX S.A.';
  if (n.includes('TRAFIGURA CHILE')) return 'TRAFIGURA CHILE LTDA.';
  if (n.includes('TRAFIGURA PTE')) return 'TRAFIGURA PTE LTD.';
  if (n.includes('TRAFIGURA S.A')) return 'TRAFIGURA S.A.';
  if (n.includes('TRANFIGURA')) return 'TRAFIGURA PTE LTD.';
  if (n.includes('PETROPERU') || n.includes('PETROLEOS DEL PERU')) return 'PETROPERU S.A.';
  if (n.includes('ENERGIGAS')) return 'ENERGIGAS S.A.C.';
  if (n.includes('TERMINALES Y LOGISTICA')) return 'TERMINALES Y LOGISTICA PORTUARIA S.A.';
  if (n.includes('PLUSPETROL')) return 'PLUSPETROL PERU CORPORATION S.A.';
  if (n.includes('MONTE ALEGRE')) return 'MONTE ALEGRE S.A.';
  if (n.includes('BB ANDES') || n.includes('BB ENERGY')) return 'BB ENERGY S.R.L.';
  return n;
}

function normalizeIncoterm(name) {
  let n = clean(name).toUpperCase();
  if (n.startsWith('FCA')) return 'FCA';
  if (n.startsWith('DAP')) return 'DAP';
  if (n.startsWith('FOB')) return 'FOB';
  return n.substring(0,3);
}

function normalizeTransport(name) {
  let n = clean(name).toUpperCase().replace(/\./g,'').replace(/\s+/g,' ').trim();
  if (n.includes('ALBATRAIN')) return 'ALBATRAIN S.R.L.';
  if (n.includes('NIÑO CORIN')||n.includes('NINO CORIN')) return 'NIÑO CORIN ALBA S.R.L.';
  if (n.includes('TRANS PETRO FLAYER')) return 'TRANS PETRO FLAYER S.R.L.';
  if (n.includes('TRANS ZIBUSHIDO')) return 'TRANS ZIBUSHIDO S.R.L.';
  if (n.includes('LIQUITRANS')) return 'LIQUITRANS S.R.L.';
  if (n.includes('LIQTHZ')) return 'LIQTHZ S.R.L.';
  if (n.includes('UNITED TRUCKS')) return 'UNITED TRUCKS S.R.L.';
  return n;
}

// ==================== READ EXCEL ====================

const wb = XLSX.readFile(EXCEL_FILE);
const sheet = wb.Sheets['Detalle'];
const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });

const headers = raw[0].map(clean);
const rows = raw.slice(1).map(row => {
  const obj = {};
  headers.forEach((h,i) => { obj[h] = row[i] !== undefined && row[i] !== null ? row[i] : ''; });
  return obj;
}).filter(r => clean(r['Importador']) && clean(r['Aduana'])).filter(r => {
  const u = parseFloat(r['U$S Unitario']) || 0;
  const c = parseFloat(r['Cantidad']) || 0;
  if (u > 2000 && c < 5) return false;
  if (u > 10000) return false;
  return true;
});

// ==================== COLLECT UNIQUE VALUES ====================

const clientesMap = new Map();
const proveedoresSet = new Set();
const productosSet = new Map();
const paisesSet = new Map();
const incotermsSet = new Set();
const transportesSet = new Set();

rows.forEach(r => {
  const cn = normalizeCompany(r['Importador']);
  const ruc = clean(r['Importador Ruc']);
  if (cn) { if (!clientesMap.has(cn)) clientesMap.set(cn, ruc); else if (!clientesMap.get(cn) && ruc) clientesMap.set(cn, ruc); }
  const pn = normalizeProvider(r['Proveedor']);
  if (pn) proveedoresSet.add(pn);
  const prod = clean(r['PRODUCTO']).toUpperCase();
  if (prod && !productosSet.has(prod)) productosSet.set(prod, prod==='DIESEL'?'27101921':'27101220');
  const pais = clean(r['País de Procedencia']);
  if (pais) {
    const code = PAIS_CODES[pais] || pais.substring(0,2).toUpperCase();
    const display = pais.charAt(0).toUpperCase()+pais.slice(1).toLowerCase();
    if (display==='Estados unidos') paisesSet.set('Estados Unidos',code);
    else if (![...paisesSet.values()].includes(code)) paisesSet.set(display, code);
  }
  const inc = normalizeIncoterm(r['Incoterm']);
  if (inc) incotermsSet.add(inc);
  const tr = normalizeTransport(r['Empresa de Transporte']);
  if (tr) transportesSet.add(tr);
});

// ==================== GENERATE SQL ====================

let sql = `-- Seed data — generado desde ${path.basename(EXCEL_FILE)}\nBEGIN;\n\n`;

// Aduanas
sql += '-- ADUANAS\n';
for (const [, info] of Object.entries(ADUANA_CODES)) {
  sql += `INSERT INTO aduanas (codigo, nombre, tipo, ciudad) VALUES (${esc(info.code)},${esc(info.name)},${esc(info.tipo)},${esc(info.ciudad)}) ON CONFLICT DO NOTHING;\n`;
}

// Clientes
sql += '\n-- CLIENTES\n';
for (const [name, nit] of clientesMap) {
  sql += `INSERT INTO clientes (nombre, nit) VALUES (${esc(name)},${esc(nit||null)}) ON CONFLICT (nombre) DO NOTHING;\n`;
}

// Proveedores
sql += '\n-- PROVEEDORES\n';
for (const name of proveedoresSet) {
  sql += `INSERT INTO proveedores (nombre) VALUES (${esc(name)}) ON CONFLICT (nombre) DO NOTHING;\n`;
}

// Productos
sql += '\n-- PRODUCTOS\n';
for (const [name, nandina] of productosSet) {
  sql += `INSERT INTO productos (nombre, nandina) VALUES (${esc(name)},${esc(nandina)}) ON CONFLICT (nombre) DO NOTHING;\n`;
}

// Paises
sql += '\n-- PAISES\n';
for (const [name, code] of paisesSet) {
  sql += `INSERT INTO paises (nombre, codigo_iso2) VALUES (${esc(name)},${esc(code)}) ON CONFLICT (codigo_iso2) DO UPDATE SET nombre = EXCLUDED.nombre;\n`;
}

// Incoterms
sql += '\n-- INCOTERMS\n';
for (const cod of incotermsSet) {
  sql += `INSERT INTO incoterms (codigo, descripcion) VALUES (${esc(cod)},${esc(cod)}) ON CONFLICT (codigo) DO NOTHING;\n`;
}

// Transportes
sql += '\n-- TRANSPORTES\n';
for (const name of transportesSet) {
  sql += `INSERT INTO transportes (nombre) VALUES (${esc(name)}) ON CONFLICT (nombre) DO NOTHING;\n`;
}

// Detalles
sql += '\n-- DETALLES\n';
sql += `-- Total rows: ${rows.length}\n`;

// Build lookup maps inline (we'll use subqueries in the INSERT)
rows.forEach((r, i) => {
  const impName = normalizeCompany(r['Importador']);
  const provName = normalizeProvider(r['Proveedor']);
  const prod = clean(r['PRODUCTO']).toUpperCase();
  const aduanaName = clean(r['Aduana']);
  const aduanaInfo = ADUANA_CODES[aduanaName];
  const paisName = clean(r['País de Procedencia']);
  const paisDisplay = paisName.charAt(0).toUpperCase()+paisName.slice(1).toLowerCase();
  const paisCode = PAIS_CODES[paisName] || (paisDisplay ? paisDisplay.substring(0,2).toUpperCase() : 'XX');
  const incotermCod = normalizeIncoterm(r['Incoterm']);
  const transpName = normalizeTransport(r['Empresa de Transporte']);

  sql += `INSERT INTO detalles (fecha, cliente_id, proveedor_id, producto_id, aduana_id, pais_procedencia_id, incoterm_id, transporte_id, us_unitario, us_precio_marcador, cantidad, tarifa_flete, tramo_flete, crt, modalidad_despacho, dim_dam, lugar_entrega, uso)\n`;
  sql += `SELECT ${esc(parseDate(r['Fecha']))},\n`;
  sql += `  (SELECT id FROM clientes WHERE nombre=${esc(impName)}),\n`;
  sql += `  (SELECT id FROM proveedores WHERE nombre=${esc(provName)}),\n`;
  sql += `  (SELECT id FROM productos WHERE nombre=${esc(prod)}),\n`;
  sql += `  (SELECT id FROM aduanas WHERE codigo=${esc(aduanaInfo?aduanaInfo.code:'701')}),\n`;
  sql += `  (SELECT id FROM paises WHERE codigo_iso2=${esc(paisCode)}),\n`;
  sql += `  (SELECT id FROM incoterms WHERE codigo=${esc(incotermCod)}),\n`;
  sql += `  ${transpName ? `(SELECT id FROM transportes WHERE nombre=${esc(transpName)})` : 'NULL'},\n`;
  sql += `  ${esc(parseFloat(r['U$S Unitario'])||0)}, ${esc(parseFloat(r['U$S PRECIO MARCADOR'])||0)}, ${esc(parseFloat(r['Cantidad'])||0)},\n`;
  sql += `  ${esc(parseFloat(r['Tarifa flete $/M3'])||0)}, ${esc(clean(r['Tramo de Flete'])||null)},\n`;
  sql += `  ${esc(clean(r['CRT'])||null)}, ${esc(clean(r['MODALIDAD DE DESPACHO'])||null)}, ${esc(clean(r['DIM/DAM'])||null)},\n`;
  sql += `  ${esc(clean(r['LUGAR DE ENTREGA FINAL'])||null)}, ${esc(clean(r['USO'])||null)});\n\n`;

  if ((i+1) % 200 === 0) {
    sql += `-- ${i+1}/${rows.length} rows inserted\n\n`;
  }
});

sql += 'COMMIT;\n';

console.log(sql);
