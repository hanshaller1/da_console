import { MODULES } from '../js/meta.js';
import { FACTORY, sanitizePreset } from '../js/presets.js';

export function normalizeState(state) {
  const { params, effects, bypassed, order } = sanitizePreset(state) ?? sanitizePreset(FACTORY[0]);
  return { format: 'da-console', version: 1, params, effects, bypassed, order };
}

const defaults = normalizeState();
const controls = MODULES.flatMap(({ id, name, effects }, module) => {
  const label = name[0] + name.slice(1).toLowerCase();
  return [
    { key: id + 'On', label, min: 0, max: 1, default: Number(!defaults.bypassed[module]),
      options: [{ value: 0, label: 'Off' }, { value: 1, label: 'On' }], button: true, event: true, module },
    { key: id + 'Mode', label: label + ' Mode', min: 0, max: effects.length - 1, default: defaults.effects[module],
      options: effects.map(({ name }, value) => ({ value, label: name })), event: true, module },
  ];
});
const byKey = new Map(controls.map(control => [control.key, control]));

export const stateControls = {
  parameters: controls.map(({ module, ...parameter }) => parameter),
  read(state) {
    const { effects, bypassed } = normalizeState(state);
    return Object.fromEntries(controls.map(({ key, button, module }) =>
      [key, button ? Number(!bypassed[module]) : effects[module]]));
  },
  write(state, key, value) {
    const control = byKey.get(key);
    if (!control || !Number.isFinite(value)) return state;
    const next = normalizeState(state);
    const { module, button, min, max } = control;
    const clipped = Math.min(max, Math.max(min, Math.round(value)));
    if (button) next.bypassed[module] = clipped === 0;
    else next.effects[module] = clipped;
    return next;
  },
};

function diff(values, previous) {
  const changed = Object.entries(values).filter(([key, value]) => value !== previous[key]);
  return changed.length ? Object.fromEntries(changed) : undefined;
}

export function statePatch(next, previous) {
  if (!previous) return { params: next.params, effects: next.effects, bypassed: next.bypassed, order: next.order };
  const params = diff(next.params, previous.params);
  const effects = diff(next.effects, previous.effects);
  const bypassed = diff(next.bypassed, previous.bypassed);
  const order = next.order.some((module, i) => module !== previous.order[i]) ? next.order : undefined;
  if (params || effects || bypassed || order) return { params, effects, bypassed, order };
}
