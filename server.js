const express = require('express');
const path = require('path');
const { execSync } = require('child_process');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

// Auto-build data on server start
console.log('Extrayendo datos de Excel...');
try {
  execSync('node scripts/build.js', { cwd: __dirname, stdio: 'inherit' });
} catch (e) {
  console.error('Error al extraer datos:', e.message);
}

app.listen(PORT, () => {
  console.log(`\nDashboard corriendo en http://localhost:${PORT}`);
  console.log('Presiona Ctrl+C para detener\n');
});
