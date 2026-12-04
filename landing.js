const el = (id) => document.getElementById(id);

for (const e of document.querySelectorAll("[data-open]")) e.hidden = !window.CONFIG.api;
for (const e of document.querySelectorAll("[data-closed]")) e.hidden = !!window.CONFIG.api;

growFlowers(el("hero"), [
  { text: "I call my grandmother every Sunday, and I still can't whistle.", x: .8, y: .7, size: .62 },
  { text: "Sam plays cello badly", x: .46, y: .42, size: .86 },
]);
growFlowers(el("noor"), [{ text: "Noor repairs old radios", x: .5, y: .42, size: .98 }]);
growFlowers(el("garden"), ["Ana and the sea", "Noor repairs old radios", "long walks with my dog", "I get up early to swim", "Ben bakes bread on Sundays", "gardens and jazz", "Sam plays cello badly"]
  .map((text, i) => ({ text, x: (i + .5) / 7, y: .98 - (i % 2) * .22, size: 1.15 + (i % 3) * .2 })), { animate: false });

const truth = el("truth");
const regrow = growFlowers(el("yours"), [{ text: truth.value, x: .5, y: .5, size: .98 }]);
truth.addEventListener("input", () => regrow(0, truth.value));
