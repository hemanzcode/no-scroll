// Entrar, criar conta, recuperar senha e primeiro acesso.
// O visitante anônimo vira conta sem trocar de usuário: o que ele montou (avatar) continua.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GOOGLE = `<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>`;
const strong = (p) => p.length >= 8 && /[a-zA-Z]/.test(p) && /\d/.test(p);

export function createAuth({ api, toast }) {
  const acc = api.account;
  let el = null, state = {};

  function shell(inner, { closable = true } = {}) {
    if (!el) {
      el = document.createElement('div'); el.className = 'auth-wrap';
      el.addEventListener('click', onClick); el.addEventListener('submit', onSubmit);
      el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.closable) close(); });
      document.body.append(el);
    }
    state.closable = closable;
    el.innerHTML = `<div class="auth" role="dialog" aria-modal="true" aria-labelledby="au-title">${closable ? '<button class="x" data-a="close" aria-label="Fechar">×</button>' : ''}${inner}</div>`;
    el.hidden = false;
    const first = el.querySelector('input:not([type=checkbox]):not([readonly])'); if (first && !matchMedia('(pointer:coarse)').matches) setTimeout(() => first.focus(), 30);
  }
  function close() { if (el) { el.hidden = true; el.innerHTML = ''; } state = {}; }
  const msg = (t, bad) => { const m = el && el.querySelector('.au-msg'); if (m) { m.textContent = t || ''; m.classList.toggle('bad', !!bad); } };
  async function busy(btn, label, fn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = label; msg('');
    try { return await fn(); } catch (err) { msg(err.message || 'Não foi possível concluir. Tente de novo.', true); return false; }
    finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = old; } }
  }
  const googleBtn = (label) => `<button type="button" class="btn g-btn" data-a="google">${GOOGLE}<span>${label}</span></button><div class="or"><span>ou</span></div>`;
  const legal = '<a href="/termos.html" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="/privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a>';

  const views = {
    signup(reason) {
      shell(`<h2 id="au-title">Criar sua conta</h2>
        <p class="sub">${esc(reason || 'Com uma conta você publica, cria conexões, conversa e acessa seu perfil em qualquer aparelho.')} O avatar que você já montou continua com você.</p>
        ${googleBtn('Continuar com Google')}
        <form data-f="signup" novalidate><label class="au-field"><span>E-mail</span><input type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="off" required></label>
        <button class="btn pri wide" type="submit">Continuar com e-mail</button></form>
        <p class="au-msg" role="alert"></p>
        <p class="au-alt">Já tem conta? <button type="button" class="lnk" data-a="signin">Entrar</button></p>
        <p class="au-fine">Ao continuar, você concorda com os ${legal}.</p>`);
    },
    sent(email, kind) {
      state.email = email; state.kind = kind;
      shell(`<h2 id="au-title">Confira seu e-mail</h2>
        <p>Enviamos um link para <b>${esc(email)}</b>.</p>
        <p class="sub">${kind === 'reset' ? 'Abra o link para criar uma senha nova.' : 'Abra o link neste mesmo aparelho para confirmar o e-mail e terminar o cadastro.'} Se não aparecer em alguns minutos, olhe a caixa de spam.</p>
        <p class="au-msg" role="alert"></p>
        <div class="au-row"><button type="button" class="btn" data-a="resend">Reenviar</button><button type="button" class="btn" data-a="${kind === 'reset' ? 'reset' : 'signup'}">Usar outro e-mail</button></div>`);
    },
    signin() {
      shell(`<h2 id="au-title">Entrar</h2>
        ${googleBtn('Entrar com Google')}
        <form data-f="signin" novalidate><label class="au-field"><span>E-mail</span><input type="email" name="email" autocomplete="username" inputmode="email" autocapitalize="off" required></label>
        <label class="au-field"><span>Senha</span><input type="password" name="password" autocomplete="current-password" required></label>
        <button class="btn pri wide" type="submit">Entrar</button></form>
        <p class="au-msg" role="alert"></p>
        <p class="au-alt"><button type="button" class="lnk" data-a="reset">Esqueci minha senha</button> · <button type="button" class="lnk" data-a="signup">Criar conta</button></p>
        ${acc.info() && acc.info().visitor ? '<p class="au-fine">Ao entrar em uma conta existente, o que você montou como visitante fica para trás.</p>' : ''}`);
    },
    reset(email) {
      shell(`<h2 id="au-title">Recuperar senha</h2><p class="sub">Informe o e-mail da sua conta. Enviaremos um link para criar uma senha nova.</p>
        <form data-f="reset" novalidate><label class="au-field"><span>E-mail</span><input type="email" name="email" autocomplete="email" inputmode="email" autocapitalize="off" value="${esc(email || '')}" required></label>
        <button class="btn pri wide" type="submit">Enviar link</button></form>
        <p class="au-msg" role="alert"></p>
        <p class="au-alt"><button type="button" class="lnk" data-a="signin">Voltar para Entrar</button></p>`);
    },
    newpass() {
      shell(`<h2 id="au-title">Criar senha nova</h2>
        <form data-f="newpass" novalidate><label class="au-field"><span>Senha nova</span><input type="password" name="password" autocomplete="new-password" required></label>
        <label class="au-field"><span>Repita a senha</span><input type="password" name="again" autocomplete="new-password" required></label>
        <small class="au-hint">Pelo menos 8 caracteres, com letras e números.</small>
        <button class="btn pri wide" type="submit">Salvar senha</button></form><p class="au-msg" role="alert"></p>`, { closable: false });
    },
    async onboarding() {
      const a = acc.info() || {}, providers = a.providers || [];
      const needPass = providers.includes('email');
      const base = a.display_name && a.display_name !== 'Explorador' ? a.display_name : (a.email || '').split('@')[0];
      let user = a.username && !/^explorador_/.test(a.username) ? a.username : '';
      if (!user) user = await acc.suggestUsername(base).catch(() => '');
      shell(`<h2 id="au-title">Falta pouco</h2><p class="sub">${a.email ? `Conta confirmada: <b>${esc(a.email)}</b>. ` : ''}Escolha como as pessoas vão te ver.</p>
        <form data-f="onboarding" novalidate>
        ${needPass ? `<label class="au-field"><span>Crie uma senha</span><input type="password" name="password" autocomplete="new-password" required></label><small class="au-hint">Pelo menos 8 caracteres, com letras e números.</small>` : ''}
        <label class="au-field"><span>Nome de exibição</span><input name="display_name" maxlength="50" autocomplete="name" value="${esc(a.display_name && a.display_name !== 'Explorador' ? a.display_name : '')}" required></label>
        <label class="au-field"><span>Nome de usuário</span><span class="at"><i>@</i><input name="username" maxlength="24" autocapitalize="off" spellcheck="false" value="${esc(user)}" required></span></label>
        <small class="au-hint">De 3 a 24 caracteres: letras minúsculas, números, ponto ou sublinhado.</small>
        <label class="check"><input type="checkbox" name="terms"><span>Tenho 18 anos ou mais e aceito os ${legal}.</span></label>
        <button class="btn pri wide" type="submit">Começar a explorar</button></form>
        <p class="au-msg" role="alert"></p>
        <p class="au-alt"><button type="button" class="lnk" data-a="signout">Sair desta conta</button></p>`, { closable: false });
    },
  };

  async function onSubmit(e) {
    e.preventDefault();
    const f = e.target, kind = f.dataset.f, btn = f.querySelector('[type=submit]'), v = (n) => (f.elements[n] ? f.elements[n].value.trim() : '');
    if (kind === 'signup' || kind === 'reset') {
      const email = v('email').toLowerCase();
      if (!EMAIL.test(email)) return msg('Digite um e-mail válido.', true);
      const done = await busy(btn, 'Enviando…', async () => { if (kind === 'signup') await acc.startSignup(email); else await acc.resetPassword(email); return true; });
      if (done) views.sent(email, kind);
    } else if (kind === 'signin') {
      const email = v('email').toLowerCase(), password = f.elements.password.value;
      if (!EMAIL.test(email) || !password) return msg('Preencha e-mail e senha.', true);
      await busy(btn, 'Entrando…', async () => { await acc.signIn(email, password); btn.textContent = 'Abrindo sua conta…'; await new Promise(() => {}); });
    } else if (kind === 'newpass') {
      const p = f.elements.password.value;
      if (!strong(p)) return msg('A senha precisa ter pelo menos 8 caracteres, com letras e números.', true);
      if (p !== f.elements.again.value) return msg('As duas senhas não são iguais.', true);
      const done = await busy(btn, 'Salvando…', async () => { await acc.setPassword(p); return true; });
      if (done) { close(); toast('Senha nova salva.'); state.after && state.after(); }
    } else if (kind === 'onboarding') {
      const p = f.elements.password ? f.elements.password.value : null, name = v('display_name'), user = v('username').toLowerCase().replace(/^@/, '');
      if (p !== null && !strong(p)) return msg('A senha precisa ter pelo menos 8 caracteres, com letras e números.', true);
      if (!name) return msg('Escreva seu nome de exibição.', true);
      if (!/^[a-z0-9._]{3,24}$/.test(user)) return msg('O @ precisa ter de 3 a 24 caracteres: letras minúsculas, números, ponto ou sublinhado.', true);
      if (!f.elements.terms.checked) return msg('Para continuar, confirme a idade e aceite os termos.', true);
      const done = await busy(btn, 'Salvando…', async () => {
        if (p !== null) { try { await acc.setPassword(p); } catch (err) { if (!/diferente da atual/.test(err.message)) throw err; } }
        await acc.finishOnboarding(user, name); return true;
      });
      if (done) { close(); toast(`Bem-vindo, ${name}. Sua conta está pronta.`); state.after && state.after(); }
    }
  }

  async function onClick(e) {
    if (e.target === el && state.closable) return close();
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'close') close();
    else if (a === 'signup') views.signup();
    else if (a === 'signin') views.signin();
    else if (a === 'reset') views.reset(state.email || (el.querySelector('[name=email]') || {}).value);
    else if (a === 'signout') acc.signOut();
    else if (a === 'google') await busy(b, 'Abrindo o Google…', async () => { await acc.google(); await new Promise(() => {}); });
    else if (a === 'resend') {
      const done = await busy(b, 'Reenviando…', async () => { if (state.kind === 'reset') await acc.resetPassword(state.email); else await acc.startSignup(state.email); return true; });
      if (done) msg('Link reenviado.');
    }
  }

  return {
    open(mode = 'signup', reason) { (views[mode] || views.signup)(reason); },
    close,
    // Na volta de um link de e-mail ou do Google: avisa erro, pede senha nova ou abre o primeiro acesso.
    async boot(after) {
      if (!acc) return;
      const r = acc.authReturn;
      if (r.type || r.error) try { history.replaceState(null, '', location.pathname); } catch (e) {}
      if (r.error === 'identity_already_exists') { toast('Essa conta Google já está cadastrada. Entrando nela…'); return acc.googleSignIn().catch(err => toast(err.message)); }
      if (r.error) toast(/expired|invalid/i.test(r.error + (r.description || '')) ? 'O link expirou ou já foi usado. Peça um novo.' : (r.description || 'Não foi possível concluir a entrada.').replace(/\+/g, ' '));
      const a = acc.info();
      if (r.type === 'recovery' && a && !a.visitor) { state.after = after; return views.newpass(); }
      if (a && !a.visitor && !a.terms_accepted_at) { await views.onboarding(); state.after = after; return; }
      if (a && a.visitor && a.pending_email && (r.type === 'signup' || r.type === 'email_change')) toast('Quase lá: confirme o e-mail pelo link que enviamos.');
    },
  };
}
