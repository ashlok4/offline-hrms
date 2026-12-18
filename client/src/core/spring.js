// Spring + gesture helpers (Apple "Designing Fluid Interfaces"), no dependencies.
// Critically damped by default (damping ratio 1.0); `response` is seconds (period of the undamped spring).

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Where a flick at `velocity` (px/s) would come to rest, using scroll-style exponential decay.
export function project(velocity, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

// Progressive resistance past a bound; real things slow before they stop.
export function rubberband(overshoot, dimension, constant = 0.55) {
  const o = Math.abs(overshoot);
  return Math.sign(overshoot) * ((o * dimension * constant) / (dimension + constant * o));
}

// Animate a number from its CURRENT value to `to`, inheriting `velocity` (units/s).
// Returns { cancel(): current value } so a new gesture can grab it mid-flight and continue from there.
export function springTo({ from, to, velocity = 0, response = 0.4, damping = 1, onUpdate, onDone }) {
  if (reducedMotion()) { onUpdate(to); onDone?.(); return { cancel: () => to }; }
  const w = (2 * Math.PI) / response;
  const k = w * w;
  const c = 2 * damping * w;
  let x = from;
  let v = velocity;
  let last = performance.now();
  let raf = 0;
  let live = true;
  const step = (now) => {
    let dt = Math.min((now - last) / 1000, 1 / 30);
    last = now;
    // semi-implicit Euler with small substeps for stability
    const n = Math.ceil(dt / 0.004);
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      v += (-k * (x - to) - c * v) * h;
      x += v * h;
    }
    if (Math.abs(x - to) < 0.2 && Math.abs(v) < 4) { x = to; live = false; onUpdate(x); onDone?.(); return; }
    onUpdate(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return { cancel: () => { if (live) cancelAnimationFrame(raf); live = false; return x; } };
}
