const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..');

function readSheet(wb, name) {
  const sheet = wb.Sheets[name];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: true, blankrows: false });
}

function clean(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function rowsToObjects(rows) {
  if (!rows || rows.length < 2) return [];
  const headers = rows[0].map(clean);
  return rows.slice(1)
    .filter(r => r.some(c => c !== '' && c !== undefined && c !== null))
    .map(row => {
      const obj = {};
      headers.forEach((h, i) => { obj[h] = row[i] !== undefined && row[i] !== null ? row[i] : ''; });
      return obj;
    });
}

// ==================== READ FILES ====================
const gracoFile = fs.existsSync(path.join(DATA_DIR, 'DASHBOARD -GRACO-FINAL (Recuperado).xlsx'))
  ? 'DASHBOARD -GRACO-FINAL (Recuperado).xlsx' : 'DASHBOARD -GRACO-FINAL.xlsx';
const gracoWb = XLSX.readFile(path.join(DATA_DIR, gracoFile));
const futuraWb = XLSX.readFile(path.join(DATA_DIR, 'DASHGRACO-FUTURA.xlsx'));

// ==================== GRACO: BD data ====================
const bdRaw = rowsToObjects(readSheet(gracoWb, 'BD'));

const bd = bdRaw.map(r => ({
  nit: r['NIT'] || '',
  empresa: clean(r['NOMBRE DE EMPRESA']),
  fecha: r['Fecha de Ingreso'] || '',
  procedencia: clean(r['Procedencia']),
  proveedor: clean(r['Proveedor']),
  trader: clean(r['Trader/Filial']),
  transporte: clean(r['Empresa de Transporte']),
  tarifa_flete: parseFloat(r['Tarifa flete $/M3']) || 0,
  tramo_flete: clean(r['Tramo de Flete']),
  crt: clean(r['CRT']),
  producto: clean(r['Producto']),
  precio_m3: parseFloat(r['Precio $/M3']) || 0,
  volumen_m3: parseFloat(r['Volumen M3']) || 0,
  incoterm: clean(r['Incoterm']),
  uso: clean(r['USO']),
  despacho: clean(r['Despacho']),
  aduana_destino: r['Aduana de Destino'] || '',
  dim_dam: clean(r['DIM/DAM']),
  lugar_entrega: clean(r['LUGAR DE ENTREGA FINAL']),
  precio_marcador: parseFloat(r['PRECIO MARCADOR']) || 0,
})).filter(r => r.empresa && r.precio_m3 > 0);

// ==================== FUTURA: Detalle data ====================
const detRaw = rowsToObjects(readSheet(futuraWb, 'Detalle'));

const detalle = detRaw.map(r => ({
  identificador: r['Identificador'] || '',
  fecha: r['Fecha'] || '',
  nandina: r['NANDINA'] || '',
  aduana: clean(r['Aduana']),
  importador: clean(r['Importador']),
  importador_ruc: r['Importador Ruc'] || '',
  pais_origen: clean(r['País de Origen']),
  proveedor: clean(r['Proveedor']),
  pais_proveedor: clean(r['País de Proveedor']),
  pais_procedencia: clean(r['País de Procedencia']),
  us_cif: parseFloat(r['U$S CIF']) || 0,
  us_unitario: parseFloat(r['U$S Unitario']) || 0,
  us_fob: parseFloat(r['U$S FOB']) || 0,
  kgs_brutos: parseFloat(r['Kgs. Brutos']) || 0,
  kgs_netos: parseFloat(r['Kgs. Netos']) || 0,
  cantidad: parseFloat(r['Cantidad']) || 0,
  unidad: clean(r['Unidad']),
  flete: parseFloat(r['Flete']) || 0,
  seguro: parseFloat(r['Seguro']) || 0,
  transporte: clean(r['Transporte']),
  incoterm: clean(r['Incoterm']),
})).filter(r => r.importador);

// ==================== FILTER OPTIONS ====================
function uniqSorted(arr, field) {
  return [...new Set(arr.map(r => r[field]).filter(Boolean))].sort();
}

const filterOptions = {
  graco: {
    empresa: uniqSorted(bd, 'empresa'),
    procedencia: uniqSorted(bd, 'procedencia'),
    proveedor: uniqSorted(bd, 'proveedor'),
    tramo_flete: uniqSorted(bd, 'tramo_flete'),
    uso: uniqSorted(bd, 'uso'),
    producto: uniqSorted(bd, 'producto'),
    transporte: uniqSorted(bd, 'transporte'),
    incoterm: uniqSorted(bd, 'incoterm'),
    trader: uniqSorted(bd, 'trader'),
  },
  futura: {
    importador: uniqSorted(detalle, 'importador'),
    pais_origen: uniqSorted(detalle, 'pais_origen'),
    proveedor: uniqSorted(detalle, 'proveedor'),
    aduana: uniqSorted(detalle, 'aduana'),
    transporte: uniqSorted(detalle, 'transporte'),
    incoterm: uniqSorted(detalle, 'incoterm'),
    pais_proveedor: uniqSorted(detalle, 'pais_proveedor'),
    pais_procedencia: uniqSorted(detalle, 'pais_procedencia'),
  }
};

// ==================== OUTPUT ====================
const output = { bd, detalle, filterOptions };

const outPath = path.join(DATA_DIR, 'public', 'data.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(output), 'utf-8');

console.log('✅ Raw data extracted');
console.log('  BD rows:', bd.length);
console.log('  Detalle rows:', detalle.length);
console.log('  Size:', (fs.statSync(outPath).size / 1024).toFixed(0), 'KB');
