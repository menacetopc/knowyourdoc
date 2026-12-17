// Helpers shared by the login and setup pages.

/** POST JSON to the API with the CSRF header. Throws an Error with the server's message. */
export async function post(path, body) {
  const res = await fetch("/api" + path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-kyd": "1" },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Fehler " + res.status);
  return data;
}

export const $ = (s) => document.querySelector(s);

export function showError(el, msg) {
  el.textContent = msg || "";
  el.hidden = !msg;
}

/** Rough password strength 0..1 for the meter. The server only enforces the length. */
export function strength(pw) {
  let s = Math.min(pw.length / 20, 1) * 0.6;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s += 0.15;
  if (/\d/.test(pw)) s += 0.1;
  if (/[^A-Za-z0-9]/.test(pw)) s += 0.1;
  if (/\s/.test(pw.trim())) s += 0.05;
  return pw.length < 12 ? Math.min(s, 0.3) : Math.min(s, 1);
}

export function bindMeter(input, bar) {
  input.addEventListener("input", () => {
    const v = strength(input.value);
    bar.style.width = Math.round(v * 100) + "%";
    bar.style.background = v < 0.4 ? "var(--red)" : v < 0.7 ? "var(--warn)" : "var(--ok)";
  });
}

export const BRAND_ICON = `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 4-5 4M12 17h7"/></svg>`;

/** Disables a submit button while the request runs. */
export async function busy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Bitte warten …";
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = label; }
}
