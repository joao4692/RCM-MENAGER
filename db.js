// db.js
const { Pool } = require('pg');

const pool = new Pool({
  user: 'postgres',              // usuário do banco
  host: 'localhost',             // se o banco está na sua máquina
  database: 'whatsapp_manager',  // nome do banco
  password: 'Joao@0606',         // senha do usuário
  port: 5432,                    // porta padrão do PostgreSQL
});

module.exports = pool; // 🔑 exporta direto o pool
