const { Pool } = require('pg');
const fs = require('node:fs');
const path = require('node:path');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000
});

async function initialize() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);
}

async function setting(guildId, key) {
  const { rows } = await pool.query(
    'SELECT setting_value FROM guild_settings WHERE guild_id=$1 AND setting_key=$2', [guildId, key]
  );
  return rows[0]?.setting_value ?? null;
}

async function setSetting(guildId, key, value) {
  await pool.query(`INSERT INTO guild_settings (guild_id, setting_key, setting_value)
    VALUES ($1,$2,$3) ON CONFLICT (guild_id, setting_key)
    DO UPDATE SET setting_value=EXCLUDED.setting_value, updated_at=NOW()`, [guildId, key, value]);
}

module.exports = { pool, initialize, setting, setSetting };
