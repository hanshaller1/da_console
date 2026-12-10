import { MODULES, DEFAULTS, describe, PARAM_MODULE } from '../js/meta.js';
import { FACTORY } from '../js/presets.js';
import { buildColumns, renderColumns, createVisuals } from '../js/rack.js';
import { normalizeState, statePatch } from './state.mjs';

async function openRack() {
  const host = await window.phasefxHost;
  if (!host || host.placement !== 'send') return;

  const $ = id => document.getElementById(id);
  const pedal = $('pedal');
  const columns = $('columns');
  const order = $('order');
  const preset = $('preset');
  let patch = normalizeState(host.getState());
  let shift = false, setup = null, level = 0, closed = false;
  let redraw = 0, animation = 0, infoTimer = 0, currentEdit;
  let out, stopMeter;
  const held = new Map();

  function idleInfo() {
    $('infoMain').textContent = 'DA CONSOLE';
    $('infoSub').textContent = setup
      ? 'Module in Signalreihenfolge wählen (' + setup.length + '/4)'
      : host.location + ' · Return in PHASE';
  }

  function info(main, sub) {
    $('infoMain').textContent = main;
    $('infoSub').textContent = sub;
    clearTimeout(infoTimer);
    infoTimer = setTimeout(idleInfo, 3000);
  }

  function showParameter(key) {
    const [label, value] = describe(key, patch.params[key], patch.effects);
    const module = PARAM_MODULE[key];
    info(label + ' · ' + value, module === null ? host.location : MODULES[module].name);
  }

  function endEdit(gesture = currentEdit) {
    if (!currentEdit || currentEdit !== gesture) return;
    currentEdit = undefined;
    host.endEdit();
  }

  function change(next, gesture = {}) {
    if (closed) return false;
    if (currentEdit !== gesture) {
      endEdit();
      host.beginEdit();
      currentEdit = gesture;
    }
    patch = next;
    host.setState(next);
    scheduleRender();
    return true;
  }

  function changeOnce(next) {
    const gesture = {};
    change(next, gesture);
    endEdit(gesture);
  }

  const activeKey = def => shift ? def.s : def.p;
  function setParam(key, value, gesture) {
    if (key === 'mix' || value === patch.params[key]) return;
    const next = { ...patch, params: { ...patch.params, [key]: value } };
    if (gesture) change(next, gesture);
    else changeOnce(next);
    showParameter(key);
  }

  const knobs = buildColumns(columns, def => {
    let drag;
    return {
      onInput(value) { setParam(drag?.key ?? activeKey(def), value, drag); },
      onGrab() {
        const key = activeKey(def);
        if (key === 'mix') return;
        drag ??= { key };
        showParameter(drag.key);
      },
      onRelease() { if (drag) endEdit(drag); drag = undefined; },
      onReset() { const key = activeKey(def); setParam(key, DEFAULTS[key]); },
    };
  });

  function selectModule(module) {
    if (setup) {
      if (setup.includes(module)) return;
      setup = [...setup, module];
      if (setup.length === MODULES.length) {
        const order = setup;
        setup = null;
        if (order.some((id, i) => id !== patch.order[i])) changeOnce({ ...patch, order });
      }
      idleInfo();
      scheduleRender();
      return;
    }
    const effects = patch.effects.slice();
    const bypassed = patch.bypassed.slice();
    effects[module] = (effects[module] + 1) % MODULES[module].effects.length;
    bypassed[module] = false;
    changeOnce({ ...patch, effects, bypassed });
    const effect = MODULES[module].effects[effects[module]];
    info(MODULES[module].name + ' · ' + effect.name, effect.desc);
  }

  function bypassModule(module) {
    const bypassed = patch.bypassed.slice();
    bypassed[module] = !bypassed[module];
    changeOnce({ ...patch, bypassed });
    const active = MODULES[module].effects[patch.effects[module]].name;
    info(MODULES[module].name + ' · ' + (bypassed[module] ? 'AUS' : 'AN'), active);
  }

  function toggleShift() {
    shift = !shift;
    scheduleRender();
  }

  function toggleSetup() {
    setup = setup ? null : [];
    clearTimeout(infoTimer);
    idleInfo();
    scheduleRender();
  }
  $('shift').addEventListener('click', toggleShift);
  $('setup').addEventListener('click', toggleSetup);

  const buttons = [...columns.querySelectorAll('.modbtn')];
  function press(module) {
    if (held.has(module)) return;
    const button = buttons[module];
    button.classList.add('down');
    const entry = { consumed: false };
    if (held.size === 1) {
      const [other, previous] = held.entries().next().value;
      const combo = [module, other].sort().join(',');
      if (!previous.consumed && (combo === '0,1' || combo === '0,3')) {
        clearTimeout(previous.timer);
        previous.consumed = entry.consumed = true;
        if (combo === '0,1') toggleShift();
        else toggleSetup();
      }
    }
    if (!entry.consumed && !setup) {
      entry.timer = setTimeout(() => {
        if (setup) return;
        entry.consumed = true;
        bypassModule(module);
      }, 550);
    }
    held.set(module, entry);
  }

  function release(module, cancelled = false) {
    const entry = held.get(module);
    if (!entry) return;
    held.delete(module);
    clearTimeout(entry.timer);
    buttons[module].classList.remove('down');
    if (!cancelled && !entry.consumed) selectModule(module);
  }

  for (const [module, button] of buttons.entries()) {
    button.title = 'Kurz drücken: nächster Modus · Halten: An/Aus · Taste ' + (module + 1);
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.focus({ preventScroll: true });
      button.setPointerCapture(event.pointerId);
      press(module);
    });
    button.addEventListener('pointerup', () => release(module));
    button.addEventListener('pointercancel', () => release(module, true));
    button.addEventListener('lostpointercapture', () => release(module, true));
    button.addEventListener('contextmenu', event => event.preventDefault());
    button.addEventListener('click', event => { if (!event.detail) selectModule(module); });
  }

  function onModuleKey(event) {
    if (!/^[1-4]$/.test(event.key)) return;
    const module = Number(event.key) - 1;
    if (event.type === 'keyup') {
      release(module);
    } else {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input, select, textarea')) return;
      event.preventDefault();
      press(module);
    }
  }
  document.addEventListener('keydown', onModuleKey);
  document.addEventListener('keyup', onModuleKey);
  const releaseAll = () => { for (const module of held.keys()) release(module, true); };
  window.addEventListener('blur', releaseAll);

  for (const [index, item] of FACTORY.entries()) preset.add(new Option(item.name, index));
  preset.addEventListener('change', () => {
    if (!preset.value) return;
    const choice = FACTORY[Number(preset.value)];
    preset.value = '';
    setup = null;
    const next = normalizeState(choice);
    next.params.mix = patch.params.mix;
    if (statePatch(next, patch)) changeOnce(next);
    info(choice.name, next.order.map(module => MODULES[module].effects[next.effects[module]].name).join(' → '));
    scheduleRender();
  });

  function render() {
    redraw = 0;
    pedal.classList.toggle('shift', shift);
    pedal.classList.toggle('setup', !!setup);
    $('shift').setAttribute('aria-pressed', String(shift));
    $('setup').setAttribute('aria-pressed', String(!!setup));
    renderColumns(columns, order, { ...patch, setup });
    for (const [module, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(!patch.bypassed[module]));
      const effect = MODULES[module].effects[patch.effects[module]];
      button.setAttribute('aria-label', MODULES[module].name + ' · ' + effect.name);
    }
    for (const knob of knobs) {
      const key = activeKey(knob.def);
      const value = key === 'mix' ? 1 : patch.params[key];
      const [label, text] = describe(key, value, patch.effects);
      knob.set(value);
      knob.el.setAttribute('aria-label', label);
      knob.el.setAttribute('aria-valuetext', text);
      knob.el.setAttribute('aria-disabled', String(key === 'mix'));
      knob.el.tabIndex = key === 'mix' ? -1 : 0;
    }
  }
  function scheduleRender() { if (!redraw) redraw = requestAnimationFrame(render); }

  function meter(data) {
    const toWidth = value => Math.min(100, Math.max(0, (20 * Math.log10(value + 1e-6) + 48) / 48 * 100)) + '%';
    $('meterIn').style.width = toWidth(data.in);
    $('meterOut').style.width = toWidth(data.out);
    level += (Math.min(1, data.out * 1.6) - level) * 0.2;
  }
  function watchMonitor(monitor) {
    stopMeter?.();
    out = monitor?.analysers?.()?.out;
    stopMeter = monitor?.subscribe(meter);
    if (!monitor) { meter({ in: 0, out: 0 }); level = 0; }
  }

  const visuals = createVisuals($('art'), $('scope'));
  let last = performance.now();
  function frame(time) {
    animation = requestAnimationFrame(frame);
    visuals.drawArt(Math.min(0.1, (time - last) / 1000), { ...patch, level });
    visuals.drawScope(out);
    last = time;
  }

  $('unhosted').hidden = true;
  document.querySelector('.hosted').hidden = false;
  idleInfo();
  render();
  const stopState = host.subscribeState(next => { patch = normalizeState(next); scheduleRender(); });
  const stopMonitor = host.subscribeMonitor(watchMonitor);
  watchMonitor(host.monitor());
  animation = requestAnimationFrame(frame);
  window.addEventListener('pagehide', () => {
    closed = true;
    releaseAll();
    endEdit();
    stopState();
    stopMonitor();
    stopMeter?.();
    for (const knob of knobs) knob.dispose();
    clearTimeout(infoTimer);
    cancelAnimationFrame(redraw);
    cancelAnimationFrame(animation);
  }, { once: true });
}
void openRack();
