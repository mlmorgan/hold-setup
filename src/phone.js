// Everything the page asks the phone to do. Takes a `link` ({ shell, push }) so it can be
// tested, and shown in demo mode, without a phone.

export const PACKAGE = "app.changedelay";
export const ADMIN = `${PACKAGE}/.AdminReceiver`;
const MIN_SDK = 30;

const ACCOUNT_NAMES = {
  "com.google": "Google",
  "com.google.work": "Google (work)",
  "com.osp.app.signin": "Samsung account",
  "com.whatsapp": "WhatsApp",
  "com.whatsapp.w4b": "WhatsApp Business",
  "com.xiaomi": "Xiaomi account",
  "com.facebook.auth.login": "Facebook",
  "com.facebook.messenger": "Messenger",
  "com.instagram.android": "Instagram",
  "org.telegram.messenger": "Telegram",
  "org.thoughtcrime.securesms": "Signal",
  "com.viber.voip": "Viber",
  "com.microsoft.workaccount": "Microsoft work account",
  "com.microsoft.office.outlook.USER_ACCOUNT": "Outlook",
  "com.linkedin.android": "LinkedIn",
  "com.twitter.android.auth.login": "X",
  "com.reddit.account": "Reddit",
};

/** Accounts signed in on the phone, from `dumpsys account`. */
export function parseAccounts(dump) {
  const found = new Map();
  for (const line of dump.split("\n")) {
    const m = line.match(/^\s*Account \{name=(.*), type=([^,}]+)\}\s*$/);
    if (m) found.set(`${m[2]}/${m[1]}`, { name: m[1], type: m[2], label: ACCOUNT_NAMES[m[2]] ?? m[2] });
  }
  return [...found.values()];
}

/** Users other than the main one, from `pm list users`: Secure Folder, Dual Apps, guests, work profiles. */
export function parseExtraUsers(list) {
  return [...list.matchAll(/UserInfo\{(\d+):(.*):[0-9a-fA-F]+\}/g)]
    .filter((m) => m[1] !== "0")
    .map((m) => ({ id: Number(m[1]), name: m[2] === "null" || !m[2] ? `User ${m[1]}` : m[2] }));
}

/** The package that is device owner, or null, from `dumpsys device_policy`. */
export function parseOwner(dump) {
  const m = dump.match(/Device Owner:[^\n]*\n\s*admin=ComponentInfo\{([^/}]+)\//);
  return m ? m[1] : null;
}

/** Turns a failed `dpm set-device-owner` into a reason the page can explain. */
export function ownerFailure(output) {
  if (/already some accounts/i.test(output)) return "accounts";
  if (/already several users/i.test(output)) return "users";
  if (/already set/i.test(output)) return "other-owner";
  if (/MANAGE_DEVICE_ADMINS|INTERACT_ACROSS_USERS|SecurityException/i.test(output)) return "security-settings";
  if (/ProvisioningPreCondition/i.test(output)) return "unsupported";
  return "unknown";
}

export function installFailure(output) {
  if (/UPDATE_INCOMPATIBLE|signatures do not match/i.test(output)) return "different-key";
  if (/INSUFFICIENT_STORAGE/i.test(output)) return "storage";
  if (/USER_RESTRICTED|VERIFICATION_FAILURE|ABORTED/i.test(output)) return "refused";
  return "install";
}

export class SetupError extends Error {
  constructor(reason, detail = "") {
    super(reason);
    this.reason = reason;
    this.detail = detail.trim();
  }
}

/** What the phone is, and what still stands in the way. Changes nothing. */
export async function inspect(link) {
  const [sdk, users, accounts, policy, pkg] = await Promise.all(
    [
      "getprop ro.build.version.sdk",
      "pm list users",
      "dumpsys account",
      "dumpsys device_policy",
      `dumpsys package ${PACKAGE}`,
    ].map((command) => link.shell(command)),
  );
  // An unreadable answer must not pass for "nothing in the way".
  if (!/UserInfo\{0:/.test(users) || !/Accounts: \d+/.test(accounts)) {
    throw new SetupError("unreadable", `${users}\n${accounts.slice(0, 2000)}`);
  }
  const version = pkg.match(/versionCode=(\d+)/);
  return {
    supported: Number(sdk) >= MIN_SDK,
    owner: parseOwner(policy),
    extraUsers: parseExtraUsers(users),
    accounts: parseAccounts(accounts),
    installedVersion: version ? Number(version[1]) : null,
  };
}

export const openAccounts = (link) => link.shell("am start -a android.settings.SYNC_SETTINGS");
export const openHold = (link) => link.shell(`am start -n ${PACKAGE}/.MainActivity`);

/** Installs the APK, unless this version or a newer one is already there. */
export async function install(link, apk, release, onProgress) {
  const { installedVersion } = await inspect(link);
  if (installedVersion !== null && installedVersion >= release.versionCode) return;
  const path = "/data/local/tmp/hold-setup.apk";
  try {
    await link.push(apk, path, onProgress);
    const out = await link.shell(`pm install -r ${path} 2>&1`);
    if (!/^Success/m.test(out)) throw new SetupError(installFailure(out), out);
  } finally {
    await link.shell(`rm -f ${path}`).catch(() => {});
  }
}

/** Makes Hold the device owner, and checks with Android that it really is. */
export async function makeOwner(link) {
  const out = await link.shell(`dpm set-device-owner ${ADMIN} 2>&1`);
  const owner = parseOwner(await link.shell("dumpsys device_policy"));
  if (owner !== PACKAGE) throw new SetupError(ownerFailure(out), out);
}
