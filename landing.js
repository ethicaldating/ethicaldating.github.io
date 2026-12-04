import { background, face } from "./vendor/avatar.js";

for (const e of document.querySelectorAll("[data-open]")) e.hidden = !window.CONFIG.api;
for (const e of document.querySelectorAll("[data-closed]")) e.hidden = !!window.CONFIG.api;
for (const e of document.querySelectorAll("[data-face]")) {
  const values = e.dataset.face.split(",").map(Number);
  e.style.background = background(values);
  e.prepend(Object.assign(new Image(), { src: face(values), alt: "" }));
}
