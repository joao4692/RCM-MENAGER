// atualizarSenha.js
const pool = require('./db'); // seu db.js
const bcrypt = require('bcrypt');

async function atualizarSenha() {
  const email = 'boewou@outlook.com'; // email do usuário
  const senha = 'Joao@0606';          // senha atual que você quer manter

  try {
    // gerar hash da senha
    const hash = await bcrypt.hash(senha, 10); // 10 salt rounds
    console.log('Hash gerado:', hash);

    // atualizar no banco
    const result = await pool.query(
      'UPDATE usuarios SET senha_hash = $1 WHERE email = $2 RETURNING id, email',
      [hash, email]
    );

    if (result.rowCount > 0) {
      console.log('✅ Senha atualizada com sucesso para:', result.rows[0]);
    } else {
      console.log('❌ Usuário não encontrado.');
    }

  } catch (err) {
    console.error('Erro ao atualizar senha:', err);
  } finally {
    pool.end(); // fecha conexão
  }
}

// executa a função
atualizarSenha();
