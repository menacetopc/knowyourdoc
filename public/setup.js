// Setup wizard: setup code -> database (only without env config) -> company + admin.
import { post, $, showError, bindMeter, busy, BRAND_ICON } from "/auth-common.js";

$(".brand-ic").innerHTML = BRAND_ICON;
let code = "";
let st = { phase: "setup" };

function show(id, step) {
  ["#pWait", "#pCode", "#pDb", "#pSetup"].forEach((p) => ($(p).hidden = p !== id));
  ["#s1", "#s2", "#s3"].forEach((s, i) => $(s).classList.toggle("on", i < step));
}

async function load() {
  st = await (await fetch("/api/setup/state")).json();
  if (st.phase === "ready") return (location.href = "/login");
  if (st.phase === "waiting") {
    show("#pWait", 0);
    $("#eWait").textContent = st.dbError || "";
    return setTimeout(load, 4000);
  }
  if (!code) return show("#pCode", 1);
  if (st.phase === "install") return show("#pDb", 2);
  show("#pSetup", 3);
}

$("#url").value = location.origin;
bindMeter($("#apw"), $("#meter"));

$("#pCode").addEventListener("submit", (ev) => {
  ev.preventDefault();
  code = $("#code").value.trim();
  load();
});

$("#pDb").addEventListener("submit", (ev) => {
  ev.preventDefault();
  busy(ev.submitter, async () => {
    try {
      await post("/setup/database", {
        code, host: $("#dbhost").value, port: $("#dbport").value, database: $("#dbname").value,
        user: $("#dbuser").value, password: $("#dbpw").value, ssl: $("#dbssl").value || undefined,
      });
      await load();
    } catch (e) {
      showError($("#eDb"), e.message);
      if (/Setup-Code/.test(e.message)) { code = ""; setTimeout(load, 1800); }
    }
  });
});

$("#pSetup").addEventListener("submit", (ev) => {
  ev.preventDefault();
  if ($("#apw").value !== $("#apw2").value) return showError($("#eSetup"), "Die Passwörter stimmen nicht überein.");
  busy(ev.submitter, async () => {
    try {
      await post("/setup/complete", {
        code, company_name: $("#company").value, base_url: $("#url").value, language: $("#lang").value,
        name: $("#aname").value, email: $("#aemail").value, password: $("#apw").value, demo: $("#demo").checked,
      });
      location.href = "/#/settings/profile?welcome=1";
    } catch (e) {
      showError($("#eSetup"), e.message);
      if (/Setup-Code/.test(e.message)) { code = ""; setTimeout(load, 1800); }
    }
  });
});

load();
