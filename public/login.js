// Login page: password, then MFA code (or backup code). Also handles invitation / reset links (#invite=TOKEN).
import { post, $, showError, bindMeter, busy, BRAND_ICON } from "/auth-common.js";

$(".brand-ic").innerHTML = BRAND_ICON;
const show = (id) => ["#fLogin", "#f2fa", "#fInvite"].forEach((f) => ($(f).hidden = f !== id));

// The token sits in the URL fragment, so it never reaches server or proxy logs
const invite = (location.hash.match(/invite=([A-Za-z0-9_-]+)/) || [])[1];
if (invite) {
  history.replaceState(null, "", "/login");
  show("#fInvite");
  post("/auth/invite", { token: invite, check: true })
    .then((r) => { $("#invSub").textContent = `Konto für ${r.email}. Lege dein Passwort fest, dann bist du drin.`; if (r.name) $("#iname").value = r.name; })
    .catch((e) => showError($("#eInvite"), e.message));
}
bindMeter($("#ipw"), $("#meter"));

$("#fLogin").addEventListener("submit", (ev) => {
  ev.preventDefault();
  busy(ev.submitter, async () => {
    try {
      const r = await post("/auth/login", { email: $("#email").value, password: $("#pw").value });
      if (r.need2fa) { show("#f2fa"); $("#code").focus(); } else location.href = "/";
    } catch (e) { showError($("#eLogin"), e.message); }
  });
});

$("#f2fa").addEventListener("submit", (ev) => {
  ev.preventDefault();
  busy(ev.submitter, async () => {
    try {
      const r = await post("/auth/2fa", { code: $("#code").value });
      if (r.backup_codes_left !== null && r.backup_codes_left !== undefined)
        sessionStorage.setItem("kyd-backup-left", String(r.backup_codes_left));
      location.href = "/";
    } catch (e) {
      showError($("#e2fa"), e.message);
      if (/anmelden/i.test(e.message)) setTimeout(() => location.reload(), 1500);
    }
  });
});

$("#fInvite").addEventListener("submit", (ev) => {
  ev.preventDefault();
  if ($("#ipw").value !== $("#ipw2").value) return showError($("#eInvite"), "Die Passwörter stimmen nicht überein.");
  busy(ev.submitter, async () => {
    try {
      await post("/auth/invite", { token: invite, name: $("#iname").value, password: $("#ipw").value });
      location.href = "/";
    } catch (e) { showError($("#eInvite"), e.message); }
  });
});

$("#email").focus();
