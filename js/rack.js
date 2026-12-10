import { MODULES, KNOBS } from './meta.js';
import { Knob } from './knob.js';

export function buildColumns(cols, bindings) {
  const knobs = [];
  for (let c = 0; c < 4; c++) {
    const col = document.createElement('div');
    col.className = 'col';
    col.dataset.m = c;
    for (let r = 0; r < 2; r++) {
      const def = KNOBS.find((k) => k.col === c && k.row === r);
      const slot = document.createElement('div');
      slot.className = 'kslot';
      const el = document.createElement('div');
      slot.appendChild(el);
      const lab = document.createElement('div');
      lab.className = 'klabel';
      lab.innerHTML = `<span class="p">${def.label}</span><span class="s">${def.sub}</span>`;
      slot.appendChild(lab);
      col.appendChild(slot);
      const { onReset, ...handlers } = bindings(def);
      const knob = new Knob(el, { ...handlers, onReset: () => onReset(knob) });
      knob.def = def;
      knobs.push(knob);
    }
    const mod = document.createElement('div');
    mod.className = 'mod';
    mod.innerHTML = `
      <button class="modbtn" data-m="${c}" aria-label="${MODULES[c].name}"><span class="mod-led"></span><span class="mod-key">${MODULES[c].key}</span></button>
      <div class="mod-name">${MODULES[c].name}</div>
      <div class="mod-fx"></div>
      <div class="dots">${MODULES[c].effects.map((e, i) => `<i data-i="${i}" title="${e.name}"></i>`).join('')}</div>`;
    col.appendChild(mod);
    cols.appendChild(col);
  }
  return knobs;
}

export function renderColumns(columns, order, state) {
  const $ = (selector, root) => root.querySelector(selector);
  const $$ = (selector, root) => [...root.querySelectorAll(selector)];
  columns.querySelectorAll('.col').forEach((col, m) => {
    const fx = MODULES[m].effects[state.effects[m]];
    col.style.setProperty('--fx', fx.color);
    col.classList.toggle('off', state.bypassed[m]);
    $('.mod-fx', col).textContent = fx.name;
    $$('.dots i', col).forEach((d, i) => d.classList.toggle('on', i === state.effects[m]));
    const btn = $('.modbtn', col);
    const pick = state.setup ? state.setup.indexOf(m) : -1;
    btn.dataset.pick = pick >= 0 ? pick + 1 : '';
  });

  order.innerHTML = state.order.map((m, i) => {
    const fx = MODULES[m].effects[state.effects[m]];
    return `${i ? '<span class="arrow">→</span>' : ''}<span class="chip${state.bypassed[m] ? ' off' : ''}" style="--fx:${fx.color}">${MODULES[m].name.slice(0, 4)} · ${fx.name}</span>`;
  }).join('');
}

export function createVisuals(art, scope) {
  const actx = art.getContext('2d');
  const sctx = scope.getContext('2d');
  const blobs = [0, 1, 2, 3].map((i) => ({ x: 0.15 + i * 0.23, y: 0.35 + (i % 2) * 0.3, vx: (Math.random() - 0.5) * 0.02, vy: (Math.random() - 0.5) * 0.02, r: 0.35 }));
  let scopeData = null;

  function fitCanvas(c) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  }

  function drawArt(dt, state) {
    fitCanvas(art);
    const w = art.width, h = art.height;
    actx.globalCompositeOperation = 'source-over';
    actx.fillStyle = '#12142a';
    actx.fillRect(0, 0, w, h);
    actx.globalCompositeOperation = 'lighter';
    const lvl = state.bypass ? 0 : state.level;
    blobs.forEach((b, m) => {
      const speed = 0.4 + lvl * 3;
      b.x += b.vx * dt * speed; b.y += b.vy * dt * speed;
      if (b.x < 0.05 || b.x > 0.95) b.vx *= -1;
      if (b.y < 0.05 || b.y > 0.95) b.vy *= -1;
      const off = state.bypassed[m];
      const color = MODULES[m].effects[state.effects[m]].color;
      const r = Math.max(w, h) * (b.r + lvl * 0.15);
      const g = actx.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, r);
      g.addColorStop(0, hexA(color, off ? 0.05 : 0.26 + lvl * 0.22));
      g.addColorStop(1, hexA(color, 0));
      actx.fillStyle = g;
      actx.fillRect(0, 0, w, h);
    });
  }
  const hexA = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
  };

  function drawScope(an) {
    fitCanvas(scope);
    const w = scope.width, h = scope.height;
    sctx.clearRect(0, 0, w, h);
    if (!an) return;
    if (scopeData?.an !== an) scopeData = null;
    if (!scopeData) scopeData = { an, t: new Float32Array(an.fftSize), f: new Uint8Array(an.frequencyBinCount) };
    an.getByteFrequencyData(scopeData.f);
    const bins = 64;
    for (let i = 0; i < bins; i++) {
      const idx = Math.floor(Math.pow(i / bins, 2) * scopeData.f.length * 0.7);
      const v = scopeData.f[idx] / 255;
      const bw = w / bins;
      sctx.fillStyle = `hsla(${200 + i * 2.5}, 90%, 62%, 0.55)`;
      sctx.fillRect(i * bw, h - v * h, bw - 1, v * h);
    }
    an.getFloatTimeDomainData(scopeData.t);
    sctx.strokeStyle = 'rgba(255,255,255,0.9)';
    sctx.lineWidth = Math.max(1, w / 400);
    sctx.beginPath();
    for (let i = 0; i < scopeData.t.length; i += 2) {
      const x = (i / scopeData.t.length) * w, y = h / 2 - scopeData.t[i] * h * 0.45;
      i ? sctx.lineTo(x, y) : sctx.moveTo(x, y);
    }
    sctx.stroke();
  }

  return { drawArt, drawScope };
}
