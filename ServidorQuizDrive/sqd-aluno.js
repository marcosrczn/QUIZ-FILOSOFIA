/* ServidorQuiz Drive — script do estudante.
   Cada atividade carrega sqd-config.js e este arquivo logo depois de <head>.
   Ele pede turma e nome, devolve o que o estudante já tinha feito (mesmo em outro Chromebook),
   guarda cada resposta neste aparelho até o Google Drive do professor confirmar que recebeu
   e conta o que foi digitado e o que foi colado nas respostas escritas.
   Mantém a mesma interface do ServidorQuiz 2 (window.ServidorQuiz), então as atividades não mudam. */
(function () {
  'use strict';
  if (window.ServidorQuiz) return;
  var API = window.SQD_API;
  if (!API || !/^https:\/\/script\.google\.com\//.test(API)) return;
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
  function rnd(n) { return Array.from(crypto.getRandomValues(new Uint8Array(n))).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
  function el(tag, txt) { var x = document.createElement(tag); if (txt != null) x.textContent = txt; return x; }

  var K_CH = '__sqd_chaves:' + QUIZ, K_DONO = '__sqd_dono:' + QUIZ, K_ID = '__sqd_id:' + QUIZ, K_FILA = '__sqd_fila';
  var chaves = jg(K_CH, {});
  var ID = null, FECHADO = false;
  try { var sid = JSON.parse(oGet.call(SS, K_ID)); if (sid && sid.turma && sid.nome) { ID = sid; FECHADO = !!sid.fechado; } } catch (e) {}

  // ------------------------------------------------------------ conversa com o Apps Script
  function post(obj) { // texto simples: o navegador não faz pré-verificação e o Google aceita de qualquer site
    return fetch(API, { method: 'POST', body: JSON.stringify(obj), redirect: 'follow' })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); });
  }
  function pedir(obj, ms, cb) {
    var feito = false;
    function fim(m) { if (!feito) { feito = true; cb(m); } }
    post(obj).then(fim, function () { fim(null); });
    setTimeout(function () { fim(null); }, ms);
  }

  // ------------------------------------------------------------ fila guardada no Chromebook
  // Cada item fica aqui até o Drive confirmar. Mudanças na mesma chave se substituem.
  var fila = jg(K_FILA, {}), serie = +g('__sqd_serie') || 0, timer = null, ocupado = false;
  function gravarFila() { s('__sqd_serie', String(serie)); s(K_FILA, JSON.stringify(fila)); }
  function por(id, item, ms) {
    if (!ID) return;
    item.id = id; item.n = ++serie; item.quiz = QUIZ; item.turma = ID.turma; item.nome = ID.nome;
    fila[id] = item; gravarFila();
    if (ms && ms < 1000) { clearTimeout(timer); timer = null; } // conclusão vai na hora
    agendar(ms || 5000);
  }
  function quem() { return ID ? QUIZ + '|' + ID.turma + '|' + ID.nome : ''; }
  function agendar(ms) { if (!timer) timer = setTimeout(enviar, ms); }
  function pendentes() { return Object.keys(fila).map(function (k) { return fila[k]; }).sort(function (a, b) { return a.n - b.n; }); }
  function enviar() {
    timer = null;
    if (ocupado) { agendar(1500); return; }
    var itens = pendentes(), lote = [], tam = 0;
    if (!itens.length) return;
    for (var i = 0; i < itens.length; i++) {
      var l = JSON.stringify(itens[i]).length;
      if (lote.length && tam + l > 200000) break;
      lote.push(itens[i]); tam += l;
    }
    ocupado = true;
    post({ acao: 'lote', itens: lote }).then(function (m) {
      ocupado = false;
      (m && m.ok || []).forEach(function (p) { var it = fila[p[0]]; if (it && it.n === p[1]) delete fila[p[0]]; });
      gravarFila();
      if (Object.keys(fila).length) agendar(m && m.ok ? 1000 : 15000);
    }, function () { ocupado = false; agendar(15000); }); // sem internet: tenta de novo depois
  }
  function despedida() { // ao fechar ou trocar de aba, manda o que falta sem esperar resposta
    var itens = pendentes();
    if (itens.length && navigator.sendBeacon) { try { navigator.sendBeacon(API, JSON.stringify({ acao: 'lote', itens: itens.slice(-300) })); } catch (e) {} }
  }

  // ------------------------------------------------------------ espelho do que a atividade salva
  var tocadas = {};
  function minha(st, k) { return st === LS && String(k).indexOf('__sq') !== 0; }
  function marcar(k) { if (!chaves[k]) { chaves[k] = 1; s(K_CH, JSON.stringify(chaves)); } }
  P.setItem = function (k, v) {
    var erro = null, res;
    try { res = oSet.call(this, k, v); } catch (e) { erro = e; } // sem espaço no navegador: a resposta vai ao professor mesmo assim
    if (minha(this, k)) { tocadas[k] = 1; marcar(String(k)); por('s|' + quem() + '|' + k, { t: 's', k: String(k), v: String(v) }); }
    if (erro) throw erro;
    return res;
  };
  P.removeItem = function (k) {
    var res = oRem.call(this, k);
    if (minha(this, k)) { tocadas[k] = 1; por('s|' + quem() + '|' + k, { t: 's', k: String(k), v: null }); }
    return res;
  };
  P.clear = function () {
    if (this !== LS) return oClear.call(this);
    var guarda = {}, n = 0;
    try { n = LS.length; } catch (e) {}
    for (var i = 0; i < n; i++) { var k = oKey.call(LS, i); if (k && k.indexOf('__sq') === 0) guarda[k] = oGet.call(LS, k); }
    oClear.call(LS);
    for (var g2 in guarda) oSet.call(LS, g2, guarda[g2]);
    por('s|' + quem() + '|*', { t: 's', k: '*', v: null });
  };

  // ------------------------------------------------------------ entrada (turma e nome)
  function aplicar(ident, local, fechado) {
    var dono = jg(K_DONO, null), mesmo = dono && dono.turma === ident.turma && dono.nome === ident.nome;
    if (local || !mesmo) { Object.keys(chaves).forEach(r); chaves = {}; }
    if (local) Object.keys(local).forEach(function (k) { if (k.indexOf('__sq') !== 0) { s(k, local[k]); chaves[k] = 1; } });
    // o que ainda não chegou ao Drive vale mais que a cópia do Drive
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
    '.aviso{position:fixed;left:0;right:0;top:0;background:#8A3B12;color:#fff;font:600 16px/1.4 "Segoe UI",system-ui,sans-serif;padding:10px 16px;text-align:center}' +
    '@media (prefers-color-scheme:dark){.fundo{background:#151B19;color:#E9E4D8}.card{background:#1E2622;border-color:#34403A}h1{color:#E9E4D8}' +
    'select,input{background:#151B19;color:#E9E4D8;border-color:#46544D}.info{color:#B5B0A2}.sel{color:#CDB77A}}';

  function camada(z) {
    var host = el('div'); host.setAttribute('data-servidor-quiz', '');
    host.style.cssText = 'position:fixed;z-index:' + z + ';inset:auto';
    var raiz = host.attachShadow({ mode: 'closed' });
    raiz.appendChild(el('style', CSS));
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
      pedir({ acao: 'entrar', quiz: QUIZ, titulo: document.title || '', turma: ident && ident.turma, nome: ident && ident.nome, token: tok || '' }, 20000, function (m) {
        if (m && m.erro) { bt.disabled = false; info.textContent = m.erro; return; }
        if (m) { aplicar({ turma: m.turma, nome: m.nome }, m.local || {}, m.fechado); return; }
        if (tok) { bt.disabled = false; info.textContent = 'Sem conexão com a internet. Tente de novo daqui a pouco.'; return; }
        info.textContent = 'Sem conexão agora. Você pode fazer a atividade: tudo fica guardado neste Chromebook e é enviado depois.';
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
    info.textContent = 'Carregando as turmas…';
    function trocar(velho, novo) { velho.parentNode.replaceChild(novo, velho); novo.id = velho.id; novo.required = true; return novo; }
    function lista(opcoes, vazio) {
      var sl = el('select'), o = el('option', vazio); o.value = ''; sl.appendChild(o);
      opcoes.forEach(function (t) { var op = el('option', t); op.value = t; sl.appendChild(op); });
      return sl;
    }
    pedir({ acao: 'turmas' }, 15000, function (m) {
      info.textContent = m ? '' : 'Sem conexão agora: digite turma e nome.';
      if (!m || !m.turmas || !m.turmas.length) return;
      turma = trocar(turma, lista(m.turmas, 'Escolha a turma'));
      turma.addEventListener('change', function () {
        if (!turma.value) return;
        pedir({ acao: 'nomes', turma: turma.value }, 15000, function (m2) {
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
    b.addEventListener('click', function () { despedida(); try { oRem.call(SS, K_ID); } catch (e) {} location.replace(location.pathname); });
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
    if (i < 0) { regs.push(x); i = regs.length - 1; x.__sqd = { digitado: 0, colado: 0, colagens: 0 }; }
    x.__sqdi = i; return x.__sqd;
  }
  function mandarEscrita(x) {
    clearTimeout(tEsc[x.__sqdi]);
    tEsc[x.__sqdi] = setTimeout(function () {
      var campo = (x.__sqdi + 1) + ':' + (x.name || x.id || ''), d = x.__sqd;
      por('w|' + quem() + '|' + campo, { t: 'w', campo: campo, dados: { pergunta: pergunta(x), digitado: d.digitado, colado: d.colado,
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
    if (document.visibilityState === 'hidden') { saiuEm = Date.now(); por('e|' + rnd(6), { t: 'e', tipo: 'saiu_da_aba', dados: null }); despedida(); }
    else if (saiuEm) { por('e|' + rnd(6), { t: 'e', tipo: 'voltou', dados: { ms: Date.now() - saiuEm } }); saiuEm = 0; }
  });
  window.addEventListener('pagehide', despedida);
  window.addEventListener('online', function () { agendar(200); });

  window.ServidorQuiz = {
    ativo: true, versao: 'drive',
    estudante: ID ? { turma: ID.turma, nome: ID.nome } : null, // quem entrou (turma e nome escolhidos na tela de entrada)
    identificar: function () {},
    enviar: function (tipo, dados) {
      if (!tipo) return;
      tipo = String(tipo).slice(0, 40);
      por('e|' + rnd(6), { t: 'e', tipo: tipo, dados: dados === undefined ? null : dados }, tipo === 'conclusao' ? 300 : 5000);
    }
  };

  // ------------------------------------------------------------ o Drive é a referência
  // A cada abertura, busca o que o Drive guardou deste estudante e repõe o que faltar neste Chromebook
  // (ex.: a cópia local se perdeu). Não mexe no que ainda está na fila nem no que mudou nesta página.
  function sincronizar() {
    post({ acao: 'estado', quiz: QUIZ, turma: ID.turma, nome: ID.nome }).then(function (m) {
      if (!m || !m.local || !ID) return;
      var pend = {}, pref = 's|' + quem() + '|';
      Object.keys(fila).forEach(function (k) { if (k.indexOf(pref) === 0) pend[fila[k].k] = 1; });
      if (pend['*']) return;
      var mudou = false;
      Object.keys(m.local).forEach(function (k) {
        if (k.indexOf('__sq') === 0 || pend[k] || tocadas[k] || g(k) === m.local[k]) return;
        if (s(k, m.local[k])) { chaves[k] = 1; mudou = true; }
      });
      if (!mudou) return;
      s(K_CH, JSON.stringify(chaves));
      var K_S = '__sqd_sinc:' + QUIZ, ult = 0;
      try { ult = +oGet.call(SS, K_S) || 0; oSet.call(SS, K_S, String(Date.now())); } catch (e) {}
      if (Date.now() - ult > 30000) location.replace(location.pathname); // recarrega uma vez com o que veio do Drive
    }, function () {});
  }

  // ------------------------------------------------------------ início
  var tok = (location.search.match(/[?&]t=([\w-]{6,40})/) || [])[1] || '';
  if (tok) { try { oRem.call(SS, K_ID); } catch (e) {} ID = null; }
  if (ID) { por('e|' + rnd(6), { t: 'e', tipo: 'abriu', dados: null }); quandoPronto(pilula); sincronizar(); }
  else quandoPronto(function () { telaEntrada(tok); });
  agendar(800);
})();
