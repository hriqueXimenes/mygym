'use strict';

/* ---------- estado ---------- */
const KEY = 'mygym.v1';
const LB_PER_KG = 2.20462;
const blank = () => ({ exercises: [], programs: [], activeId: null, history: [], unit: 'lb', current: null });

let S = load();
let tab = 'train';        // train | hist | cfg
let R = { v: 'root' };    // tela dentro de Configurações
let done = null;          // resumo do treino recém-concluído
let draft = null;         // peso digitado e ainda não confirmado
let H = [];               // handlers da tela atual
let rep_ = { ex: null, pt: null, y: null, m: null }; // seleção no Relatório
let lastView = '';
let lastTarget = null;
let modal = null;          // { title, text, ok, fn, type? } (type: palavra que precisa ser digitada) — confirmação na tela

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s === 'object') return Object.assign(blank(), s);
  } catch (e) { /* dados corrompidos: começa do zero */ }
  return blank();
}
const save = () => localStorage.setItem(KEY, JSON.stringify(S));

/* ---------- utilidades ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : null; };
const fmt = n => String(Math.round(n * 10) / 10).replace('.', ',');
const conv = (w, from, to) => from === to ? w : (from === 'kg' ? w * LB_PER_KG : w / LB_PER_KG);
const h = fn => H.push(fn) - 1;
/* "100 lb = 45,4 kg": o peso digitado na outra unidade */
const convText = v => {
  const n = num(v);
  if (n == null) return '';
  const other = S.unit === 'lb' ? 'kg' : 'lb';
  return `${fmt(n)} ${S.unit} = ${fmt(conv(n, S.unit, other))} ${other}`;
};
const $ = id => document.getElementById(id);
const prog = id => S.programs.find(p => p.id === id);
const exer = id => S.exercises.find(e => e.id === id);
const dayOf = (p, id) => p ? p.days.find(d => d.id === id) : undefined;
const move = (arr, i, d) => { const j = i + d; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

const head = (title, back) =>
  `<header>${back ? `<button class="back" data-c="${h(back)}" aria-label="Voltar">‹</button>` : ''}<h1>${esc(title)}</h1></header>`;
const unitSeg = (cur, on) => `<div class="seg">${['lb', 'kg'].map(u =>
  `<button class="${cur === u ? 'on' : ''}" data-c="${h(() => on(u))}">${u}</button>`).join('')}</div>`;

/* Maior peso de cada treino para um exercício, em ordem cronológica. */
function tops(exId) {
  const out = [];
  for (const s of S.history) {
    let top = null;
    for (const e of s.entries) {
      if (e.exId === exId && (!top || conv(e.w, e.unit, 'lb') > conv(top.w, top.unit, 'lb'))) top = e;
    }
    if (top) out.push({ w: top.w, unit: top.unit, name: top.name, date: s.start || s.date });
  }
  return out;
}

/* Último peso registrado e quanto mudou em relação ao treino anterior. */
function stats(exId) {
  const t = tops(exId);
  const last = t[t.length - 1], prev = t[t.length - 2];
  const delta = last && prev ? Math.round((last.w - conv(prev.w, prev.unit, last.unit)) * 10) / 10 : null;
  return { last, delta };
}

/* ---------- TREINO ---------- */
function vTrain() {
  if (done) {
    const d = done;
    return `<div class="center"><div class="eyebrow">Treino concluído</div>
      <div class="big">${esc(d.name)}</div>
      <p class="mut">${plural(d.sets, 'série registrada', 'séries registradas')}.</p>
      <div style="margin-top:28px"><button class="btn" data-c="${h(() => { done = null; })}">OK</button></div></div>`;
  }

  const c = S.current;
  if (c) {
    const p = prog(c.pid), d = dayOf(p, c.did);
    if (d) return vWorkout(d, c);
    S.current = null; save();
  }

  const goCfg = h(() => { tab = 'cfg'; R = { v: 'root' }; });
  const p = prog(S.activeId);
  if (!p) {
    return head('Treino') + `<div class="card"><div class="empty">Nenhum conjunto de séries ativo.
      Crie e ative um em Configurações.</div></div>
      <div style="margin-top:16px"><button class="btn ghost" data-c="${goCfg}">Abrir Configurações</button></div>`;
  }
  if (!p.order.length) {
    return head('Treino') + `<div class="card"><div class="empty">O conjunto “${esc(p.name)}” ainda não tem
      uma ordem de séries definida.</div></div>
      <div style="margin-top:16px"><button class="btn ghost" data-c="${h(() => { tab = 'cfg'; R = { v: 'prog', id: p.id }; })}">Definir ordem</button></div>`;
  }

  const name = i => { const d = dayOf(p, p.order[i]); return d ? d.name : '?'; };

  if (p.last == null || p.last >= p.order.length) {
    return head('Treino') + `<p class="mut" style="margin:0 4px 12px">Qual foi a última série que você fez?</p>
      <div class="card">${p.order.map((_, i) =>
        `<button class="row" style="width:100%" data-c="${h(() => { p.last = i; })}">
          <span class="n">${i + 1}</span><span class="main"><b>${esc(name(i))}</b></span></button>`).join('')}</div>
      <button class="link" data-c="${h(() => { p.last = p.order.length - 1; })}">Nenhuma — começar pela primeira</button>`;
  }

  const idx = (p.last + 1) % p.order.length;
  const d = dayOf(p, p.order[idx]);
  const items = d ? d.items : [];
  return head('Treino') + `<div class="today">
      <div class="eyebrow">Última série: ${esc(name(p.last))}</div>
      <div class="eyebrow" style="margin-top:18px">Hoje vai ser</div>
      <div class="big">${esc(name(idx))}</div></div>
    <div class="card" style="margin:14px 0 18px">${items.length ? items.map((it, i) => {
      const ex = exer(it.exId);
      return `<div class="row"><span class="n">${i + 1}</span><span class="main"><b>${esc(ex ? ex.name : '?')}</b>
        <span>${plural(it.sets, 'série', 'séries')}</span></span></div>`;
    }).join('') : '<div class="empty">Esta série ainda não tem exercícios. Adicione em Configurações.</div>'}</div>
    ${items.length ? `<button class="btn" data-c="${h(() => {
      S.current = { pid: p.id, did: d.id, idx, start: Date.now(), item: 0, set: 1, entries: [] };
      draft = null;
    })}">Iniciar treinamento</button>` : ''}
    <button class="link" data-c="${h(() => { p.last = null; })}">Corrigir a última série</button>`;
}

function finish() {
  const c = S.current;
  if (!c) return;
  const p = prog(c.pid), d = dayOf(p, c.did);
  if (c.entries.length) {
    S.history.push({ id: uid(), pid: c.pid, did: c.did, dayName: d ? d.name : '', idx: c.idx, start: c.start, date: Date.now(), entries: c.entries });
    if (p) p.last = c.idx;
    done = { name: d ? d.name : '', sets: c.entries.length };
  }
  S.current = null;
  draft = null;
}

function vWorkout(d, c) {
  if (c.item >= d.items.length) { finish(); save(); return vTrain(); }
  const it = d.items[c.item];
  const ex = exer(it.exId) || { name: '?', desc: '' };
  const st = stats(it.exId);

  // todas as séries deste exercício no último treino em que ele foi feito
  let lastSets = [], lastDate = null;
  for (let i = S.history.length - 1; i >= 0 && !lastSets.length; i--) {
    lastSets = S.history[i].entries.filter(e => e.exId === it.exId);
    lastDate = S.history[i].start || S.history[i].date;
  }
  const same = lastSets.find(e => e.set === c.set);

  let info;
  if (lastSets.length) {
    const u = st.last.unit;
    const dl = st.delta;
    const txt = dl == null ? 'Primeiro registro deste exercício.'
      : dl > 0 ? `Da última vez, foi aumentado ${fmt(dl)} ${u}.`
      : dl < 0 ? `Da última vez, foi reduzido ${fmt(-dl)} ${u}.`
      : 'Da última vez, o peso foi mantido.';
    info = `<div class="eyebrow">Última vez · ${dShort(lastDate)}</div>
      <div class="lastsets">${lastSets.map(e => `<div class="ls ${e.set === c.set ? 'cur' : ''}">
        <span class="k">Série ${e.set}</span><span class="v">${fmt(e.w)} <small>${e.unit}</small></span></div>`).join('')}</div>
      <div class="d">${txt}</div>`;
  } else if (it.w != null) {
    info = `<div class="eyebrow">Peso sugerido</div><div class="v">${fmt(it.w)} ${it.unit}</div><div class="d">Ainda sem registro anterior.</div>`;
  } else {
    info = `<div class="eyebrow">Último peso registrado</div><div class="v">—</div><div class="d">Ainda sem registro anterior.</div>`;
  }

  // sugestão para o campo: mesma série da última vez > série anterior de hoje > maior peso anterior > sugerido
  let val = draft;
  if (val == null) {
    const prev = c.entries.slice().reverse().find(e => e.exId === it.exId);
    if (same) val = fmt(conv(same.w, same.unit, S.unit));
    else if (prev) val = fmt(conv(prev.w, prev.unit, S.unit));
    else if (st.last) val = fmt(conv(st.last.w, st.last.unit, S.unit));
    else if (it.w != null) val = fmt(conv(it.w, it.unit, S.unit));
    else val = '';
  }

  let dots = '';
  for (let i = 1; i <= it.sets; i++) dots += `<span class="dot ${i < c.set ? 'ok' : i === c.set ? 'now' : ''}"></span>`;

  // botões − e +: mudam o peso de 5 em 5 sem redesenhar a tela
  const step = d => {
    const el = $('w');
    el.value = draft = fmt(Math.max(0, (num(el.value) || 0) + d));
    el.classList.remove('bad');
    $('cv').textContent = convText(el.value);
    return false;
  };
  const confirmSet = () => {
    const w = num($('w').value);
    if (w == null || w < 0) { $('w').classList.add('bad'); return false; }
    c.entries.push({ exId: it.exId, name: ex.name, set: c.set, w, unit: S.unit, t: Date.now() });
    draft = null;
    c.set++;
    if (c.set > it.sets) { c.item++; c.set = 1; }
    if (c.item >= d.items.length) finish();
  };
  const skip = () => {
    draft = $('w').value;
    modal = {
      title: 'Pular exercício?',
      text: `Tem certeza que quer pular “${ex.name}”? As séries que faltam dele não serão registradas.`,
      ok: 'Pular',
      fn: () => { draft = null; c.item++; c.set = 1; if (c.item >= d.items.length) finish(); }
    };
  };
  const end = () => {
    const msg = c.entries.length ? 'Encerrar o treino agora? O que já foi registrado fica salvo.'
      : 'Cancelar este treino? Nada foi registrado ainda.';
    if (!confirm(msg)) return false;
    finish();
  };

  return `<div class="eyebrow" style="margin-top:6px">${esc(d.name)} · exercício ${c.item + 1} de ${d.items.length}</div>
    <div class="eyebrow" style="margin-top:20px">Exercício agora</div>
    <div class="big">${esc(ex.name)}</div>
    ${ex.desc ? `<p class="mut">${esc(ex.desc)}</p>` : ''}
    <div class="stat">${info}</div>
    <div class="sets"><div class="t">Série <em>${c.set}</em> de ${it.sets}</div>${dots}</div>
    <label for="w">Peso que estou fazendo agora</label>
    <div class="wrow">
      <button class="stepb" data-c="${h(() => step(-5))}" aria-label="Diminuir 5">−</button>
      <input id="w" type="text" inputmode="decimal" autocomplete="off" value="${esc(val)}" data-i="${h(v => { draft = v; $('cv').textContent = convText(v); })}">
      <button class="stepb" data-c="${h(() => step(5))}" aria-label="Aumentar 5">+</button>
      ${unitSeg(S.unit, u => { draft = $('w').value; S.unit = u; })}
    </div>
    <p id="cv" class="conv">${esc(convText(val))}</p>
    <button class="btn" data-c="${h(confirmSet)}">Confirmar</button>
    <div class="links"><button class="link" data-c="${h(skip)}">Pular exercício</button>
    <button class="link" data-c="${h(end)}">Encerrar treino</button></div>`;
}

/* ---------- RELATÓRIO ---------- */
const dShort = ts => new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const dFull = ts => new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dayKey = d => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));

/* Gráfico de linha: maior peso por treino. pts = [{v, date}] */
function chart(pts, unit, sel) {
  const W = 320, Ht = 170, L = 40, Rt = 14, T = 26, B = 26;
  const vs = pts.map(p => p.v);
  const vmin = Math.min(...vs), vmax = Math.max(...vs);
  let lo = vmin, hi = vmax;
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.18; lo -= pad; hi += pad;
  const x = i => pts.length === 1 ? (L + W - Rt) / 2 : L + i * (W - L - Rt) / (pts.length - 1);
  const y = v => T + (hi - v) * (Ht - T - B) / (hi - lo);
  const ticks = vmin === vmax ? [vmin] : [vmin, (vmin + vmax) / 2, vmax];
  const grid = ticks.map(v => `<line x1="${L}" x2="${W - Rt}" y1="${y(v)}" y2="${y(v)}" style="stroke:var(--line)" stroke-width="1"/>
    <text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" style="fill:var(--mut)">${fmt(v)}</text>`).join('');
  const path = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
  const dots = pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="${i === sel ? 6 : 4}" stroke-width="2" style="fill:var(--acc);stroke:var(--card)"/>`).join('');
  const hits = pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="15" fill="transparent" data-c="${h(() => { rep_.pt = i; })}"/>`).join('');
  const sp = pts[sel];
  const anchor = pts.length > 1 && sel === 0 ? 'start' : pts.length > 1 && sel === pts.length - 1 ? 'end' : 'middle';
  const lx = x(sel) + (anchor === 'start' ? -5 : anchor === 'end' ? 5 : 0);
  const label = `<text x="${lx}" y="${y(sp.v) - 12}" text-anchor="${anchor}" font-size="13" font-weight="700" style="fill:var(--txt)">${fmt(sp.v)} ${unit}</text>`;
  const xl = `<text x="${L}" y="${Ht - 6}" font-size="11" style="fill:var(--mut)">${dShort(pts[0].date)}</text>` +
    (pts.length > 1 ? `<text x="${W - Rt}" y="${Ht - 6}" text-anchor="end" font-size="11" style="fill:var(--mut)">${dShort(pts[pts.length - 1].date)}</text>` : '');
  return `<svg viewBox="0 0 ${W} ${Ht}" width="100%" role="img" aria-label="Evolução do peso por treino" style="display:block">
    ${grid}<path d="${path}" fill="none" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" style="stroke:var(--acc)"/>
    ${dots}${label}${xl}${hits}</svg>`;
}

function vReport() {
  if (!S.history.length) {
    return head('Relatório') + '<div class="card"><div class="empty">Nenhum treino registrado ainda. Depois do primeiro treino, sua evolução aparece aqui.</div></div>';
  }
  const now = new Date();
  const startOf = s => s.start || s.date;
  const days = new Set(S.history.map(s => dayKey(new Date(startOf(s)))));
  const first = Math.min(...S.history.map(startOf));
  const monthCount = (yy, mm) => [...days].filter(k => k.startsWith(yy + '-' + mm + '-')).length;

  // exercícios que aparecem no histórico (o nome atual vale, se ainda existir)
  const exIds = [], names = {};
  for (const s of S.history) for (const e of s.entries) {
    if (!(e.exId in names)) exIds.push(e.exId);
    names[e.exId] = e.name;
  }
  for (const id of exIds) { const ex = exer(id); if (ex) names[id] = ex.name; }

  const series = {}, incs = [];
  for (const id of exIds) {
    const t = series[id] = tops(id);
    for (let i = 1; i < t.length; i++) {
      const from = conv(t[i - 1].w, t[i - 1].unit, t[i].unit);
      const d = Math.round((t[i].w - from) * 10) / 10;
      if (d > 0) incs.push({ date: t[i].date, name: names[id], from, to: t[i].w, unit: t[i].unit, d });
    }
  }
  incs.sort((a, b) => b.date - a.date);

  /* resumo */
  let html = head('Relatório') + `<div class="tiles">
      <div class="tile"><div class="v">${days.size}</div><div class="k">dias de treino</div></div>
      <div class="tile"><div class="v">${monthCount(now.getFullYear(), now.getMonth())}</div><div class="k">neste mês</div></div>
      <div class="tile"><div class="v">${incs.length}</div><div class="k">aumentos de carga</div></div>
    </div>
    <p class="mut sm" style="margin:10px 4px 0">Treinando desde ${dFull(first)}.</p>`;

  /* calendário */
  const yy = rep_.y == null ? now.getFullYear() : rep_.y, mm = rep_.m == null ? now.getMonth() : rep_.m;
  const shift = d => h(() => { const n = new Date(yy, mm + d, 1); rep_.y = n.getFullYear(); rep_.m = n.getMonth(); });
  const offset = new Date(yy, mm, 1).getDay(), total = new Date(yy, mm + 1, 0).getDate();
  let cells = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(d => `<span class="wd">${d}</span>`).join('');
  for (let i = 0; i < offset; i++) cells += '<span></span>';
  for (let d = 1; d <= total; d++) {
    const went = days.has(yy + '-' + mm + '-' + d);
    const today = yy === now.getFullYear() && mm === now.getMonth() && d === now.getDate();
    cells += `<span class="day ${went ? 'went' : ''} ${today ? 'today' : ''}">${d}</span>`;
  }
  const mname = new Date(yy, mm, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  html += `<h2>Dias que fui</h2><div class="card" style="padding:12px">
      <div class="calhead"><button class="ic" data-c="${shift(-1)}" aria-label="Mês anterior">‹</button>
        <div><b>${esc(mname)}</b><span class="mut sm"> · ${plural(monthCount(yy, mm), 'dia', 'dias')}</span></div>
        <button class="ic" data-c="${shift(1)}" aria-label="Próximo mês">›</button></div>
      <div class="cal">${cells}</div></div>`;

  /* evolução por exercício */
  const sel = exIds.includes(rep_.ex) ? rep_.ex : exIds[exIds.length - 1];
  const t = series[sel], unit = t[t.length - 1].unit;
  const pts = t.map(p => ({ v: Math.round(conv(p.w, p.unit, unit) * 10) / 10, date: p.date }));
  const pi = rep_.pt != null && rep_.pt < pts.length ? rep_.pt : pts.length - 1;
  const gain = Math.round((pts[pts.length - 1].v - pts[0].v) * 10) / 10;
  const pct = pts[0].v > 0 ? ` (${signed(Math.round(gain / pts[0].v * 1000) / 10)}%)` : '';
  html += `<h2>Evolução por exercício</h2><div class="card">
      <div style="padding:12px 12px 0"><select data-i="${h(v => { rep_.ex = v; rep_.pt = null; return true; })}">
        ${exIds.map(id => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${esc(names[id])}</option>`).join('')}</select></div>
      <div class="evo"><div><div class="k">Início</div><div class="v">${fmt(pts[0].v)} ${unit}</div></div>
        <div><div class="k">Atual</div><div class="v">${fmt(pts[pts.length - 1].v)} ${unit}</div></div>
        <div><div class="k">Evolução</div><div class="v ${gain > 0 ? 'up' : ''}">${signed(gain)} ${unit}</div></div></div>
      <div style="padding:0 6px">${chart(pts, unit, pi)}</div>
      <p class="mut sm" style="padding:4px 14px 14px">${dFull(pts[pi].date)}: maior peso do treino foi ${fmt(pts[pi].v)} ${unit}${pts.length > 1 ? '. Toque num ponto para ver outro dia.' : '.'}${pct && pts.length > 1 ? ` Total desde o início: ${signed(gain)} ${unit}${pct}.` : ''}</p>
    </div>`;

  /* exercícios feitos */
  html += `<h2>Exercícios que fiz</h2><div class="card">${exIds.map(id => {
    const s = series[id], u = s[s.length - 1].unit;
    const a = conv(s[0].w, s[0].unit, u), b = s[s.length - 1].w, g = Math.round((b - a) * 10) / 10;
    return `<button class="row" style="width:100%" data-c="${h(() => { rep_.ex = id; rep_.pt = null; })}">
      <span class="main"><b>${esc(names[id])}</b><span>${plural(s.length, 'treino', 'treinos')} · ${fmt(a)} → ${fmt(b)} ${u}</span></span>
      <span class="delta ${g > 0 ? 'up' : ''}">${signed(g)} ${u}</span></button>`;
  }).join('')}</div>
  <p class="mut sm" style="margin:10px 4px 0">Toque num exercício para vê-lo no gráfico acima.</p>`;

  /* aumentos de carga */
  html += `<h2>Cargas que aumentei</h2><div class="card">${incs.slice(0, 40).map(i =>
    `<div class="row"><span class="main"><b>${esc(i.name)}</b><span>${dFull(i.date)} · ${fmt(i.from)} → ${fmt(i.to)} ${i.unit}</span></span>
      <span class="delta up">+${fmt(i.d)} ${i.unit}</span></div>`).join('')
    || '<div class="empty">Ainda nenhum aumento. Aparece aqui quando você subir a carga de um exercício.</div>'}</div>`;

  /* treinos */
  html += '<h2>Treinos</h2>' + S.history.slice().reverse().map(s => {
    const groups = [];
    for (const e of s.entries) {
      let g = groups.find(x => x.exId === e.exId);
      if (!g) groups.push(g = { exId: e.exId, name: e.name, list: [] });
      g.list.push(`${fmt(e.w)} ${e.unit}`);
    }
    const st = new Date(startOf(s));
    const date = st.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
    const time = st.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const del = h(() => {
      if (!confirm('Apagar este treino do histórico?')) return false;
      S.history = S.history.filter(x => x.id !== s.id);
    });
    return `<div class="card" style="margin-bottom:12px">
      <div class="row"><span class="main"><b>${esc(s.dayName)}</b><span>${esc(date)} · iniciado às ${esc(time)}</span></span>
        <button class="ic del" data-c="${del}" aria-label="Apagar">✕</button></div>
      ${groups.map(g => `<div class="row"><span class="main"><b>${esc(g.name)}</b><span>${esc(g.list.join(' · '))}</span></span></div>`).join('')}
    </div>`;
  }).join('');
  return html;
}

/* ---------- CONFIGURAÇÕES ---------- */
function vCfg() {
  if (R.v === 'exs') return vExercises();
  if (R.v === 'ex') { const e = exer(R.id); if (e) return vExercise(e); R = { v: 'exs' }; return vExercises(); }
  if (R.v === 'prog' || R.v === 'day') {
    const p = prog(R.v === 'prog' ? R.id : R.pid);
    if (p) {
      if (R.v === 'prog') return vProgram(p);
      const d = dayOf(p, R.did);
      if (d) return vDay(p, d);
      R = { v: 'prog', id: p.id };
      return vProgram(p);
    }
    R = { v: 'root' };
  }

  const add = h(() => {
    const name = $('np').value.trim();
    if (!name) return false;
    const p = { id: uid(), name, days: [], order: [], last: null };
    S.programs.push(p);
    R = { v: 'prog', id: p.id };
  });
  return head('Configurações') + `
    <div class="card"><button class="row" style="width:100%" data-c="${h(() => { R = { v: 'exs' }; })}">
      <span class="main"><b>Exercícios</b><span>${plural(S.exercises.length, 'cadastrado', 'cadastrados')}</span></span>
      <span class="chev">›</span></button></div>
    <h2>Conjuntos de séries</h2>
    <div class="card">
      ${S.programs.map(p => {
        const on = S.activeId === p.id;
        return `<div class="row">
          <button class="main" data-c="${h(() => { R = { v: 'prog', id: p.id }; })}">
            <b>${esc(p.name)}${on ? '<span class="badge">ATIVO</span>' : ''}</b>
            <span>${plural(p.days.length, 'série', 'séries')} · ordem com ${p.order.length}</span></button>
          <button class="sw ${on ? 'on' : ''}" data-c="${h(() => { S.activeId = on ? null : p.id; })}" aria-label="Ativar"></button>
        </div>`;
      }).join('') || '<div class="empty">Nenhum conjunto criado.</div>'}
      <div class="inline" style="border-top:1px solid var(--line)">
        <input id="np" type="text" placeholder="Novo conjunto (ex.: Conjunto 1)">
        <button class="btn small" data-c="${add}">Criar</button></div>
    </div>
    <p class="mut sm" style="margin:10px 4px">Apenas um conjunto fica ativo por vez.</p>
    <h2>Dados</h2>
    <button class="btn danger" style="margin-bottom:10px" data-c="${h(() => {
      modal = {
        title: 'Limpar apenas treinos?',
        text: 'Isso apaga os treinos feitos e o relatório. Exercícios e conjuntos de séries continuam. Não dá para desfazer.',
        ok: 'Apagar treinos', type: 'mygym',
        fn: () => {
          S.history = []; S.current = null;
          for (const p of S.programs) p.last = null; // sem histórico, o app pergunta de novo a última série
          done = null; draft = null; rep_ = { ex: null, pt: null, y: null, m: null };
        }
      };
    })}">Limpar apenas treinos</button>
    <button class="btn danger" data-c="${h(() => {
      modal = {
        title: 'Limpar tudo?',
        text: 'Isso apaga exercícios, conjuntos de séries, treinos e todo o relatório deste aparelho. Não dá para desfazer.',
        ok: 'Apagar tudo', type: 'mygym',
        fn: () => { S = blank(); done = null; draft = null; rep_ = { ex: null, pt: null, y: null, m: null }; R = { v: 'root' }; }
      };
    })}">Limpar tudo</button>`;
}

function vExercises() {
  const add = h(() => {
    const name = $('en').value.trim();
    if (!name) return false;
    S.exercises.push({ id: uid(), name, desc: $('ed').value.trim() });
  });
  return head('Exercícios', () => { R = { v: 'root' }; }) + `
    <div class="card">${S.exercises.map(e =>
      `<button class="row" style="width:100%" data-c="${h(() => { R = { v: 'ex', id: e.id }; })}">
        <span class="main"><b>${esc(e.name)}</b>${e.desc ? `<span>${esc(e.desc)}</span>` : ''}</span><span class="chev">›</span></button>`
    ).join('') || '<div class="empty">Nenhum exercício cadastrado.</div>'}</div>
    <h2>Novo exercício</h2>
    <div class="card"><div class="form">
      <div><label for="en">Nome</label><input id="en" type="text" placeholder="ex.: Supino reto"></div>
      <div><label for="ed">Descrição</label><textarea id="ed" placeholder="Opcional"></textarea></div>
      <button class="btn" data-c="${add}">Adicionar</button>
    </div></div>`;
}

function vExercise(e) {
  const del = h(() => {
    if (!confirm(`Apagar “${e.name}”? Ele também sai das séries onde está.`)) return false;
    S.exercises = S.exercises.filter(x => x.id !== e.id);
    for (const p of S.programs) for (const d of p.days) d.items = d.items.filter(it => it.exId !== e.id);
    R = { v: 'exs' };
  });
  return head('Exercício', () => { R = { v: 'exs' }; }) + `
    <div class="card"><div class="form">
      <div><label>Nome</label><input type="text" value="${esc(e.name)}" data-i="${h(v => { e.name = v; })}"></div>
      <div><label>Descrição</label><textarea data-i="${h(v => { e.desc = v; })}">${esc(e.desc)}</textarea></div>
    </div></div>
    <div style="margin-top:18px"><button class="btn danger" data-c="${del}">Apagar exercício</button></div>`;
}

function vProgram(p) {
  const on = S.activeId === p.id;
  const dn = id => { const d = dayOf(p, id); return d ? d.name : '?'; };
  const addDay = h(() => {
    const name = $('nd').value.trim();
    if (!name) return false;
    p.days.push({ id: uid(), name, items: [] });
  });
  const delProg = h(() => {
    if (!confirm(`Apagar o conjunto “${p.name}”?`)) return false;
    S.programs = S.programs.filter(x => x.id !== p.id);
    if (S.activeId === p.id) S.activeId = null;
    R = { v: 'root' };
  });
  // Mudar a ordem invalida a posição da "última série": o app pergunta de novo.
  const reorder = fn => h(() => { fn(); p.last = null; });

  return head(p.name || 'Conjunto', () => { R = { v: 'root' }; }) + `
    <div class="card">
      <div class="form"><div><label>Nome do conjunto</label>
        <input type="text" value="${esc(p.name)}" data-i="${h(v => { p.name = v; })}"></div></div>
      <div class="row"><span class="main"><b>Conjunto ativo</b><span>Usado em “Treino”</span></span>
        <button class="sw ${on ? 'on' : ''}" data-c="${h(() => { S.activeId = on ? null : p.id; })}" aria-label="Ativar"></button></div>
    </div>

    <h2>Séries</h2>
    <div class="card">
      ${p.days.map(d => `<div class="row">
        <button class="main" data-c="${h(() => { R = { v: 'day', pid: p.id, did: d.id }; })}">
          <b>${esc(d.name)}</b><span>${plural(d.items.length, 'exercício', 'exercícios')}</span></button>
        <span class="chev">›</span></div>`).join('') || '<div class="empty">Nenhuma série. Ex.: Pull, Push, LegsA, LegsB.</div>'}
      <div class="inline" style="border-top:1px solid var(--line)">
        <input id="nd" type="text" placeholder="Nova série (ex.: Pull)">
        <button class="btn small" data-c="${addDay}">Adicionar</button></div>
    </div>

    <h2>Ordem das séries</h2>
    <div class="card">
      ${p.order.map((id, i) => `<div class="row">
        <span class="n">${i + 1}</span><span class="main"><b>${esc(dn(id))}</b></span>
        <button class="ic" ${i === 0 ? 'disabled' : ''} data-c="${reorder(() => move(p.order, i, -1))}" aria-label="Subir">↑</button>
        <button class="ic" ${i === p.order.length - 1 ? 'disabled' : ''} data-c="${reorder(() => move(p.order, i, 1))}" aria-label="Descer">↓</button>
        <button class="ic del" data-c="${reorder(() => p.order.splice(i, 1))}" aria-label="Remover">✕</button>
      </div>`).join('') || '<div class="empty">Toque nas séries abaixo para montar a ordem.</div>'}
      ${p.days.length ? `<div class="chips" style="border-top:1px solid var(--line)">${p.days.map(d =>
        `<button class="chip" data-c="${reorder(() => p.order.push(d.id))}">+ ${esc(d.name)}</button>`).join('')}</div>` : ''}
    </div>
    <p class="mut sm" style="margin:10px 4px">Ao chegar ao fim, a ordem recomeça do início.</p>
    <div style="margin-top:18px"><button class="btn danger" data-c="${delProg}">Apagar conjunto</button></div>`;
}

function vDay(p, d) {
  const add = h(() => {
    const exId = $('ax').value;
    if (!exId) return false;
    d.items.push({ exId, sets: 3, w: null, unit: S.unit });
  });
  const del = h(() => {
    if (!confirm(`Apagar a série “${d.name}”?`)) return false;
    p.days = p.days.filter(x => x.id !== d.id);
    if (p.order.includes(d.id)) { p.order = p.order.filter(id => id !== d.id); p.last = null; }
    R = { v: 'prog', id: p.id };
  });

  return head(d.name || 'Série', () => { R = { v: 'prog', id: p.id }; }) + `
    <div class="card"><div class="form"><div><label>Nome da série</label>
      <input type="text" value="${esc(d.name)}" data-i="${h(v => { d.name = v; })}"></div></div></div>

    <h2>Exercícios da série</h2>
    <div class="card">
      ${d.items.map((it, i) => {
        const ex = exer(it.exId);
        return `<div style="border-top:${i ? '1px solid var(--line)' : '0'}">
          <div class="row" style="border-top:0;padding-bottom:6px">
            <span class="n">${i + 1}</span><span class="main"><b>${esc(ex ? ex.name : '?')}</b></span>
            <button class="ic" ${i === 0 ? 'disabled' : ''} data-c="${h(() => move(d.items, i, -1))}" aria-label="Subir">↑</button>
            <button class="ic" ${i === d.items.length - 1 ? 'disabled' : ''} data-c="${h(() => move(d.items, i, 1))}" aria-label="Descer">↓</button>
            <button class="ic del" data-c="${h(() => d.items.splice(i, 1))}" aria-label="Remover">✕</button>
          </div>
          <div class="grid3" style="padding:0 14px 14px">
            <div><label>Séries</label><input type="text" inputmode="numeric" value="${it.sets}"
              data-i="${h(v => { const n = parseInt(v, 10); it.sets = n > 0 ? n : 1; })}"></div>
            <div><label>Peso sugerido</label><input type="text" inputmode="decimal" placeholder="—"
              value="${it.w == null ? '' : fmt(it.w)}" data-i="${h(v => { it.w = num(v); })}"></div>
            <div><label>Unidade</label><select data-i="${h(v => { it.unit = v; })}">
              <option value="lb" ${it.unit === 'lb' ? 'selected' : ''}>lb</option>
              <option value="kg" ${it.unit === 'kg' ? 'selected' : ''}>kg</option></select></div>
          </div></div>`;
      }).join('') || '<div class="empty">Nenhum exercício nesta série.</div>'}
      ${S.exercises.length ? `<div class="inline" style="border-top:1px solid var(--line)">
        <select id="ax">${S.exercises.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select>
        <button class="btn small" data-c="${add}">Adicionar</button></div>`
      : `<div class="empty" style="border-top:1px solid var(--line)">Cadastre exercícios primeiro em Configurações › Exercícios.</div>`}
    </div>
    <div style="margin-top:18px"><button class="btn danger" data-c="${del}">Apagar série</button></div>`;
}

/* ---------- render e eventos ---------- */
function render() {
  H = [];
  let html = tab === 'train' ? vTrain() : tab === 'hist' ? vReport() : vCfg();
  if (modal) {
    const m = modal;
    html += `<div class="overlay" data-c="${h(el => { if (el !== lastTarget) return false; modal = null; })}">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="mt">${esc(m.title)}</div><p class="mut">${esc(m.text)}</p>
        ${m.type ? `<div><label for="mc">Se realmente quer deletar, digite: <b style="color:var(--txt)">${esc(m.type)}</b></label>
          <input id="mc" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"
            placeholder="${esc(m.type)}" data-i="${h(() => {})}"></div>` : ''}
        <button class="btn del" data-c="${h(() => {
          if (m.type && $('mc').value.trim().toLowerCase() !== m.type) { $('mc').classList.add('bad'); return false; }
          modal = null; m.fn();
        })}">${esc(m.ok)}</button>
        <button class="btn ghost" data-c="${h(() => { modal = null; })}">Cancelar</button>
      </div></div>`;
  }
  $('app').innerHTML = html;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  const view = tab + '/' + (tab === 'cfg' ? R.v : '') + '/' + (S.current ? S.current.item : '');
  if (view !== lastView) window.scrollTo(0, 0);
  lastView = view;
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab]');
  if (t) { tab = t.dataset.tab; if (tab === 'cfg') R = { v: 'root' }; render(); return; }
  lastTarget = e.target;
  const el = e.target.closest('[data-c]');
  if (!el || el.disabled) return;
  const fn = H[el.dataset.c];
  if (fn && fn(el) !== false) { save(); render(); }
});

document.addEventListener('input', e => {
  const el = e.target.closest('[data-i]');
  if (!el) return;
  el.classList.remove('bad');
  const fn = H[el.dataset.i];
  if (fn) { const again = fn(el.value, el); save(); if (again === true) render(); }
});

// Ao tocar no campo de peso, seleciona tudo: digitar já substitui o valor sugerido.
document.addEventListener('focusin', e => {
  const el = e.target;
  if (el.id !== 'w') return;
  setTimeout(() => { try { el.setSelectionRange(0, el.value.length); } catch (err) { el.select(); } }, 0);
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

render();
