// Tela de perfil: dados da conta à esquerda/abaixo, avatar 3D ao lado, editor em abas.
import { AvatarStage } from '../../packages/avatar/stage.js';
import { analyzePhoto } from '../../packages/avatar/face.js';
import { loadHuman } from '../../packages/avatar/index.js';
import { FACE_SHAPES } from '../../packages/avatar/avatar.js';
import { normalize, randomAvatar, hasAvatar, DEFAULT, PRESETS, OPTIONS, SKIN, HAIR_COLORS, CLOTH_COLORS, EYE_COLORS } from '../../packages/avatar/avatar.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GENDERS = [['feminino', 'Feminino'], ['masculino', 'Masculino'], ['fluido', 'Fluido'], ['trans', 'Trans'], ['nao_binario', 'Não binário']];
const PRONOUNS = ['ela/dela', 'ele/dele', 'elu/delu', 'qualquer pronome'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const chips = (key, list, value) => `<div class="chips" role="group" data-key="${key}">${list.map(([v, l]) => `<button type="button" class="chip" data-v="${v}" aria-pressed="${v === value}">${l}</button>`).join('')}</div>`;
const swatches = (key, list, value, custom = true) => `<div class="swatches" data-key="${key}">${list.map((c, i) => { const v = key === 'skin' ? i : c; return `<button type="button" class="sw" data-v="${v}" style="--c:${c}" aria-pressed="${v === value}" aria-label="Cor ${i + 1}"></button>`; }).join('')}${custom ? `<label class="sw custom" title="Outra cor"><input type="color" data-key="${key}" value="${typeof value === 'string' && value ? value : '#888888'}"><span>+</span></label>` : ''}</div>`;
const slider = (key, label, value, lo, hi) => `<label class="slider"><span>${label}<small>${lo}</small><small>${hi}</small></span><input type="range" min="0" max="100" step="1" data-key="${key}" value="${Math.round(value * 100)}"></label>`;

export class ProfileScreen {
  constructor({ api, toast, auth, onClose, onSaved, backLabel }) { this.backLabel = backLabel; this.api = api; this.auth = auth; this.toast = toast; this.onClose = onClose; this.onSaved = onSaved; }

  async open() {
    const el = this.el = document.createElement('section'); el.className = 'screen profile'; el.setAttribute('aria-label', 'Perfil');
    el.innerHTML = `<header class="scr-top"><button class="btn" data-act="back">${this.backLabel || '← Voltar ao universo'}</button><h2>Seu perfil</h2><button class="btn pri" data-act="save" disabled>Salvar</button></header>
      <div class="prof-grid"><div class="stage-wrap"><canvas aria-label="Seu avatar em 3D. Arraste para girar."></canvas>
        <div class="stage-tools"><button class="btn" data-act="focus" aria-pressed="false">Ver rosto</button><button class="btn" data-act="random">Aleatório</button></div>
        <div class="nameplate"><i class="mini-photo" hidden></i><b id="pf-name"></b><span id="pf-user"></span></div></div>
        <div class="editor"><nav class="tabs" role="tablist"></nav><div class="pane" id="pf-pane"><p class="mono sub">Carregando…</p></div></div></div>
      <div class="pf-dialog" hidden></div>`;
    document.body.append(el);
    this.stage = new AvatarStage(el.querySelector('canvas'));
    const humanP = loadHuman().catch(() => null);
    el.addEventListener('click', (e) => this.click(e));
    el.addEventListener('input', (e) => this.input(e));
    el.addEventListener('change', (e) => this.input(e, true));
    try { this.p = await this.api.myProfile(); }
    catch (err) { this.toast(err.message || 'Não foi possível carregar o perfil.'); this.p = null; }
    if (!this.p) { el.querySelector('#pf-pane').innerHTML = '<p class="sub">Não foi possível carregar seu perfil agora. Recarregue a página e tente de novo.</p>'; return; }
    this.avatar = hasAvatar(this.p.avatar) ? normalize(this.p.avatar) : randomAvatar(this.p.id);
    this.form = { display_name: this.p.display_name || '', username: this.p.username || '', bio: this.p.bio || '', pronouns: this.p.pronouns || '', location: this.p.location || '', website: this.p.website || '', gender_identity: [...(this.p.gender_identity || [])], show_gender: !!this.p.show_gender };
    this.dirty = !hasAvatar(this.p.avatar); // avatar novo ainda não salvo
    await humanP;
    this.tab = 'conta'; this.renderTabs(); this.renderPane(); this.refresh();
    this.last = performance.now(); const loop = (now) => { if (!this.el) return; this.stage.frame(Math.min(0.05, (now - this.last) / 1000)); this.last = now; this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop);
  }

  renderTabs() {
    const tabs = [['conta', 'Conta'], ['corpo', 'Corpo'], ['rosto', 'Cabelo e rosto'], ['roupas', 'Roupas'], ['acess', 'Acessórios']];
    this.el.querySelector('.tabs').innerHTML = tabs.map(([k, l]) => `<button role="tab" data-tab="${k}" aria-selected="${k === this.tab}">${l}</button>`).join('');
  }
  renderPane() {
    const a = this.avatar, f = this.form, p = this.p, pane = this.el.querySelector('#pf-pane');
    const since = p.created_at ? new Date(p.created_at) : null, st = p.stats || {};
    const html = {
      conta: this.visitor() ? this.visitorPane() : `<div class="photo-row"><div class="photo" style="${this.photoUrl() ? `background-image:url('${esc(this.photoUrl())}')` : ''}">${this.photoUrl() ? '' : esc((f.display_name || '?')[0])}</div>
          <div class="photo-acts"><label class="btn pri file-btn">${this.photoUrl() ? 'Trocar foto' : 'Adicionar foto'}<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" id="pf-photo"></label>
          ${this.photoUrl() ? '<button type="button" class="btn" data-act="remove-photo">Remover foto</button>' : ''}
          <label class="check"><input type="checkbox" data-act="use-face" ${a.face ? 'checked' : ''} ${this.photoUrl() ? '' : 'disabled'}><span>Usar a foto no rosto do avatar</span></label>
          <small id="pf-photo-status">${esc(this.photoMsg || 'A foto vira sua foto de perfil, visível para todo mundo. O reconhecimento do rosto acontece no seu aparelho.')}</small></div></div>
        <div class="field"><label for="pf-display">Nome de exibição</label><input id="pf-display" data-f="display_name" maxlength="50" value="${esc(f.display_name)}"></div>
        <div class="field"><label for="pf-username">Nome de usuário</label><div class="at"><span>@</span><input id="pf-username" data-f="username" maxlength="24" value="${esc(f.username)}" autocapitalize="off" spellcheck="false"></div><small>De 3 a 24 caracteres: letras minúsculas, números, ponto ou sublinhado.</small></div>
        <div class="field"><label for="pf-bio">Bio</label><textarea id="pf-bio" data-f="bio" maxlength="160" rows="3" placeholder="Conte em poucas palavras o que você explora">${esc(f.bio)}</textarea><small id="pf-bio-n">${f.bio.length}/160</small></div>
        <div class="field"><label for="pf-pron">Pronomes</label><input id="pf-pron" data-f="pronouns" maxlength="30" list="pf-pron-list" value="${esc(f.pronouns)}" placeholder="Ex.: ela/dela"><datalist id="pf-pron-list">${PRONOUNS.map(x => `<option value="${x}"></option>`).join('')}</datalist></div>
        <fieldset class="field"><legend>Identidade de gênero <small>(opcional, pode marcar mais de uma)</small></legend>
          <div class="chips multi" data-f="gender_identity">${GENDERS.map(([v, l]) => `<button type="button" class="chip" data-v="${v}" aria-pressed="${f.gender_identity.includes(v)}">${l}</button>`).join('')}</div>
          <label class="check"><input type="checkbox" data-f="show_gender" ${f.show_gender ? 'checked' : ''}><span>Mostrar no meu perfil público. Se não marcar, fica visível só para você.</span></label></fieldset>
        <div class="field"><label for="pf-loc">Cidade ou região</label><input id="pf-loc" data-f="location" maxlength="60" value="${esc(f.location)}" placeholder="Ex.: Patrocínio, MG"></div>
        <div class="field"><label for="pf-web">Link</label><input id="pf-web" data-f="website" maxlength="200" value="${esc(f.website)}" placeholder="seusite.com" inputmode="url" autocapitalize="off"></div>
        <dl class="stats"><div><dt>Publicações</dt><dd>${st.posts ?? 0}</dd></div><div><dt>Salvos</dt><dd>${st.saved ?? 0}</dd></div><div><dt>Conexões criadas</dt><dd>${st.edges ?? 0}</dd></div><div><dt>Seguidores</dt><dd><button type="button" class="lnk" data-act="list-seguidores">${st.followers ?? 0}</button></dd></div><div><dt>Seguindo</dt><dd><button type="button" class="lnk" data-act="list-seguindo">${st.following ?? 0}</button></dd></div></dl>
        ${this.accountBlock(since)}`,
      corpo: `<div class="field"><span class="lbl">Estilo do avatar</span>${chips('style', [['realista', 'Realista'], ['estilizado', 'Estilizado']], a.style)}<small>${a.style === 'realista' ? 'Corpo humano realista (base MakeHuman). O rosto da foto funciona no estilo Estilizado.' : 'Visual de boneco, mais leve. Aceita o rosto da sua foto.'}</small></div>
        <div class="field"><span class="lbl">Ponto de partida</span><div class="chips">${PRESETS.map(([n], i) => `<button type="button" class="chip" data-preset="${i}">${n}</button>`).join('')}<button type="button" class="chip" data-act="random">Aleatório</button></div><small>São só atalhos. Tudo abaixo continua livre para ajustar.</small></div>
        ${a.style === 'realista' ? slider('shape', 'Forma do corpo', a.shape, 'base A', 'base B') : ''}
        ${slider('height', 'Altura', a.height, 'baixa', 'alta')}${slider('weight', 'Peso', a.weight, 'magro', 'robusto')}${slider('curves', 'Curvas', a.curves, 'reto', 'curvilíneo')}${slider('shoulders', 'Ombros', a.shoulders, 'estreitos', 'largos')}
        ${a.style === 'realista' ? slider('muscle', 'Músculos', a.muscle, 'menos', 'mais') + slider('bust', 'Busto', a.bust, 'menor', 'maior') + slider('belly', 'Barriga', a.belly, 'nenhuma', 'saliente') + slider('headSize', 'Tamanho da cabeça', a.headSize, 'menor', 'maior') + `<div class="field"><span class="lbl">Formato do rosto</span>${chips('faceShape', FACE_SHAPES, a.faceShape)}</div>` : ''}
        <div class="field"><span class="lbl">Tom de pele</span>${swatches('skin', SKIN, a.skin, false)}</div>`,
      rosto: `<div class="field"><span class="lbl">Cabelo</span>${chips('hair', OPTIONS.hair, a.hair)}</div>
        <div class="field"><span class="lbl">Cor do cabelo</span>${swatches('hairColor', HAIR_COLORS, a.hairColor)}</div>
        <div class="field"><span class="lbl">Barba e bigode</span>${chips('facial', OPTIONS.facial, a.facial)}</div>
        <div class="field"><span class="lbl">Cor da barba</span><div class="chips"><button type="button" class="chip" data-same="facialColor" aria-pressed="${!a.facialColor}">Igual ao cabelo</button></div>${swatches('facialColor', HAIR_COLORS, a.facialColor)}</div>
        <div class="field"><span class="lbl">Olhos</span>${swatches('eyes', EYE_COLORS, a.eyes)}</div>`,
      roupas: `<div class="field"><span class="lbl">Parte de cima</span>${chips('top', OPTIONS.top, a.top)}${a.bottom === 'vestido' ? '<small>Com vestido, a parte de cima segue o vestido.</small>' : ''}</div>
        <div class="field"><span class="lbl">Cor de cima</span>${swatches('topColor', CLOTH_COLORS, a.topColor)}</div>
        <div class="field"><span class="lbl">Parte de baixo</span>${chips('bottom', OPTIONS.bottom, a.bottom)}</div>
        <div class="field"><span class="lbl">Cor de baixo</span>${swatches('bottomColor', CLOTH_COLORS, a.bottomColor)}</div>
        <div class="field"><span class="lbl">Calçados</span>${chips('shoes', OPTIONS.shoes, a.shoes)}</div>
        <div class="field"><span class="lbl">Cor dos calçados</span>${swatches('shoesColor', CLOTH_COLORS, a.shoesColor)}</div>`,
      acess: `<div class="field"><span class="lbl">Óculos</span>${chips('glasses', OPTIONS.glasses, a.glasses)}</div>
        <div class="field"><span class="lbl">Chapéu</span>${chips('hat', OPTIONS.hat, a.hat)}</div>
        <div class="field"><span class="lbl">Cor do chapéu</span>${swatches('hatColor', CLOTH_COLORS, a.hatColor)}</div>
        <div class="field"><span class="lbl">Brincos</span>${chips('earrings', [['nao', 'Sem brincos'], ['sim', 'Com brincos']], a.earrings ? 'sim' : 'nao')}</div>`,
    }[this.tab];
    pane.innerHTML = html; pane.scrollTop = 0;
  }
  photoUrl() { return this.pendingPhoto ? this.pendingPhoto.url : (this.removedPhoto ? null : this.p.avatar_url); }
  async pickPhoto(file) {
    const st = this.el.querySelector('#pf-photo-status');
    if (!file) return; if (file.size > 15 * 1024 * 1024) { this.toast('A foto passa de 15 MB. Escolha uma menor.'); return; }
    try {
      const r = await analyzePhoto(file, (msg) => { st.textContent = msg; });
      this.pendingPhoto = r; this.removedPhoto = false;
      this.avatar = normalize({ ...this.avatar, face: { img: r.url, pts: r.pts }, skinColor: r.skin });
      this.photoMsg = 'Rosto encontrado. Confira no avatar e toque em Salvar.'; this.touch(); this.renderPane();
    } catch (err) {
      this.photoMsg = err.message || 'Não foi possível usar essa foto.'; st.textContent = this.photoMsg; this.toast(this.photoMsg);
    }
  }
  refresh() {
    this.stage.set(this.avatar);
    this.el.querySelector('#pf-name').textContent = this.form.display_name || 'Sem nome';
    this.el.querySelector('#pf-user').textContent = '@' + (this.form.username || '');
    const ph = this.el.querySelector('.nameplate .mini-photo'), u = this.photoUrl(); ph.style.backgroundImage = u ? `url('${u}')` : ''; ph.hidden = !u;
    this.el.querySelector('[data-act=save]').disabled = !this.dirty;
  }
  touch(rebuild = true) { this.dirty = true; if (rebuild) { cancelAnimationFrame(this.rb); this.rb = requestAnimationFrame(() => this.refresh()); } else this.refresh(); }

  click(e) {
    const t = e.target.closest('button'); if (!t || !this.p && t.dataset.act !== 'back') return;
    if (t.dataset.tab) { this.tab = t.dataset.tab; this.renderTabs(); this.renderPane(); return; }
    const act = t.dataset.act;
    if (act === 'back') return this.tryClose();
    if (act === 'save') return this.save();
    if (act === 'focus') { const face = t.getAttribute('aria-pressed') !== 'true'; t.setAttribute('aria-pressed', face); t.textContent = face ? 'Ver corpo' : 'Ver rosto'; this.stage.setFocus(face ? 'face' : 'body'); return; }
    if (act === 'random') { this.avatar = randomAvatar(Math.random()); this.touch(); if (this.tab !== 'conta') this.renderPane(); return; }
    if (act === 'remove-photo') { this.pendingPhoto = null; this.removedPhoto = true; this.avatar = normalize({ ...this.avatar, face: null, skinColor: '' }); this.touch(); this.renderPane(); return; }
    if (act === 'discard') { this.close(); return; }
    if (act === 'auth-signup' || act === 'auth-signin') { this.auth && this.auth.open(act === 'auth-signup' ? 'signup' : 'signin'); return; }
    if (act === 'signout') { t.disabled = true; this.api.account.signOut(); return; }
    if (act === 'forget-npc') { if (!confirm('Os moradores de IA vão esquecer tudo o que guardaram sobre você. Continuar?')) return; t.disabled = true; this.api.forgetMe().then((n) => this.toast(n ? `Pronto: ${n} lembranças apagadas.` : 'Eles não guardavam nada sobre você.')).catch((e) => this.toast(e.message || 'Não deu agora.')).finally(() => { t.disabled = false; }); return; }
    if (act === 'change-pass') {
      const a = this.api.account.info(); t.disabled = true;
      this.api.account.resetPassword(a.email).then(() => this.toast(`Enviamos um link para ${a.email}. Abra-o para criar a senha nova.`)).catch(err => this.toast(err.message)).finally(() => { t.disabled = false; });
      return;
    }
    if (act === 'citylog') { t.disabled = true; this.api.account.cityLog().catch(err => this.toast(err.message)).finally(() => { t.disabled = false; }); return; }
    if (act === 'delete-account') return this.deleteDialog();
    if (act === 'list-seguidores' || act === 'list-seguindo') return this.followDialog(act.slice(5));
    if (t.dataset.unfollow) {
      t.disabled = true;
      this.api.follow(t.dataset.unfollow, false).then(() => { t.closest('li').remove(); if (this.p.stats) this.p.stats.following = Math.max(0, (this.p.stats.following || 1) - 1); }).catch(err => this.toast(err.message));
      return;
    }
    if (act === 'delete-confirm') {
      const m = this.el.querySelector('#pf-del-msg');
      if (this.el.querySelector('#pf-del').value.trim().toUpperCase() !== 'EXCLUIR') { m.textContent = 'Digite EXCLUIR para confirmar.'; return; }
      t.disabled = true; t.textContent = 'Excluindo…';
      this.api.account.deleteAccount().catch(err => { m.textContent = err.message || 'Não foi possível excluir. Tente de novo.'; t.disabled = false; t.textContent = 'Excluir conta'; });
      return;
    }
    if (act === 'stay') { this.el.querySelector('.pf-dialog').hidden = true; return; }
    if (act === 'save-close') { this.save().then(ok => ok && this.close()); return; }
    if (t.dataset.preset) { this.avatar = normalize({ ...this.avatar, ...PRESETS[+t.dataset.preset][1] }); this.touch(); this.renderPane(); return; }
    if (t.dataset.same) { this.avatar[t.dataset.same] = ''; this.touch(); this.renderPane(); return; }
    const group = t.closest('[data-key],[data-f]');
    if (!group) return;
    if (group.dataset.f === 'gender_identity') {
      const v = t.dataset.v, list = this.form.gender_identity, on = !list.includes(v);
      this.form.gender_identity = on ? [...list, v] : list.filter(x => x !== v); t.setAttribute('aria-pressed', on); this.touch(false); return;
    }
    const key = group.dataset.key; if (!key || t.dataset.v == null) return;
    let v = t.dataset.v; if (key === 'skin') v = +v; if (key === 'earrings') v = v === 'sim';
    this.avatar = normalize({ ...this.avatar, [key]: v });
    group.querySelectorAll('[data-v]').forEach(b => b.setAttribute('aria-pressed', b === t));
    if (key === 'bottom' || key === 'facialColor' || key === 'style') this.renderPane();
    this.touch();
  }
  input(e, committed) {
    const t = e.target;
    if (t.id === 'pf-photo') { if (committed) this.pickPhoto(t.files[0]); return; }
    if (t.dataset.act === 'use-face') {
      if (!committed) return;
      const pts = this.pendingPhoto ? this.pendingPhoto.pts : (this.lastFace && this.lastFace.pts) || (this.avatar.face && this.avatar.face.pts);
      if (t.checked) {
        const img = this.pendingPhoto ? this.pendingPhoto.url : this.p.avatar_url;
        if (pts && img) this.avatar = normalize({ ...this.avatar, face: { img, pts }, skinColor: this.lastSkin || this.avatar.skinColor });
        else { t.checked = false; this.toast('Adicione a foto de novo para usar no rosto.'); return; }
      } else { this.lastFace = this.avatar.face; this.lastSkin = this.avatar.skinColor; this.avatar = normalize({ ...this.avatar, face: null, skinColor: '' }); }
      this.touch(); return;
    }
    if (t.dataset.f) {
      const k = t.dataset.f; this.form[k] = t.type === 'checkbox' ? t.checked : t.value;
      if (k === 'username') { const v = t.value.toLowerCase().replace(/[^a-z0-9._]/g, ''); if (v !== t.value) t.value = v; this.form.username = v; }
      if (k === 'bio') this.el.querySelector('#pf-bio-n').textContent = `${t.value.length}/160`;
      this.touch(false); return;
    }
    const key = t.dataset.key; if (!key) return;
    if (t.type === 'range') { this.avatar = normalize({ ...this.avatar, [key]: +t.value / 100 }); this.touch(); }
    else if (t.type === 'color') { this.avatar = normalize({ ...this.avatar, [key]: t.value }); this.touch(); if (committed) this.renderPane(); }
  }
  async save() {
    const btn = this.el.querySelector('[data-act=save]'); btn.disabled = true; btn.textContent = 'Salvando…';
    try {
      let avatar = this.avatar;
      if (this.pendingPhoto) {
        btn.textContent = 'Enviando foto…';
        const up = await this.api.uploadPhoto(this.pendingPhoto.blob, this.p.avatar_url);
        this.p.avatar_url = up.avatar_url;
        if (avatar.face && avatar.face.img === this.pendingPhoto.url) avatar = normalize({ ...avatar, face: { img: up.avatar_url, pts: avatar.face.pts } });
        this.pendingPhoto = null;
      } else if (this.removedPhoto) { await this.api.removePhoto(this.p.avatar_url); this.p.avatar_url = null; this.removedPhoto = false; }
      if (avatar.face && avatar.face.img.startsWith('blob:')) avatar = normalize({ ...avatar, face: this.p.avatar_url ? { img: this.p.avatar_url, pts: avatar.face.pts } : null });
      this.avatar = avatar; btn.textContent = 'Salvando…';
      const p = await this.api.updateProfile({ ...this.form, avatar: this.avatar });
      this.p = { ...p, avatar_url: this.p.avatar_url }; this.form.username = p.username; this.form.website = p.website || ''; this.dirty = false;
      this.toast('Perfil salvo.'); this.onSaved && this.onSaved(p); if (this.tab === 'conta') this.renderPane(); return true;
    } catch (err) { this.toast(err.message || 'Não foi possível salvar. Tente de novo.'); return false; }
    finally { btn.textContent = 'Salvar'; this.refresh(); }
  }
  visitor() { const a = this.api.account && this.api.account.info(); return !!(a && a.visitor); }
  visitorPane() {
    return `<div class="visitor-box"><h3>Você está como visitante</h3>
      <p>Você pode explorar os universos, passear pela cidade e montar seu avatar. Para publicar, criar conexões, conversar, ter foto e nome no perfil e entrar de qualquer aparelho, crie sua conta.</p>
      <p class="sub">O avatar que você montar agora continua com você depois do cadastro.</p>
      <div class="au-row"><button class="btn pri" data-act="auth-signup">Criar conta</button><button class="btn" data-act="auth-signin">Já tenho conta</button></div></div>`;
  }
  accountBlock(since) {
    const a = this.api.account && this.api.account.info();
    const when = since ? `Membro desde ${MONTHS[since.getMonth()]} de ${since.getFullYear()}.` : '';
    if (!a) return `<p class="sub note">${when}</p>`;
    const prov = (a.providers || []).filter(p => p !== 'anonymous'), via = prov.map(p => p === 'google' ? 'Google' : 'e-mail e senha').join(' e ');
    return `<section class="acct"><h3>Conta</h3>
      <dl class="acct-dl"><div><dt>E-mail</dt><dd>${esc(a.email || '—')}</dd></div><div><dt>Entrada</dt><dd>${esc(via || '—')}</dd></div></dl>
      ${a.pending_email ? `<p class="sub">Aguardando confirmação de ${esc(a.pending_email)}.</p>` : ''}
      <div class="au-row">${a.email ? `<button type="button" class="btn" data-act="change-pass">${prov.includes('email') ? 'Trocar senha' : 'Criar senha'}</button>` : ''}<button type="button" class="btn" data-act="signout">Sair da conta</button><button type="button" class="btn" data-act="forget-npc">Moradores esquecerem de mim</button>${a.is_admin || a.can_read_log ? '<button type="button" class="btn" data-act="citylog">Baixar cidade-log.txt</button>' : ''}</div>
      <p class="sub note">${when} <a href="/termos.html" target="_blank" rel="noopener">Termos de Uso</a> · <a href="/privacidade.html" target="_blank" rel="noopener">Privacidade</a></p>
      <button type="button" class="lnk danger" data-act="delete-account">Excluir minha conta</button></section>`;
  }
  async followDialog(kind) {
    const d = this.el.querySelector('.pf-dialog');
    d.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="${kind === 'seguidores' ? 'Seguidores' : 'Seguindo'}"><p><b>${kind === 'seguidores' ? 'Quem segue você' : 'Quem você segue'}</b></p><ul class="flist"><li class="sub">Carregando…</li></ul><div class="acts"><button class="btn" data-act="stay">Fechar</button></div></div>`;
    d.hidden = false;
    try {
      const list = await this.api.followList(this.p.id, kind), ul = d.querySelector('.flist');
      ul.innerHTML = list.length ? list.map(p => `<li><span class="cmeta"><b>${esc(p.display_name)}</b> ${p.is_agent ? '<i class="ia-tag">IA</i> ' : ''}<small>@${esc(p.username)}</small></span>${kind === 'seguindo' ? `<button type="button" class="btn" data-unfollow="${esc(p.id)}">Deixar de seguir</button>` : ''}</li>`).join('')
        : `<li class="sub">${kind === 'seguidores' ? 'Ninguém segue você ainda.' : 'Você ainda não segue ninguém. Toque em Seguir numa publicação ou na Cidade.'}</li>`;
    } catch (err) { d.querySelector('.flist').innerHTML = `<li class="sub">${esc(err.message || 'Não foi possível carregar.')}</li>`; }
  }
  deleteDialog() {
    const d = this.el.querySelector('.pf-dialog');
    d.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="Excluir conta"><p><b>Excluir sua conta para sempre?</b></p>
      <p class="sub">Isso apaga seu perfil, avatar, foto, publicações, arquivos, conexões que você criou, itens salvos e suas mensagens. Não dá para desfazer.</p>
      <label class="au-field"><span>Para confirmar, digite EXCLUIR</span><input id="pf-del" autocapitalize="characters" autocomplete="off"></label>
      <p class="au-msg bad" id="pf-del-msg"></p>
      <div class="acts"><button class="btn danger-btn" data-act="delete-confirm">Excluir conta</button><button class="btn" data-act="stay">Cancelar</button></div></div>`;
    d.hidden = false;
  }
  tryClose() {
    if (!this.dirty) return this.close();
    const d = this.el.querySelector('.pf-dialog');
    d.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="Alterações não salvas"><p>Você tem alterações não salvas no perfil.</p><div class="acts"><button class="btn pri" data-act="save-close">Salvar e sair</button><button class="btn" data-act="discard">Sair sem salvar</button><button class="btn" data-act="stay">Continuar editando</button></div></div>`;
    d.hidden = false;
  }
  close() { cancelAnimationFrame(this.raf); this.stage.dispose(); this.el.remove(); this.el = null; this.onClose && this.onClose(); }
}
