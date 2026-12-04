const $ = (id) => document.getElementById(id);
const view = $("view");
let state, screen; // screen: what is currently drawn
let token = localStorage.getItem("token");
let override = null;       // "details" or "ending", when the person asked for that screen

// Build an element. Text is always set as text, never as HTML.
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in el && key !== "list") el[key] = value; else el.setAttribute(key, value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

function showError(message) {
  $("error").textContent = message ?? "";
  $("error").hidden = !message;
  if (message) $("error").scrollIntoView({ block: "nearest" });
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

const interview = (body) => api("interview", body);

// ---------- screens ----------

function signIn() {
  const email = h("input", { type: "email", id: "email", required: true, autocomplete: "email" });
  const submit = h("button", {}, "Email me a code");
  view.replaceChildren(
    h("h1", {}, "Sign in or join"),
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      run(submit, async () => { await api("send_code", { email: email.value }); enterCode(email.value); });
    } }, h("div", { className: "field" }, h("label", { htmlFor: "email" }, "Email"), email), h("div", {}, submit)));
}

function enterCode(email) {
  const code = h("input", { id: "code", required: true, inputMode: "numeric", autocomplete: "one-time-code", maxLength: 6 });
  const submit = h("button", {}, "Continue");
  view.replaceChildren(
    h("h1", {}, "Check your email"),
    h("p", {}, `We sent a 6-digit code to ${email}. It works for 10 minutes.`),
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      run(submit, async () => setToken((await api("verify_code", { email, code: code.value })).token));
    } }, h("div", { className: "field" }, h("label", { htmlFor: "code" }, "Code"), code),
      h("div", { className: "row" }, submit, button("Use another email", signIn, "quiet"))));
  code.focus();
}

function details() {
  const p = state?.profile;
  let place = p && { city: p.city, lat: p.lat, lon: p.lon };
  const field = (label, name, props, tag = "input", ...children) =>
    h("div", { className: "field" }, h("label", { htmlFor: name }, label), h(tag, { id: name, name, required: true, ...props }, ...children));
  const select = (label, name, options, value) =>
    field(label, name, {}, "select", options.map(([v, text]) => h("option", { value: v, selected: String(v) === String(value) }, text)));
  const check = (name, value, text, checked, required = false) =>
    h("label", { className: "check" }, h("input", { type: "checkbox", name, value, checked, required }), h("span", {}, text));

  const city = h("input", { id: "city", value: p?.city ?? "", required: true, autocomplete: "off" });
  const places = h("div", { className: "places", "aria-live": "polite" });
  let timer;
  city.oninput = () => {
    place = null;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const text = city.value.trim();
      if (text.length < 2) return places.replaceChildren();
      try {
        const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=5&name=${encodeURIComponent(text)}`);
        const { results = [] } = await r.json();
        if (text !== city.value.trim()) return;
        places.replaceChildren(...(results.length ? results.map((x) => {
          const name = [...new Set([x.name, x.admin1, x.country])].filter(Boolean).join(", ");
          return h("button", { type: "button", onclick: () => {
            place = { city: name, lat: x.latitude, lon: x.longitude };
            city.value = name;
            places.replaceChildren();
          } }, name);
        }) : [h("span", { className: "meta" }, "No city found with that name.")]));
      } catch { places.replaceChildren(h("span", { className: "meta" }, "City search isn't responding. Try again in a moment.")); }
    }, 350);
  };

  const submit = h("button", {}, p ? "Save" : "Continue to the interview");
  const form = h("form", { onsubmit: (e) => {
    e.preventDefault();
    run(submit, async () => {
      const f = new FormData(form);
      if (!place) throw new Error("Choose your city from the list.");
      if (!f.getAll("seeking").length) throw new Error("Choose who you'd like to meet.");
      if (+f.get("age_min") > +f.get("age_max")) throw new Error("The youngest age can't be higher than the oldest.");
      await api("save_profile", { profile: { ...Object.fromEntries(f), ...place, seeking: f.getAll("seeking"), consent: f.get("consent") === "true" } });
      override = null;
      await refresh(true);
    });
  } },
    field("First name", "first_name", { value: p?.first_name ?? "", maxLength: 40, autocomplete: "given-name" }),
    !p && field("Date of birth", "birthdate", { type: "date", autocomplete: "bday" }),
    select("I am a", "gender", [["", "Choose"], ["woman", "Woman"], ["man", "Man"], ["nonbinary", "Nonbinary person"]], p?.gender ?? ""),
    h("fieldset", {}, h("legend", {}, "I'd like to meet"), h("div", { className: "row" },
      [["woman", "Women"], ["man", "Men"], ["nonbinary", "Nonbinary people"]].map(([v, t]) => check("seeking", v, t, p?.seeking.includes(v) ?? false)))),
    h("div", { className: "row" },
      field("Youngest age", "age_min", { type: "number", min: 18, max: 120, value: p?.age_min ?? "" }),
      field("Oldest age", "age_max", { type: "number", min: 18, max: 120, value: p?.age_max ?? "" })),
    h("div", { className: "field" }, h("label", { htmlFor: "city" }, "City"), city, places),
    select("How far away can they live?", "max_km", [[25, "25 km"], [50, "50 km"], [100, "100 km"], [300, "300 km"], [20100, "Anywhere"]], p?.max_km ?? 50),
    select("Children in the future", "children", [["", "Choose"], ["want", "I want children"], ["dont_want", "I don't want children"], ["open", "I'm open either way"]], p?.children ?? ""),
    !p && check("consent", "true", h("span", {}, "I'm 18 or older. I agree that what I share here, including who I'm attracted to, is stored and processed by an AI to find me a match, as described in the ", h("a", { href: "privacy.html", target: "_blank" }, "privacy page"), "."), false, true),
    h("div", { className: "row" }, submit, p && button("Cancel", () => { override = null; draw(true); }, "quiet")));

  view.replaceChildren(h("h1", {}, p ? "Your details" : "First, the basics"), form);
  if (p) {
    const typed = h("input", { id: "confirm", autocomplete: "off" });
    view.append(
      h("h2", {}, p.paused ? "Matching is paused" : "Take a break"),
      h("p", {}, p.paused ? "You won't be introduced to anyone new until you resume." : "Pause to stop new introductions. Your current match isn't affected."),
      button(p.paused ? "Resume matching" : "Pause matching", async () => { await api("set_paused", { paused: !p.paused }); await refresh(true); }, "quiet"),
      h("h2", {}, "Delete your account"),
      h("p", {}, "This permanently removes your profile, interview, matches and messages."),
      h("div", { className: "field" }, h("label", { htmlFor: "confirm" }, "Type DELETE to confirm"), typed),
      button("Delete my account", async () => {
        if (typed.value !== "DELETE") throw new Error("Type DELETE to confirm.");
        await api("delete_account");
        setToken(null);
      }, "quiet"));
  }
}

// Where other apps show a photo: the flower grown from someone's introduction.
function portrait(text, name, detail) {
  const canvas = h("canvas", { "aria-hidden": "true" });
  window.growFlowers(canvas, [{ text, x: .5, y: .46, size: 1.02 }]);
  return h("div", { className: "portrait" }, canvas, name && h("div", {}, h("h1", {}, name), detail && h("p", {}, detail)));
}

const bubbles = (list) => list.map((m) => h("div", { className: m.mine ? "mine" : "" }, m.body));

function composer(label, placeholder, send) {
  const box = h("textarea", { id: "box", required: true, maxLength: 4000, placeholder });
  const submit = h("button", {}, "Send");
  const form = h("form", { onsubmit: (e) => {
    e.preventDefault();
    const text = box.value.trim();
    if (text) run(submit, async () => { await send(text, box); });
  } }, h("div", { className: "field" }, h("label", { htmlFor: "box" }, label), box), h("div", {}, submit));
  box.onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) form.requestSubmit(); };
  return form;
}

function interviewScreen() {
  const history = state.interview.map((m) => ({ mine: m.role === "user", body: m.content }));
  const log = h("div", { className: "log", "aria-live": "polite" }, bubbles(history));
  const waiting = (text) => log.append(h("div", { className: "wait" }, text));
  const reply = async (body) => {
    try { await interview(body); } finally { await refresh(true); }
  };
  view.replaceChildren(
    h("h1", {}, "Your interview"),
    h("p", {}, "Be honest rather than impressive. Your match never sees this conversation, and you can leave and come back."),
    log);
  const last = history.at(-1);
  if (!last) {
    waiting("Starting…");
    run(null, () => reply({}));
    return;
  }
  if (last.mine) {
    // The answer is saved, but the AI hasn't replied to it yet.
    view.append(button("Continue", async () => { waiting("Thinking…"); await reply({}); }));
    return;
  }
  if (state.profile.can_finish) {
    view.append(button("Read what you'd write about me", async () => {
      waiting("Writing your portrait. This can take a minute…");
      await reply({ finish: true });
    }));
  }
  const form = composer("Your answer", "", async (text, box) => {
    log.append(h("div", { className: "mine" }, text));
    waiting("Thinking…");
    box.value = "";
    await reply({ message: text });
    $("box")?.focus();
  });
  view.append(form);
  form.scrollIntoView({ block: "end" });
}

const myCard = () => h("section", { className: "card" },
  portrait(state.portrait.shared),
  h("h2", {}, "What your match will see"),
  h("p", { className: "prose" }, state.portrait.shared),
  h("p", { className: "meta" }, "The flower is grown from these words, so it changes if they do."));

function review() {
  view.replaceChildren(
    h("h1", {}, "Is this you?"),
    myCard(),
    h("section", { className: "card" }, h("h2", {}, "Only for you and the AI"), h("p", { className: "prose" }, state.portrait.private)),
    h("div", { className: "row" }, button("Yes, find my match", async () => { await api("approve_portrait"); await refresh(true); })),
    composer("Something wrong or missing?", "Say what to change", async (text) => {
      try { await interview({ message: text }); } finally { await refresh(true); }
    }));
}

function waitingScreen() {
  const next = new Date();
  next.setUTCHours(17, 0, 0, 0);
  next.setUTCDate(next.getUTCDate() + (7 - next.getUTCDay()) % 7);
  if (next < new Date()) next.setUTCDate(next.getUTCDate() + 7);
  const when = next.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  view.replaceChildren(
    h("h1", {}, state.profile.paused ? "Matching is paused" : "We're looking for your person"),
    state.profile.paused
      ? h("p", {}, "Resume from Your details whenever you're ready.")
      : h("p", {}, `The next introductions go out on ${when}. If nobody suits you well enough, you'll wait another week and get more priority.`),
    myCard());
}

function matchScreen() {
  const m = state.match;
  view.replaceChildren(
    h("section", { className: "card intro" },
      portrait(m.about, `${m.first_name}, ${m.age}`, m.city),
      h("p", { className: "prose" }, m.about),
      m.why && h("div", { className: "why" }, h("h3", {}, "Why you two"), h("p", {}, m.why)),
      m.opener && h("div", { className: "why" }, h("h3", {}, "A question to start with"), h("p", {}, m.opener))),
    h("div", { className: "log", id: "chat", "aria-live": "polite" }, bubbles(m.messages)),
    composer(`Message ${m.first_name}`, "", async (text, box) => {
      await api("send_message", { text });
      box.value = "";
      await refresh();
    }),
    h("p", { className: "meta" }, "Meet in a public place the first time, and tell a friend where you'll be."),
    button("End this match", () => { override = "ending"; draw(true); }, "quiet"));
}

function reflection() {
  const m = state.match;
  const reason = h("textarea", { id: "reason", minLength: 40, maxLength: 4000, required: true, rows: 6 });
  const submit = h("button", {}, m.ended ? "Continue" : "End the match");
  const note = h("textarea", { id: "note", maxLength: 4000 });
  const finish = async (reason, unsafe) => {
    await api("reflect", { match: m.id, reason, unsafe });
    override = null;
    await refresh(true);
  };
  view.replaceChildren(
    h("h1", {}, m.ended ? `Your match with ${m.first_name} ended` : `End your match with ${m.first_name}?`),
    h("p", {}, `Before you meet someone new, say why it didn't work, including your own part in it. ${m.first_name} won't see this. The AI will ask a question or two, then look for someone who suits you better.`),
    h("form", { onsubmit: (e) => { e.preventDefault(); run(submit, () => finish(reason.value, false)); } },
      h("div", { className: "field" }, h("label", { htmlFor: "reason" }, "Why didn't it work?"), reason),
      h("div", { className: "row" }, submit, !m.ended && button("Go back", () => { override = null; draw(true); }, "quiet"))),
    h("section", { className: "card stack" },
      h("h2", {}, "Did you feel unsafe?"),
      h("p", {}, `You don't have to explain. We'll stop introducing ${m.first_name} to people until someone has reviewed your report. If you're in danger, call your local emergency number.`),
      h("div", { className: "field" }, h("label", { htmlFor: "note" }, "Anything we should know (optional)"), note),
      button("Report and leave", () => finish(note.value, true), "quiet")));
}

// ---------- flow ----------

function pick() {
  if (!state) return details;
  if (override === "details") return details;
  if (state.match) return state.match.ended || override === "ending" ? reflection : matchScreen;
  return { interviewing: interviewScreen, review, ready: waitingScreen }[state.profile.status];
}

function draw(force) {
  const next = pick();
  if (force || next !== screen) {
    screen = next;
    next();
    if (next !== interviewScreen) scrollTo(0, 0);
  } else if (next === matchScreen) {
    // Only the messages change while chatting, so a half-typed reply is kept.
    $("chat").replaceChildren(...bubbles(state.match.messages));
  }
}

async function refresh(force) {
  const before = JSON.stringify(state);
  state = await api("state");
  if (force || JSON.stringify(state) !== before) draw(force);
}

function setToken(value) {
  token = value;
  if (value) localStorage.setItem("token", value); else localStorage.removeItem("token");
  state = undefined; override = null; screen = null;
  $("menu").hidden = !value;
  if (value) run(null, () => refresh(true)); else signIn();
}

if (!window.CONFIG.api) {
  view.replaceChildren(h("h1", {}, "Sign-ups aren't open yet"), h("p", {}, "Ethical Dating is still being set up. Please check back soon."));
} else {
  $("edit").onclick = () => { override = "details"; draw(true); };
  $("signout").onclick = () => run(null, async () => { await api("sign_out").catch(() => {}); setToken(null); });
  setToken(token);
  setInterval(() => {
    if (token && !document.hidden && [matchScreen, waitingScreen].includes(screen)) refresh().catch(() => {});
  }, 6000);
}
