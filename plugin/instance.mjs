import { normalizeState, statePatch } from './state.mjs';

export function create(context, { processor, wet = false, state }) {
  let current = normalizeState(state);
  const node = new AudioWorkletNode(context, processor, {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2],
    channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers',
    processorOptions: { hosted: true, wet, init: statePatch(current) },
  });
  const live = typeof context.startRendering !== 'function';
  const listeners = new Set();
  let disposed = false;
  let analyser;
  node.port.onmessage = ({ data }) => {
    if (data?.type === 'meter') for (const listener of listeners) listener(data);
  };
  const monitor = {
    subscribe(listener) {
      if (disposed) return () => {};
      if (!listeners.size) node.port.postMessage({ type: 'monitor', enabled: true });
      listeners.add(listener);
      return () => {
        if (listeners.delete(listener) && !listeners.size && !disposed) {
          node.port.postMessage({ type: 'monitor', enabled: false });
        }
      };
    },
    analysers() {
      if (disposed) return;
      if (!analyser) {
        analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        node.connect(analyser);
      }
      return { out: analyser };
    },
  };
  return {
    input: node, output: node, parameters: new Map(),
    setTempo() {}, // Delay time and modulation rate are free-running knobs.
    align() {},
    setState(state) {
      if (disposed) return;
      const next = normalizeState(state);
      const patch = statePatch(next, current);
      if (patch) node.port.postMessage({ type: 'state', patch });
      current = next;
    },
    monitor() { return live && !disposed ? monitor : undefined; },
    dispose() {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      node.port.onmessage = null;
      node.port.postMessage({ type: 'dispose' });
      node.disconnect();
      analyser?.disconnect();
      analyser = undefined;
    }
  };
}
