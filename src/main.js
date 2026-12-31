import * as usb from "./usb.js";
import * as demo from "./demo.js";
import { PACKAGE, SetupError, inspect, install, makeOwner, openAccounts, openHold } from "./phone.js";

const isDemo = new URLSearchParams(location.search).has("demo");
const $ = (id) => document.getElementById(id);
const STEPS = ["start", "debugging", "connect", "accounts", "install", "done"];

let link = null;
let step = "start";
let wasLost = false;
let checking = 0; // bumps whenever the accounts step should stop looking

// ---- What to tell people when something goes wrong ----

const PROBLEMS = {
  "no-device": ["No phone chosen", "If your phone isn't in the list, check that USB debugging is on, the phone is unlocked, and the cable carries data. Some cables only charge."],
  busy: ["Another program is using your phone", "Close Android Studio, or anything else on this computer that talks to your phone. If you've used adb, run <code>adb kill-server</code>. Then unplug the phone, plug it back in and try again."],
  connect: ["Couldn't connect", "Unlock your phone, plug it in again and try once more. When the phone asks about USB debugging, tap Allow."],
  lost: ["Your phone was disconnected", "Plug it back in and connect again. Nothing is lost: setup carries on from where it was."],
  unreadable: ["Couldn't read your phone", "Unlock it and try again. If it keeps happening, copy the details below and send them to us."],
  old: ["This phone's Android is too old", "Hold needs Android 11 or newer."],
  "other-owner": ["Another app already manages this phone", "Android allows only one. Turn that app off first. It may be a work management app or another blocker."],
  accounts: ["Android still sees an account", "It can take a few minutes for a removed account to disappear. Go back to the accounts step and try again shortly."],
  users: ["Android still sees another user or profile", "Remove any guest, work profile, Private Space, Secure Folder or cloned apps, then try again."],
  "security-settings": ["Your phone needs one more setting", "In Developer options, turn on <b>USB debugging (Security settings)</b>. Xiaomi, Redmi and POCO phones have this. Then try again."],
  unsupported: ["This phone doesn't allow Hold", "Its maker only lets approved apps do this. Some OPPO, realme and OnePlus phones are like this. Nothing on your phone has been locked, and you can uninstall Hold."],
  "different-key": ["A different copy of Hold is installed", "Uninstall Hold from your phone, then try again."],
  storage: ["Your phone is full", "Free up about 100 MB and try again."],
  refused: ["Your phone refused the install", "Look at the phone for a message about installing over USB and allow it, then try again."],
  install: ["Hold couldn't be installed", "Check your phone for a message, then try again."],
  download: ["Couldn't download Hold", "Check this computer's internet connection and try again."],
  unknown: ["Setup didn't work", "Your phone may not support Hold. Nothing has been locked. Check for leftover accounts and profiles, then try again."],
};

function showProblem(error) {
  const reason = error instanceof SetupError ? error.reason : "unknown";
  const detail = error instanceof SetupError ? error.detail : String(error);
  const [title, body] = PROBLEMS[reason];
  $("problem-title").textContent = title;
  $("problem-body").innerHTML = body; // fixed text from PROBLEMS, never from the phone
  $("problem-detail").textContent = detail;
  $("problem-more").hidden = !detail;
  $("problem").hidden = false;
  $("problem").focus();
}
const clearProblem = () => ($("problem").hidden = true);

// ---- Moving between steps ----

function go(next) {
  step = next;
  checking++;
  clearProblem();
  for (const s of STEPS) $(s).hidden = s !== next;
  const index = STEPS.indexOf(next);
  $("progress").hidden = index === 0;
  $("progress-text").textContent = next === "done" ? "Finished" : `Step ${index} of ${STEPS.length - 2}`;
  $("progress-bar").style.width = `${(index / (STEPS.length - 1)) * 100}%`;
  if (index > 0) document.querySelector(`#${next} h1`).focus();
  if (next === "accounts") watchAccounts();
}

function lost() {
  if (!link || step === "done") return;
  link = null;
  wasLost = true;
  go("connect");
  showProblem(new SetupError("lost"));
}

/** Runs a button's work with the button disabled, showing whatever goes wrong. */
function onClick(id, work) {
  const button = $(id);
  button.addEventListener("click", async () => {
    button.disabled = true;
    wasLost = false;
    clearProblem();
    try {
      await work();
    } catch (e) {
      console.error(e);
      // If the cable came out, lost() has already said so.
      if (!wasLost) showProblem(e);
    } finally {
      button.disabled = false;
    }
  });
}

// ---- Steps ----

onClick("start-next", () => go("debugging"));
onClick("debugging-next", () => go("connect"));

onClick("connect-go", async () => {
  try {
    link = await (isDemo ? demo : usb).connect({ onWaiting: () => ($("allow").hidden = false), onLost: lost });
  } finally {
    $("allow").hidden = true;
  }
  try {
    const phone = await inspect(link);
    if (!phone.supported) throw new SetupError("old");
    if (phone.owner && phone.owner !== PACKAGE) throw new SetupError("other-owner", phone.owner);
    if (phone.owner === PACKAGE) await showUpdate(phone);
    else {
      go("accounts");
      renderBlockers(phone);
    }
  } catch (e) {
    // Let go of the phone, so that pressing Connect again works.
    const old = link;
    link = null;
    await old?.close().catch(() => {});
    throw e;
  }
});

function item(title, detail) {
  const li = document.createElement("li");
  const b = document.createElement("b");
  b.textContent = title;
  li.append(b);
  if (detail && detail !== title) {
    const span = document.createElement("span");
    span.textContent = detail;
    li.append(span);
  }
  return li;
}

function renderBlockers({ accounts, extraUsers }) {
  const clear = accounts.length + extraUsers.length === 0;
  $("account-list").replaceChildren(...accounts.map((a) => item(a.label, a.name)));
  $("account-block").hidden = accounts.length === 0;
  $("user-list").replaceChildren(...extraUsers.map((u) => item(u.name)));
  $("user-block").hidden = extraUsers.length === 0;
  $("all-clear").hidden = !clear;
  $("accounts-next").hidden = !clear;
  $("accounts-open").hidden = accounts.length === 0;
  $("accounts-force").hidden = clear;
  $("accounts-loading").hidden = true;
}

/** Keeps the list up to date while the person removes things on the phone. */
async function watchAccounts() {
  const mine = checking;
  for (const id of ["account-block", "user-block", "all-clear", "accounts-next", "accounts-open", "accounts-force"]) $(id).hidden = true;
  $("accounts-loading").hidden = false;
  while (mine === checking && link) {
    try {
      const phone = await inspect(link);
      if (mine !== checking) return;
      renderBlockers(phone);
    } catch (e) {
      if (mine !== checking || !link) return;
      console.error(e);
      showProblem(e);
      return;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

onClick("accounts-open", () => openAccounts(link));
onClick("accounts-next", () => go("install"));
onClick("accounts-force", () => go("install"));
onClick("install-back", () => go("accounts"));

function status(text, fraction) {
  $("install-status").hidden = false;
  $("install-text").textContent = text;
  const bar = $("install-bar");
  if (fraction === undefined) bar.removeAttribute("value");
  else bar.value = fraction;
}

async function download() {
  try {
    const release = await (await fetch("release.json", { cache: "no-cache" })).json();
    if (isDemo) return { release, apk: new Uint8Array() };
    const response = await fetch(release.file);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const apk = new Uint8Array(await response.arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", apk));
    const hex = [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (hex !== release.sha256) throw new Error("The download is damaged");
    return { release, apk };
  } catch (e) {
    throw new SetupError("download", String(e));
  }
}

async function installHold() {
  status("Downloading Hold");
  const { release, apk } = await download();
  status("Copying Hold to your phone", 0);
  await install(link, apk, release, (f) => (f < 1 ? status("Copying Hold to your phone", f) : status("Installing. If your phone asks, allow it.")));
}

onClick("install-go", async () => {
  $("install-back").hidden = true;
  try {
    await installHold();
    status("Setting up Hold");
    await makeOwner(link);
    await openHold(link).catch(() => {});
    await finish("Hold is set up", "Hold is open on your phone. It will take you through signing back in to your accounts and turning Hold on.");
  } finally {
    $("install-status").hidden = true;
    $("install-back").hidden = false;
  }
});

/** Hold already runs this phone: all that's left to offer is the newest version. */
async function showUpdate(phone) {
  const release = await (await fetch("release.json", { cache: "no-cache" })).json();
  if (phone.installedVersion >= release.versionCode) {
    return finish("Hold is already set up", "This phone has the newest version, so there's nothing to do.");
  }
  await install(link, (await download()).apk, release, () => {});
  await finish("Hold is up to date", "Hold was already set up on this phone, so it was only updated. Your settings and countdowns are unchanged.");
}

async function finish(title, body) {
  $("done-title").textContent = title;
  $("done-body").textContent = body;
  go("done");
  const old = link;
  link = null;
  await old.close().catch(() => {});
}

onClick("problem-copy", () => navigator.clipboard.writeText(`${$("problem-title").textContent}\n${$("problem-detail").textContent}`));

// ---- Can this browser do it? ----

if (isDemo) $("demo-note").hidden = false;
else if (/Android|iPhone|iPad/i.test(navigator.userAgent)) $("need-computer").hidden = false;
else if (!usb.supported()) $("need-browser").hidden = false;
if (!isDemo && (!usb.supported() || !$("need-computer").hidden)) $("start-next").hidden = true;
