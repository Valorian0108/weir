// Visual preview only. The state buttons switch between static compositions.
const root = document.documentElement;
const stateButtons = Array.from(document.querySelectorAll("[data-set]"));

for (const button of stateButtons) {
  button.addEventListener("click", () => {
    const state = button.dataset.set;
    if (!state) {
      return;
    }
    root.dataset.state = state;
    for (const other of stateButtons) {
      const active = other === button;
      other.classList.toggle("is-active", active);
      other.setAttribute("aria-pressed", String(active));
    }
  });
}

// The real last 60 WIF samples from the collector, 2026-12-07 12:25 UTC.
const prices = [
  0.1258902626, 0.1258902626, 0.1258902626, 0.1259340233, 0.1259340233,
  0.1259340233, 0.1260876864, 0.1261175526, 0.1261175526, 0.1257392837,
  0.1261323524, 0.1261323524, 0.12639608, 0.1256118762, 0.126232016,
  0.126232016, 0.1258839652, 0.1265095925, 0.126211219, 0.126211219,
  0.126211219, 0.126211219, 0.126211219, 0.126211219, 0.126211219,
  0.126211219, 0.126211219, 0.126211219, 0.126211219, 0.126211219,
  0.126211219, 0.1254287293, 0.1254287293, 0.1254075433, 0.1253656531,
  0.1253158746, 0.1253158746, 0.1253158746, 0.1253158746, 0.1253158746,
  0.1253158746, 0.1253200544, 0.1253200544, 0.1253200544, 0.1253200544,
  0.1249644367, 0.1249644367, 0.1249644367, 0.1249644367, 0.12516283,
  0.1251570936, 0.1250941101, 0.1250708827, 0.125061954, 0.1249669249,
  0.124936973, 0.124936973, 0.124936973, 0.124936973, 0.124936973,
];

const line = document.querySelector(".spark-line");
const dot = document.querySelector(".spark-dot");

if (line && prices.length > 1) {
  const minimum = Math.min(...prices);
  const maximum = Math.max(...prices);
  const range = maximum - minimum || 1;
  const coords = prices.map((value, index) => {
    const x = (index / (prices.length - 1)) * 320;
    const y = 4 + (1 - (value - minimum) / range) * 36;
    return [x, y];
  });

  line.setAttribute(
    "points",
    coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" "),
  );

  if (dot) {
    const [x, y] = coords[coords.length - 1];
    dot.setAttribute("cx", x.toFixed(1));
    dot.setAttribute("cy", y.toFixed(1));
  }
}