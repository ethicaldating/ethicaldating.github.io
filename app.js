import { ENDINGS, INTERESTS, PARTS, PROMPTS, TESTS, scores } from "./quiz.js";
import { OPTIONS, background, face, isColour, random } from "./vendor/avatar.js";

const $ = (id) => document.getElementById(id);
const view = $("view");
let token = localStorage.getItem("token");
let state, screen;  // data from the server, and the screen being shown
let tab = "match";
let open = null;    // a screen opened on top of the tab: "chat", "ending", "basics" or a profile part

// ---------- helpers ----------

// Build an element. Text is always set as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("--")) el.style.setProperty(key, value);
    else if (key in el) el[key] = value; else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function showError(message) {
  $("error").textContent = message ?? "";
  $("error").hidden = !message;
}

// Run an action with its button disabled, and show any error.
async function run(button, action) {
  showError();
  if (button) button.disabled = true;
  try { await action(); } catch (e) { showError(e.message || "Something went wrong. Please try again."); }
  if (button) button.disabled = false;
}

const button = (text, action, className = "") => {
  const b = h("button", { type: "button", className, onclick: () => run(b, action) }, text);
  return b;
};

async function api(action, body = {}) {
  let r, data;
  try {
    r = await fetch(`${window.CONFIG.api}/api/app`, {
      method: "POST", body: JSON.stringify({ action, ...body }),
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    });
    data = await r.json();
  } catch { throw new Error("Couldn't reach the server. Please try again."); }
  if (r.status === 401) setToken(null);
  if (!r.ok) throw new Error(data.error);
  return data;
}

// A form whose submit button sits at the bottom of the screen.
function form(submitText, submit, ...children) {
  const b = h("button", {}, submitText);
  return h("form", { onsubmit: (e) => { e.preventDefault(); run(b, () => submit(new FormData(e.target))); } }, children, h("div", { className: "bottom" }, b));
}
const field = (label, props, tag = "input") => h("label", { className: "field" }, label, h(tag, props));
const chips = (legend, type, name, options, chosen = []) => h("fieldset", {}, legend && h("legend", {}, legend),
  h("div", { className: "chips" }, options.map(([value, text]) => h("label", {},
    h("input", { type, name, value, checked: chosen.map(String).includes(String(value)), required: type === "radio" }), text))));

const picture = (avatar, tag = "span") => {
  const el = h(tag, {}, h("img", { src: face(avatar), alt: "" }));
  el.style.background = background(avatar);
  return el;
};
const bar = (label, value, suffix = "") => h("div", { className: "bar" }, label, h("span", {}, `${value}${suffix}`), h("i", { "--v": `${value}%` }));

function card({ first_name, age, city, about }) {
  const top = picture(about.avatar, "div");
  top.className = "face";
  top.append(h("div", { className: "who" }, h("strong", {}, `${first_name}, ${age}`), city));
  return [top, h("div", { className: "tags" }, about.interests.map((i) => h("span", {}, i))),
    ...about.answers.map((a, i) => h("div", { className: "said" }, h("b", {}, PROMPTS[i]), h("p", {}, a)))];
}

// ---------- signing in ----------

function signIn() {
  header(logo());
  const email = h("input", { type: "email", required: true, autocomplete: "email", placeholder: "you@example.com" });
  view.replaceChildren(
    h("div", { className: "crowd" }, [[2, 3, 4, 0, 0, 2, 0, 1, 4, 2], [1, 0, 2, 2, 0, 0, 0, 0, 0, 0], [5, 2, 1, 0, 3, 0, 0, 3, 2, 1]].map((a) => picture(a))),
    h("h1", {}, "Meet someone who really fits"),
    form("Continue", async () => { await api("send_code", { email: email.value }); enterCode(email.value); },
      h("label", { className: "field" }, "Your email", email), h("p", { className: "hint" }, "We'll send you a code. There's no password to remember.")));
}

function enterCode(email) {
  header(back(signIn));
  const code = h("input", { required: true, inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6, name: "code" });
  view.replaceChildren(h("h1", {}, "Check your email"),
    form("Continue", async () => setToken((await api("verify_code", { email, code: code.value })).token),
      h("label", { className: "field" }, `The 6-digit code we sent to ${email}`, code)));
  code.focus();
}

// ---------- building a profile ----------

const ORDER = Object.keys(PARTS);

async function save(part, value) {
  await api("save_part", { part, value });
  open = null;
  await refresh(true);
}

// Progress while signing up, or a way back when editing.
function stepHeader(index, within = 0) {
  if (open) return header(back(() => { open = null; draw(true); }));
  header(logo(true), h("div", { className: "progress", role: "progressbar", "aria-label": "Profile progress", "--v": `${100 * (index + within + .3) / (ORDER.length + 1)}%` }));
}

function basics() {
  const p = state?.profile;
  let place = p && { city: p.city, lat: p.lat, lon: p.lon }, page = 0;
  stepHeader(0);

  const city = h("input", { value: p?.city ?? "", required: true, autocomplete: "off", placeholder: "Start typing" });
  const places = h("div", { className: "places", "aria-live": "polite" });
  let timer;
  city.oninput = () => {
    place = null;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const text = city.value.trim();
      if (text.length < 2) return places.replaceChildren();
      try {
        const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=4&name=${encodeURIComponent(text)}`);
        const { results = [] } = await r.json();
        if (text !== city.value.trim()) return;
        places.replaceChildren(...(results.length ? results.map((x) => {
          const name = [...new Set([x.name, x.admin1, x.country])].filter(Boolean).join(", ");
          return h("button", { type: "button", className: "quiet", onclick: () => {
            place = { city: name, lat: x.latitude, lon: x.longitude }; city.value = name; places.replaceChildren();
          } }, name);
        }) : [h("span", { className: "hint" }, "No city found with that name.")]));
      } catch { places.replaceChildren(h("span", { className: "hint" }, "City search isn't responding. Try again in a moment.")); }
    }, 350);
  };

  const people = [["woman", "Woman"], ["man", "Man"], ["nonbinary", "Nonbinary"]];
  const pages = [
    [h("h1", {}, p ? "Your name" : "Hi! What's your name?"),
      field("First name", { name: "first_name", value: p?.first_name ?? "", maxLength: 40, required: true, autocomplete: "given-name" }),
      !p && field("Date of birth", { name: "birthdate", type: "date", required: true, autocomplete: "bday" })],
    [h("h1", {}, "Who are you looking for?"), chips("I am a", "radio", "gender", people, [p?.gender]),
      chips("I'd like to meet", "checkbox", "seeking", [["woman", "Women"], ["man", "Men"], ["nonbinary", "Nonbinary people"]], p?.seeking),
      h("div", { className: "two" }, field("Youngest", { name: "age_min", type: "number", min: 18, max: 120, required: true, value: p?.age_min ?? "" }),
        field("Oldest", { name: "age_max", type: "number", min: 18, max: 120, required: true, value: p?.age_max ?? "" }))],
    [h("h1", {}, "Where do you live?"), h("label", { className: "field" }, "City", city), places,
      chips("They can live within", "radio", "max_km", [[25, "25 km"], [50, "50 km"], [100, "100 km"], [300, "300 km"], [20100, "Anywhere"]], [p?.max_km ?? 50])],
    [h("h1", {}, "Do you want children?"), chips("", "radio", "children", [["want", "Yes"], ["dont_want", "No"], ["open", "Open to either"]], [p?.children]),
      !p && h("label", { className: "consent" }, h("input", { type: "checkbox", name: "consent", value: "true", required: true }),
        h("span", {}, "I'm 18 or older. I agree that my profile and test results, including who I'm attracted to, are stored and used to find me a match, as the ", h("a", { href: "privacy.html", target: "_blank" }, "privacy page"), " describes."))],
  ].map((items) => h("div", { className: "page", hidden: true }, items.filter(Boolean)));

  const show = (n) => {
    page = n;
    pages.forEach((el, i) => { el.hidden = i !== n; for (const input of el.querySelectorAll("input")) input.disabled = i > n; });
    submit.textContent = n < pages.length - 1 ? "Next" : "Save";
    previous.hidden = n === 0;
    view.scrollTop = 0;
  };
  const f = form("Next", async (data) => {
    if (page === 1 && !data.getAll("seeking").length) throw new Error("Choose who you'd like to meet.");
    if (page === 1 && +data.get("age_min") > +data.get("age_max")) throw new Error("The youngest age can't be higher than the oldest.");
    if (page === 2 && !place) throw new Error("Choose your city from the list.");
    if (page < pages.length - 1) return show(page + 1);
    await api("save_profile", { profile: { ...Object.fromEntries(data), ...place, seeking: data.getAll("seeking"), consent: data.get("consent") === "true" } });
    open = null;
    await refresh(true);
  }, pages);
  const submit = f.querySelector(".bottom button");
  const previous = h("button", { type: "button", className: "quiet", onclick: () => { showError(); show(page - 1); } }, "Back");
  f.querySelector(".bottom").append(previous);
  view.replaceChildren(f);
  show(0);
}

const steps = {
  avatar() {
    const values = state.profile.about.avatar?.slice() ?? random();
    const face_ = h("div", { className: "face" }), controls = h("div", { className: "page" });
    const paint = () => {
      face_.style.background = background(values);
      face_.replaceChildren(h("img", { src: face(values), alt: "Your face" }));
      controls.replaceChildren(...Object.entries(OPTIONS).map(([part, options], i) => {
        const set = (v) => { values[i] = (v + options.length) % options.length; paint(); };
        return h("div", { className: `row ${isColour(part) ? "dots" : ""}` }, part, h("div", {}, isColour(part)
          ? options.map((c, n) => h("button", { type: "button", "--c": `#${c}`, "aria-label": `${part} ${n + 1}`, "aria-pressed": values[i] === n, onclick: () => set(n) }))
          : [["‹", -1, "Previous"], ["›", 1, "Next"]].map(([t, d, l]) => h("button", { type: "button", className: "quiet", "aria-label": `${l} ${part.toLowerCase()}`, onclick: () => set(values[i] + d) }, t))));
      }));
    };
    paint();
    const f = form("That's me", () => save("avatar", values), face_, button("Surprise me", () => { random().forEach((v, i) => { values[i] = v; }); paint(); }, "quiet"), controls);
    f.classList.add("maker");
    view.replaceChildren(h("h1", {}, "Make your face"), f);
  },
  interests() {
    view.replaceChildren(h("h1", {}, "What do you love doing?"), h("p", { className: "hint" }, "Pick 3 to 6."),
      form("Continue", (d) => {
        const picked = d.getAll("i");
        if (picked.length < 3 || picked.length > 6) throw new Error("Pick between 3 and 6.");
        return save("interests", picked);
      }, chips("", "checkbox", "i", INTERESTS.map((i) => [i, i]), state.profile.about.interests)));
  },
  answers() {
    view.replaceChildren(h("h1", {}, "In your own words"), h("p", { className: "hint" }, "Your match reads these. Honest beats impressive."),
      form("Continue", (d) => save("answers", d.getAll("a")), PROMPTS.map((p, i) =>
        field(p, { name: "a", required: true, minLength: 15, maxLength: 300, value: state.profile.about.answers?.[i] ?? "" }, "textarea"))));
  },
  past() {
    const past = state.profile.about.past;
    view.replaceChildren(h("h1", {}, "Why did your last relationship end?"), h("p", { className: "hint" }, "Your match never sees this."),
      form("Continue", (d) => save("past", { reason: d.get("reason"), text: d.get("text") }),
        chips("", "radio", "reason", Object.entries(ENDINGS), [past?.reason]),
        field("What would you do differently? (optional)", { name: "text", maxLength: 1000, value: past?.text ?? "" }, "textarea")));
  },
};

// One statement per screen, answered with a tap.
for (const test of Object.keys(TESTS)) steps[test] = () => {
  const { title, items } = TESTS[test], given = [];
  const show = (n) => {
    stepHeader(ORDER.indexOf(test) + 1, n / items.length);
    const choose = (v) => run(null, async () => {
      given[n] = v;
      if (n + 1 < items.length) show(n + 1); else await save(test, given);
    });
    view.replaceChildren(
      h("p", { className: "hint" }, `${title}, ${n + 1} of ${items.length}`),
      h("section", { className: `ask ${test}` }, h("h1", {}, items[n][0]),
        h("div", { className: "scale" }, ["Strongly disagree", "Disagree", "Neither", "Agree", "Strongly agree"].map((label, i) =>
          h("button", { type: "button", "aria-label": label, "aria-pressed": given[n] === i + 1, "--s": ["3.4rem", "2.8rem", "2.3rem", "2.8rem", "3.4rem"][i], onclick: () => choose(i + 1) }))),
        h("div", { className: "ends" }, h("span", {}, "Not me"), h("span", {}, "So me"))),
      n > 0 ? h("button", { type: "button", className: "quiet", onclick: () => show(n - 1) }, "Back") : "");
  };
  show(0);
};

// ---------- tabs ----------

const me = () => ({ ...state.profile, age: state.age });

function waitingScreen() {
  const p = state.profile;
  view.replaceChildren(
    h("h1", {}, p.paused ? "Matching is paused" : state.matching ? "Your next match could be Sunday" : "You're in!"),
    h("p", {}, p.paused ? "Resume from the You tab whenever you're ready."
      : state.matching ? "We'll email you when there's someone who really fits. If nobody does this week, you get more priority next week."
      : "We're gathering people now, and matching starts once enough have joined. We'll email you when you have a match."),
    h("h2", {}, "How your match will see you"), ...card(me()));
}

function matchScreen() {
  const m = state.match;
  view.replaceChildren(...card(m),
    h("h2", {}, "How well you fit"),
    h("div", { className: "bars" }, bar("Life together", m.fit.life, "%"), bar("Getting close", m.fit.closeness, "%"), bar("Personality", m.fit.personality, "%")),
    button("End this match", () => { open = "ending"; draw(true); }, "quiet"),
    h("div", { className: "stick" }, button(`Message ${m.first_name}`, () => { open = "chat"; draw(true); }, "full")));
}

const bubbles = () => state.match.messages.map((m) => h("div", { className: m.mine ? "mine" : "" }, m.body));

function chatScreen() {
  const m = state.match;
  header(back(() => { open = null; draw(true); }), h("strong", {}, m.first_name));
  const box = h("textarea", { required: true, maxLength: 4000, placeholder: `Message ${m.first_name}`, "aria-label": `Message ${m.first_name}` });
  const send = h("button", {}, "Send");
  const f = h("form", { className: "send", onsubmit: (e) => {
    e.preventDefault();
    if (box.value.trim()) run(send, async () => { await api("send_message", { text: box.value }); box.value = ""; await refresh(); });
  } }, box, send);
  box.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
  view.replaceChildren(h("p", { className: "hint" }, "Meet in a public place the first time, and tell a friend where you'll be."),
    h("div", { className: "log", id: "chat", "aria-live": "polite" }, bubbles()), f);
  view.scrollTop = view.scrollHeight;
}

function endingScreen() {
  const m = state.match;
  if (!m.ended) header(back(() => { open = null; draw(true); }));
  const note = h("textarea", { maxLength: 4000 });
  const finish = async (body) => { await api("reflect", { match: m.id, ...body }); open = null; await refresh(true); };
  view.replaceChildren(h("h1", {}, m.ended ? `Your match with ${m.first_name} ended` : `End your match with ${m.first_name}?`),
    h("p", {}, `Say why it didn't work before you meet someone new. ${m.first_name} won't see this.`),
    form(m.ended ? "Continue" : "End the match", (d) => finish({ kind: d.get("kind"), reason: d.get("reason"), unsafe: false }),
      chips("The main reason", "radio", "kind", Object.entries(ENDINGS).filter(([k]) => k !== "first")),
      field("What happened, and what was your part in it?", { name: "reason", minLength: 40, maxLength: 4000, required: true }, "textarea")),
    h("section", { className: "unsafe" }, h("h2", {}, "Did you feel unsafe?"),
      h("p", {}, `You don't have to explain. ${m.first_name} won't get new matches until someone has reviewed your report. If you're in danger, call your local emergency number.`),
      h("label", { className: "field" }, "Anything we should know (optional)", note),
      button("Report and leave", () => finish({ reason: note.value, unsafe: true }))));
}

function resultsScreen() {
  const about = state.profile.about, name = (s) => s[0].toUpperCase() + s.slice(1);
  const bars = (test, rename = {}) => h("div", { className: "bars" }, Object.entries(scores(test, about[test])).map(([k, v]) => bar(rename[k] ?? name(k), v)));
  view.replaceChildren(h("h1", {}, "Your results"), h("p", { className: "hint" }, "Scores run from 0 to 100, and no score is good or bad. They're a snapshot, not a diagnosis."),
    h("h2", {}, "Your personality"), bars("personality"),
    h("h2", {}, "How you get close"), bars("closeness", { reassurance: "Need for reassurance", space: "Need for space" }),
    h("h2", {}, "Life together"), bars("life"),
    h("h2", {}, "Take a test again"),
    h("div", { className: "list" }, Object.entries(TESTS).map(([k, t]) => button(t.title, () => { open = k; draw(true); }))));
}

function youScreen() {
  const p = state.profile, typed = h("input", { autocomplete: "off" });
  view.replaceChildren(
    h("div", { className: "me" }, picture(p.about.avatar), h("div", {}, h("h1", {}, p.first_name), h("p", { className: "hint" }, p.city))),
    h("div", { className: "list" }, [["basics", "Your details"], ["avatar", "Your face"], ["interests", "Interests"], ["answers", "In your own words"], ["past", "Your last relationship"]]
      .map(([k, t]) => button(t, () => { open = k; draw(true); }))),
    button(p.paused ? "Resume matching" : "Pause matching", async () => { await api("set_paused", { paused: !p.paused }); await refresh(true); }, "quiet"),
    button("Sign out", async () => { await api("sign_out").catch(() => {}); setToken(null); }, "quiet"),
    h("h2", {}, "Delete your account"), h("p", { className: "hint" }, "This permanently removes your profile, test results, matches and messages."),
    h("label", { className: "field" }, "Type DELETE to confirm", typed),
    button("Delete my account", async () => {
      if (typed.value !== "DELETE") throw new Error("Type DELETE to confirm.");
      await api("delete_account");
      setToken(null);
    }, "quiet"));
}

// ---------- frame ----------

const ICONS = {
  match: "M12 21S3 15.500 3 9.200A4.900 4.900 0 0 1 12 6.700a4.900 4.900 0 0 1 9 2.500C21 15.500 12 21 12 21z",
  results: "M4 13h4v7H4zM10 4h4v16h-4zM16 9h4v11h-4z",
  you: "M12 12a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9zm0 2c-5 0-9 2.500-9 6v1h18v-1c0-3.500-4-6-9-6z",
};
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}
const header = (...items) => $("bar").replaceChildren(...items);
const logo = (small) => h("a", { className: "logo", href: "./", "aria-label": "Ethical Dating" }, h("img", { src: "icon.svg", alt: "" }), small ? "" : "Ethical Dating");
const back = (action) => h("button", { type: "button", className: "quiet", onclick: () => { showError(); action(); } }, "Back");

function pick() {
  if (!state) return basics;
  const about = state.profile.about, missing = ORDER.find((k) => !(k in about));
  if (open === "basics") return basics;
  if (missing || steps[open]) return steps[steps[open] ? open : missing];
  if (tab === "results") return resultsScreen;
  if (tab === "you") return youScreen;
  const m = state.match;
  if (!m) return waitingScreen;
  return m.ended || open === "ending" ? endingScreen : open === "chat" ? chatScreen : matchScreen;
}

function draw(force) {
  const next = pick(), changed = next !== screen;
  if (force || changed) {
    screen = next;
    const top = [waitingScreen, matchScreen, resultsScreen, youScreen].includes(next) || (next === endingScreen && state.match.ended);
    $("tabs").hidden = !top;
    if (top) {
      header(logo());
      $("tabs").replaceChildren(...[["match", "Match"], ["results", "Results"], ["you", "You"]].map(([k, t]) =>
        h("button", { type: "button", ...(tab === k && { "aria-current": "page" }), onclick: () => { showError(); tab = k; open = null; draw(true); } }, icon(k), t)));
    } else if (next !== basics) stepHeader(ORDER.indexOf(ORDER.find((k) => steps[k] === next)) + 1);
    view.scrollTop = 0;
    next();
  } else if (next === chatScreen && $("chat").childElementCount !== state.match.messages.length) {
    // Only the messages change while chatting, so a half-typed reply is kept.
    $("chat").replaceChildren(...bubbles());
    view.scrollTop = view.scrollHeight;
  }
}

async function refresh(force) {
  state = await api("state");
  if (state?.match === null && ["chat", "ending"].includes(open)) open = null;
  draw(force);
}

function setToken(value) {
  token = value;
  if (value) localStorage.setItem("token", value); else localStorage.removeItem("token");
  state = undefined; open = null; screen = null; tab = "match";
  $("tabs").hidden = true;
  if (value) run(null, () => refresh(true)); else signIn();
}

if (!window.CONFIG.api) {
  header(logo());
  view.replaceChildren(h("div", { className: "crowd" }, [[2, 3, 4, 0, 0, 2, 0, 1, 4, 2], [1, 0, 2, 2, 0, 0, 0, 0, 0, 0], [5, 2, 1, 0, 3, 0, 0, 3, 2, 1]].map((a) => picture(a))),
    h("h1", {}, "Opening soon"), h("p", {}, "Ethical Dating is still being set up. Please check back soon."));
} else {
  setToken(token);
  setInterval(() => {
    if (token && !document.hidden && [matchScreen, chatScreen, waitingScreen].includes(screen)) refresh().catch(() => {});
  }, 6000);
}
