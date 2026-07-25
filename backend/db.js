const { Pool } = require('pg');

const pool = new Pool({
  user: process.env.POSTGRES_USER || 'diesel_admin',
  password: process.env.POSTGRES_PASSWORD || 'd13s3l_2026_s3cur3',
  host: process.env.POSTGRES_HOST || 'db',
  port: parseInt(process.env.POSTGRES_PORT || '5432'),
  database: process.env.POSTGRES_DB || 'diesel_imports',
  max: 10,
  idleTimeoutMillis: 30000,
});

pool.on('error', (err) => {
  console.error('PG pool error:', err.message);
});

module.exports = pool;
