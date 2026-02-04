function protegerRota(req, res, next) {
  // Debug: verificar estado da sessão
  console.log("[Middleware] Sessão:", req.session ? { userId: req.session.userId, username: req.session.username } : "não existe");
  
  // SE existir uma sessão ativa, deixa entrar
  if (req.session && req.session.userId) {
    console.log("[Middleware] Acesso permitido ao dashboard");
    return next();
  }

  // SENÃO → volta para login
  console.log("[Middleware] Sem sessão - redirecionando para login");
  return res.redirect('/login');
}

module.exports = { protegerRota };
