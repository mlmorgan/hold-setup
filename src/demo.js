// A pretend phone for ?demo, so the page can be looked at without one. Nothing leaves the browser.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function connect({ onWaiting }) {
  onWaiting();
  await wait(1500);
  const accounts = [
    ["you@example.com", "com.google"],
    ["WhatsApp", "com.whatsapp"],
  ];
  let owner = false;
  // Pretends the person is removing accounts on the phone.
  const timer = setInterval(() => accounts.shift() ?? clearInterval(timer), 4000);
  const answers = [
    [/version\.sdk/, () => "34"],
    [/list users/, () => "Users:\n\tUserInfo{0:Owner:c13} running"],
    [/dumpsys account/, () => `  Accounts: ${accounts.length}\n` + accounts.map(([n, t]) => `    Account {name=${n}, type=${t}}`).join("\n")],
    [/device_policy/, () => (owner ? "Device Owner: \n    admin=ComponentInfo{app.changedelay/app.changedelay.AdminReceiver}" : "")],
    [/pm install/, () => "Success"],
    [/set-device-owner/, () => ((owner = true), "Success")],
  ];
  return {
    async shell(command) {
      await wait(command.includes("install") ? 1200 : 30);
      return answers.find(([pattern]) => pattern.test(command))?.[1]() ?? "";
    },
    async push(bytes, path, onProgress) {
      for (let i = 1; i <= 20; i++) {
        await wait(80);
        onProgress(i / 20);
      }
    },
    async close() {},
  };
}
