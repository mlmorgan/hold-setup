import test from "node:test";
import assert from "node:assert/strict";
import { PACKAGE, inspect, install, installFailure, makeOwner, ownerFailure, parseAccounts, parseExtraUsers, parseOwner } from "../src/phone.js";

test("lists accounts once, with friendly names, whatever is in the account name", () => {
  const dump = `User UserInfo{0:Owner:c13}:
  Accounts: 3
    Account {name=a@example.com, type=com.google}
    Account {name=odd, name}@x, type=t.acct}
    Account {name=a@example.com, type=com.google}

  Active Sessions: 0
  RegisteredServicesCache: 1 services
    ServiceInfo: AuthenticatorDescription {type=com.google}, ComponentInfo{com.google.android.gms/x}, uid 10119`;
  assert.deepEqual(parseAccounts(dump), [
    { name: "a@example.com", type: "com.google", label: "Google" },
    { name: "odd, name}@x", type: "t.acct", label: "t.acct" },
  ]);
});

test("finds extra users but not the owner", () => {
  const list = "Users:\n\tUserInfo{0:Matt:c13} running\n\tUserInfo{150:Secure Folder:10061030} running\n\tUserInfo{11:null:410}";
  assert.deepEqual(parseExtraUsers(list), [{ id: 150, name: "Secure Folder" }, { id: 11, name: "User 11" }]);
});

test("reads the device owner, and ignores profile owners", () => {
  assert.equal(parseOwner("  Device Owner: \n    admin=ComponentInfo{app.changedelay/app.changedelay.AdminReceiver}\n    name="), PACKAGE);
  assert.equal(parseOwner("  Profile Owner (User 0): \n    admin=ComponentInfo{com.other/x}"), null);
});

test("explains Android's refusals", () => {
  assert.equal(ownerFailure("java.lang.IllegalStateException: Not allowed to set the device owner because there are already some accounts on the device"), "accounts");
  assert.equal(ownerFailure("Not allowed to set the device owner because there are already several users on the device"), "users");
  assert.equal(ownerFailure("Trying to set the device owner (x), but device owner (y) is already set."), "other-owner");
  assert.equal(ownerFailure("java.lang.SecurityException: Neither user 2000 nor current process has android.permission.MANAGE_DEVICE_ADMINS."), "security-settings");
  assert.equal(ownerFailure("java.lang.IllegalStateException: Unexpected @ProvisioningPreCondition 99"), "unsupported");
  assert.equal(installFailure("Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: ...]"), "different-key");
});

const phone = (answers) => {
  const sent = [];
  return {
    sent,
    async shell(command) {
      sent.push(command);
      return Object.entries(answers).find(([k]) => command.includes(k))?.[1] ?? "";
    },
    async push() { sent.push("push"); },
  };
};
const ready = { "list users": "UserInfo{0:Owner:c13} running", "dumpsys account": "  Accounts: 0" };

test("an answer it can't read is an error, not an all clear", async () => {
  await assert.rejects(inspect(phone({ "list users": "Users:\n UserInfo{0:Owner:c13}", "dumpsys account": "Permission Denial" })), { reason: "unreadable" });
});

test("never replaces a newer Hold", async () => {
  const link = phone({ ...ready, "dumpsys package": "versionCode=14 minSdk=30" });
  await install(link, new Uint8Array(), { versionCode: 13 }, () => {});
  assert.ok(!link.sent.includes("push"));
});

test("doesn't take Android's word for success", async () => {
  await assert.rejects(makeOwner(phone({ "set-device-owner": "Success", device_policy: "" })), { reason: "unknown" });
});
