/* ServidorQuiz 2 — script do estudante.
   O programa do professor coloca este arquivo (e o sq-mural.js) no começo de cada atividade.
   Ele pede turma e nome, devolve o que o estudante já tinha feito (mesmo em outro Chromebook),
   guarda cada resposta neste aparelho até o programa do professor confirmar que recebeu
   e conta o que foi digitado e o que foi colado nas respostas escritas. */
(function () {
  'use strict';
  if (window.ServidorQuiz) return;
  var EU = document.currentScript;
  if (!EU || !window.SQMural) return;
  var RAIZ = new URL(EU.src.replace(/[^\/]*$/, ''));
  var QUIZ = '';
  try { QUIZ = decodeURIComponent(location.pathname.split('/atividades/').slice(1).join('/atividades/')); } catch (e) {}
  if (!QUIZ) return;

  var P = Storage.prototype, oSet = P.setItem, oGet = P.getItem, oRem = P.removeItem, oClear = P.clear, oKey = P.key;
  var LS, SS;
  try { LS = window.localStorage; SS = window.sessionStorage; } catch (e) { return; }
  function g(k) { try { return oGet.call(LS, k); } catch (e) { return null; } }
  function s(k, v) { try { oSet.call(LS, k, v); return true; } catch (e) { return false; } }
  function r(k) { try { oRem.call(LS, k); } catch (e) {} }
  function jg(k, d) { try { return JSON.parse(g(k)) || d; } catch (e) { return d; } }
  function rnd(n) { return SQMural.aleatorio(n); }
  function el(tag, txt) { var x = document.createElement(tag); if (txt != null) x.textContent = txt; return x; }

  var CID = g('__sq2_cid');
  if (!/^[0-9a-f]{16}$/.test(CID || '')) { CID = rnd(8); s('__sq2_cid', CID); }
  var K_CH = '__sq2_chaves:' + QUIZ, K_DONO = '__sq2_dono:' + QUIZ, K_ID = '__sq2_id:' + QUIZ, K_FILA = '__sq2_fila';
  var chaves = jg(K_CH, {});
  var ID = null, FECHADO = false;
  try { var sid = JSON.parse(oGet.call(SS, K_ID)); if (sid && sid.turma && sid.nome) { ID = sid; FECHADO = !!sid.fechado; } } catch (e) {}

  // ------------------------------------------------------------ fila guardada no Chromebook
  // Cada item fica aqui até o programa do professor confirmar. Mudanças na mesma chave se substituem.
  var fila = jg(K_FILA, {}), serie = +g('__sq2_serie') || 0, timer = null, sala = null;
  function gravarFila() {
    s('__sq2_serie', String(serie));
    if (!s(K_FILA, JSON.stringify(fila))) { // atalho: aparelho sem espaço → descarta os eventos mais antigos (respostas ficam)
      Object.keys(fila).filter(function (k) { return fila[k].t === 'e'; }).sort(function (a, b) { return fila[a].n - fila[b].n; })
        .slice(0, 50).forEach(function (k) { delete fila[k]; });
      s(K_FILA, JSON.stringify(fila));
    }
  }
  function por(id, item) {
    if (!ID) return;
    item.id = id; item.n = ++serie; item.quiz = QUIZ; item.turma = ID.turma; item.nome = ID.nome;
    fila[id] = item; gravarFila(); agendar(700);
  }
  function quem() { return QUIZ + '|' + ID.turma + '|' + ID.nome; }
  function agendar(ms) { if (!timer) timer = setTimeout(enviar, ms); }
  function enviar() {
    timer = null;
    var itens = Object.keys(fila).map(function (k) { return fila[k]; }).sort(function (a, b) { return a.n - b.n; });
    if (!itens.length) return;
    if (!sala || !sala.conectados()) { agendar(4000); return; }
    var lote = [], tam = 0;
    for (var i = 0; i < itens.length; i++) {
      var l = JSON.stringify(itens[i]).length;
      if (lote.length && tam + l > 120000) break;
      lote.push(itens[i]); tam += l;
    }
    sala.enviar('env', { tipo: 'lote', cid: CID, itens: lote });
    agendar(9000); // sem confirmação, tenta de novo
  }
  function confirmou(ok) {
    (ok || []).forEach(function (p) { var it = fila[p[0]]; if (it && it.n === p[1]) delete fila[p[0]]; });
    gravarFila();
    clearTimeout(timer); timer = null;
    if (Object.keys(fila).length) agendar(300);
  }

  // ------------------------------------------------------------ espelho do que o quiz salva
  function minha(st, k) { return st === LS && String(k).indexOf('__sq') !== 0; }
  function marcar(k) { if (!chaves[k]) { chaves[k] = 1; s(K_CH, JSON.stringify(chaves)); } }
  P.setItem = function (k, v) {
    var res = oSet.call(this, k, v);
    if (minha(this, k)) { marcar(String(k)); por('s|' + quem_() + '|' + k, { t: 's', k: String(k), v: String(v) }); }
    return res;
  };
  P.removeItem = function (k) {
    var res = oRem.call(this, k);
    if (minha(this, k)) por('s|' + quem_() + '|' + k, { t: 's', k: String(k), v: null });
    return res;
  };
  P.clear = function () {
    if (this !== LS) return oClear.call(this);
    var guarda = {}, n = 0;
    try { n = LS.length; } catch (e) {}
    for (var i = 0; i < n; i++) { var k = oKey.call(LS, i); if (k && k.indexOf('__sq') === 0) guarda[k] = oGet.call(LS, k); }
    oClear.call(LS);
    for (var g2 in guarda) oSet.call(LS, g2, guarda[g2]);
    por('s|' + quem_() + '|*', { t: 's', k: '*', v: null });
  };
  function quem_() { return ID ? quem() : ''; }

  // ------------------------------------------------------------ resposta do programa
  var esperando = null;
  function receber(m) {
    if (!m) return;
    if (m.tipo === 'ack') confirmou(m.ok);
    else if (esperando && m.tipo === esperando.tipo) { var cb = esperando.cb; esperando = null; cb(m); }
  }
  function pedir(obj, tipoResposta, ms, cb) {
    var feito = false;
    function fim(m) { if (feito) return; feito = true; cb(m || null); }
    esperando = { tipo: tipoResposta, cb: fim };
    var tentar = function () { // repete até responder: um aviso pode se perder num dos murais
      if (feito) return;
      if (sala && sala.conectados()) { obj.cid = CID; obj.mid = ''; sala.enviar('env', obj); setTimeout(tentar, 2000); } else setTimeout(tentar, 400);
    };
    tentar();
    setTimeout(function () { if (!feito) { esperando = null; fim(null); } }, ms);
  }

  // ------------------------------------------------------------ entrada (turma e nome)
  function aplicar(ident, local, fechado) {
    var dono = jg(K_DONO, null), mesmo = dono && dono.turma === ident.turma && dono.nome === ident.nome;
    if (local || !mesmo) { Object.keys(chaves).forEach(r); chaves = {}; }
    if (local) Object.keys(local).forEach(function (k) { if (k.indexOf('__sq') !== 0) { s(k, local[k]); chaves[k] = 1; } });
    // o que ainda não chegou ao programa vale mais que a cópia do programa
    var pref = 's|' + QUIZ + '|' + ident.turma + '|' + ident.nome + '|';
    Object.keys(fila).filter(function (k) { return k.indexOf(pref) === 0; }).sort(function (a, b) { return fila[a].n - fila[b].n; })
      .forEach(function (k) {
        var it = fila[k];
        if (it.k === '*') { Object.keys(chaves).forEach(r); chaves = {}; }
        else if (it.v === null) { r(it.k); delete chaves[it.k]; }
        else { s(it.k, it.v); chaves[it.k] = 1; }
      });
    s(K_CH, JSON.stringify(chaves));
    s(K_DONO, JSON.stringify({ turma: ident.turma, nome: ident.nome }));
    try { oSet.call(SS, K_ID, JSON.stringify({ turma: ident.turma, nome: ident.nome, fechado: !!fechado })); } catch (e) {}
    location.replace(location.pathname);
  }

  var CSS =
    ':host{all:initial}*{box-sizing:border-box}' +
    '.fundo{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;background:#F3EFE6;' +
    'font:18px/1.5 "Segoe UI","Roboto",system-ui,sans-serif;color:#1E2A26}' +
    '.card{width:100%;max-width:480px;background:#FFFDF8;border:1px solid #DED6C4;border-radius:18px;padding:28px 26px;box-shadow:0 20px 50px rgba(40,35,20,.12)}' +
    '.sel{font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:#7A6A3F;font-weight:700;margin:0 0 6px}' +
    'h1{font:700 26px/1.25 Georgia,"Times New Roman",serif;margin:0 0 18px;color:#1E2A26}' +
    'label{display:block;font-weight:600;font-size:16px;margin:14px 0 6px}' +
    'select,input{width:100%;font:inherit;font-size:18px;padding:11px 12px;border:1.5px solid #CFC5AE;border-radius:10px;background:#fff;color:#1E2A26}' +
    'select:focus,input:focus,button:focus-visible{outline:3px solid #2F6B55;outline-offset:1px}' +
    'button{margin-top:22px;width:100%;font:inherit;font-weight:700;font-size:18px;padding:13px;border:0;border-radius:10px;background:#2F6B55;color:#fff;cursor:pointer}' +
    'button[disabled]{opacity:.6;cursor:wait}' +
    '.info{margin-top:14px;font-size:15px;color:#5C5A4E;min-height:1.5em}' +
    '.pilula{position:fixed;left:12px;bottom:12px;display:flex;gap:10px;align-items:center;background:#1E2A26;color:#F3EFE6;' +
    'font:14px/1.3 "Segoe UI","Roboto",system-ui,sans-serif;padding:7px 8px 7px 14px;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.25);opacity:.92}' +
    '.pilula button{margin:0;width:auto;font-size:13px;padding:5px 12px;border-radius:999px;background:#F3EFE6;color:#1E2A26}' +
    '.msg{position:fixed;left:50%;top:16px;transform:translateX(-50%);width:min(640px,calc(100vw - 32px));background:#1E2A26;color:#F3EFE6;' +
    'font:18px/1.45 "Segoe UI","Roboto",system-ui,sans-serif;padding:16px 20px;border-radius:14px;box-shadow:0 14px 40px rgba(0,0,0,.35)}' +
    '.msg b{display:block;font-size:13px;letter-spacing:.1em;text-transform:uppercase;color:#CDB77A}.msg p{margin:6px 0 0;white-space:pre-wrap}' +
    '.msg button{margin-top:12px;width:auto;padding:7px 22px;font-size:16px;background:#F3EFE6;color:#1E2A26}' +
    '.aviso{position:fixed;left:0;right:0;top:0;background:#8A3B12;color:#fff;font:600 16px/1.4 "Segoe UI",system-ui,sans-serif;padding:10px 16px;text-align:center}' +
    '@media (prefers-color-scheme:dark){.fundo{background:#151B19;color:#E9E4D8}.card{background:#1E2622;border-color:#34403A}h1{color:#E9E4D8}' +
    'select,input{background:#151B19;color:#E9E4D8;border-color:#46544D}.info{color:#B5B0A2}.sel{color:#CDB77A}}';

  function camada(z) {
    var host = el('div'); host.setAttribute('data-servidor-quiz', '');
    host.style.cssText = 'position:fixed;z-index:' + z + ';inset:auto';
    var raiz = host.attachShadow({ mode: 'closed' });
    var st = el('style', CSS); raiz.appendChild(st);
    (document.body || document.documentElement).appendChild(host);
    return raiz;
  }
  function quandoPronto(f) { if (document.body) f(); else document.addEventListener('DOMContentLoaded', f); }

  function telaEntrada(token) {
    var raiz = camada(2147483647), fundo = el('div'), card = el('form');
    fundo.className = 'fundo'; card.className = 'card';
    fundo.appendChild(card); raiz.appendChild(fundo);
    var titulo = (document.title || QUIZ.replace(/\.html?$/i, '').split('/').pop()).trim();
    card.appendChild(el('p', 'Atividade')).className = 'sel';
    card.appendChild(el('h1', titulo));
    var info = el('div', ''); info.className = 'info'; info.setAttribute('role', 'status');
    var bt = el('button', 'Entrar'); bt.type = 'submit';
    function entrar(ident, tok) {
      bt.disabled = true; info.textContent = 'Procurando o que você já fez…';
      pedir({ tipo: 'entrar', quiz: QUIZ, turma: ident && ident.turma, nome: ident && ident.nome, token: tok || '' }, 'estado', 8000, function (m) {
        if (m && m.erro) { bt.disabled = false; info.textContent = m.erro; return; }
        if (m) { aplicar({ turma: m.turma, nome: m.nome }, m.local || {}, m.fechado); return; }
        if (tok) { info.textContent = 'O computador do professor está desligado. Tente de novo mais tarde.'; return; }
        info.textContent = 'O computador do professor não respondeu. Você pode fazer a atividade: tudo fica guardado neste Chromebook e é enviado depois.';
        setTimeout(function () { aplicar(ident, null, false); }, 2500);
      });
    }
    if (token) { card.appendChild(info); entrar(null, token); return; }

    var lt = el('label', 'Turma'), ln = el('label', 'Seu nome completo');
    var turma = el('input'), nome = el('input');
    turma.required = nome.required = true; turma.maxLength = 30; nome.maxLength = 80;
    turma.id = 'sq-t'; nome.id = 'sq-n'; lt.htmlFor = 'sq-t'; ln.htmlFor = 'sq-n'; nome.autocomplete = 'off';
    card.appendChild(lt); card.appendChild(turma); card.appendChild(ln); card.appendChild(nome);
    card.appendChild(bt); card.appendChild(info);
    info.textContent = 'Conectando ao computador do professor…';
    function trocar(velho, novo) { velho.parentNode.replaceChild(novo, velho); novo.id = velho.id; novo.required = true; return novo; }
    function lista(opcoes, vazio) {
      var sl = el('select'), o = el('option', vazio); o.value = ''; sl.appendChild(o);
      opcoes.forEach(function (t) { var op = el('option', t); op.value = t; sl.appendChild(op); });
      return sl;
    }
    pedir({ tipo: 'turmas' }, 'turmas', 6000, function (m) {
      info.textContent = m ? '' : 'Computador do professor fora do ar: digite turma e nome.';
      if (!m || !m.turmas || !m.turmas.length) return;
      turma = trocar(turma, lista(m.turmas, 'Escolha a turma'));
      turma.addEventListener('change', function () {
        if (!turma.value) return;
        pedir({ tipo: 'nomes', turma: turma.value }, 'nomes', 6000, function (m2) {
          var novo = m2 && m2.nomes && m2.nomes.length ? lista(m2.nomes, 'Escolha seu nome') : el('input');
          if (novo.tagName === 'INPUT') novo.maxLength = 80;
          nome = trocar(nome, novo);
        });
      });
    });
    card.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var t = String(turma.value || '').trim(), n = String(nome.value || '').replace(/\s+/g, ' ').trim();
      if (!t || n.length < 3) { info.textContent = 'Preencha turma e nome.'; return; }
      entrar({ turma: t, nome: n });
    });
    setTimeout(function () { try { turma.focus(); } catch (e) {} }, 50);
  }

  function pilula() {
    var raiz = camada(2147483646), p = el('div'); p.className = 'pilula';
    p.appendChild(el('span', ID.nome + ' · ' + ID.turma));
    var b = el('button', 'Trocar estudante'); b.type = 'button';
    b.addEventListener('click', function () { try { oRem.call(SS, K_ID); } catch (e) {} location.replace(location.pathname); });
    p.appendChild(b); raiz.appendChild(p);
    if (FECHADO) raiz.appendChild(el('div', 'O prazo desta atividade terminou. O que você responder agora não será registrado.')).className = 'aviso';
  }

  // ------------------------------------------------------------ respostas escritas: digitou ou colou?
  var reId = /(nome|name|aluno|estudante|turma|classe|s[ée]rie|sala)/i, regs = [], tEsc = {};
  function ehResposta(x) {
    if (!x || !x.tagName) return false;
    if (x.isContentEditable || x.tagName === 'TEXTAREA') return true;
    if (x.tagName !== 'INPUT' || !/^(text|search|)$/i.test(x.type || '')) return false;
    return !reId.test([x.id, x.name, x.placeholder].join(' '));
  }
  function pergunta(x) {
    var t = (x.labels && x.labels[0] && x.labels[0].innerText) || x.getAttribute('aria-label') || '', p = x.parentElement, n = 0;
    while (!t && p && n++ < 5) {
      var c = p.cloneNode(true);
      [].forEach.call(c.querySelectorAll('textarea,input,button,select,script,style'), function (y) { y.remove(); });
      var tx = (c.textContent || '').replace(/\s+/g, ' ').trim(); if (tx.length > 3) t = tx;
      p = p.parentElement;
    }
    t = (t || x.placeholder || x.name || x.id || 'resposta escrita').replace(/\s+/g, ' ').trim();
    return t.length > 160 ? t.slice(0, 157) + '…' : t;
  }
  function reg(x) {
    var i = regs.indexOf(x);
    if (i < 0) { regs.push(x); i = regs.length - 1; x.__sq2 = { digitado: 0, colado: 0, colagens: 0 }; }
    x.__sq2i = i; return x.__sq2;
  }
  function mandarEscrita(x) {
    clearTimeout(tEsc[x.__sq2i]);
    tEsc[x.__sq2i] = setTimeout(function () {
      var campo = (x.__sq2i + 1) + ':' + (x.name || x.id || ''), d = x.__sq2;
      por('w|' + quem_() + '|' + campo, { t: 'w', campo: campo, dados: { pergunta: pergunta(x), digitado: d.digitado, colado: d.colado,
        colagens: d.colagens, tamanho: (x.isContentEditable ? x.innerText : x.value || '').trim().length } });
    }, 1500);
  }
  function colou(ev, dt) {
    var x = ev.target && ev.target.closest ? ev.target.closest('textarea,input,[contenteditable]') : ev.target;
    if (!ehResposta(x)) return;
    var d = reg(x), n = 0;
    try { n = (dt && dt.getData('text') || '').length; } catch (e) {}
    setTimeout(function () { if (!ev.defaultPrevented) { d.colagens++; d.colado += n; } mandarEscrita(x); }, 0);
  }
  document.addEventListener('paste', function (ev) { colou(ev, ev.clipboardData); }, true);
  document.addEventListener('drop', function (ev) { colou(ev, ev.dataTransfer); }, true);
  document.addEventListener('input', function (ev) {
    var x = ev.target; if (!ehResposta(x)) return;
    var d = reg(x), tp = ev.inputType || '', n = ev.data ? ev.data.length : 1;
    if (/FromPaste|FromDrop/.test(tp)) return;
    if (tp === 'insertText' && n >= 25 && !ev.isComposing) { d.colagens++; d.colado += n; } // ditado ou bloco grande de uma vez
    else if (tp.indexOf('insert') === 0 && tp !== 'insertReplacementText') d.digitado += tp === 'insertCompositionText' ? 1 : n;
    mandarEscrita(x);
  }, true);

  var saiuEm = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') { saiuEm = Date.now(); por('e|' + rnd(6), { t: 'e', tipo: 'saiu_da_aba', dados: null }); }
    else if (saiuEm) { por('e|' + rnd(6), { t: 'e', tipo: 'voltou', dados: { ms: Date.now() - saiuEm } }); saiuEm = 0; }
    batida();
  });

  // ------------------------------------------------------------ presença e mensagens do professor
  function batida() {
    if (ID && sala && sala.conectados()) sala.enviar('env', { tipo: 'hb', cid: CID, quiz: QUIZ, turma: ID.turma, nome: ID.nome,
      vis: document.visibilityState === 'hidden' ? 'oculta' : 'visivel' });
  }
  setInterval(batida, 20000);
  function mensagem(m) {
    if (!m || m.tipo !== 'msg' || !m.texto) return;
    quandoPronto(function () {
      var raiz = camada(2147483645), c = el('div'); c.className = 'msg'; c.setAttribute('role', 'alert');
      c.appendChild(el('b', 'Mensagem do professor'));
      c.appendChild(el('p', String(m.texto).slice(0, 600)));
      var ok = el('button', 'Ok'); ok.type = 'button';
      ok.addEventListener('click', function () { raiz.host.remove(); });
      c.appendChild(ok); raiz.appendChild(c);
    });
  }
  window.addEventListener('online', function () { agendar(200); });

  window.ServidorQuiz = {
    ativo: true, versao: 2,
    estudante: ID ? { turma: ID.turma, nome: ID.nome } : null, // quem entrou (turma e nome escolhidos na tela do servidor)
    identificar: function () {},
    enviar: function (tipo, dados) { if (tipo) por('e|' + rnd(6), { t: 'e', tipo: String(tipo).slice(0, 40), dados: dados === undefined ? null : dados }); }
  };

  // ------------------------------------------------------------ início
  sala = new SQMural.Sala(SQMural.salaPadrao(RAIZ.host + RAIZ.pathname), null, function (n) { if (n) { agendar(300); batida(); } });
  sala.ouvir('r/' + CID, receber);
  sala.ouvir('todos', mensagem);
  var tok = (location.search.match(/[?&]t=([\w-]{6,40})/) || [])[1] || '';
  if (tok) { try { oRem.call(SS, K_ID); } catch (e) {} ID = null; }
  if (ID) { por('e|' + rnd(6), { t: 'e', tipo: 'abriu', dados: null }); quandoPronto(pilula); }
  else quandoPronto(function () { telaEntrada(tok); });
  agendar(500);
})();
