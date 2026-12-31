// The real phone, over USB, using Tango (ya-webadb).
import { Adb, AdbDaemonTransport } from "@yume-chan/adb";
import AdbWebCredentialStore from "@yume-chan/adb-credential-web";
import { AdbDaemonWebUsbDeviceManager, AdbDaemonWebUsbDevice } from "@yume-chan/adb-daemon-webusb";
import { SetupError } from "./phone.js";

export const supported = () => Boolean(AdbDaemonWebUsbDeviceManager.BROWSER);

/** Must be called from a click. Resolves once the person has tapped Allow on the phone. */
export async function connect({ onWaiting, onLost }) {
  const device = await AdbDaemonWebUsbDeviceManager.BROWSER.requestDevice();
  if (!device) throw new SetupError("no-device");
  onWaiting();

  let connection;
  try {
    connection = await device.connect();
  } catch (e) {
    throw new SetupError(e instanceof AdbDaemonWebUsbDevice.DeviceBusyError ? "busy" : "connect", String(e));
  }
  let transport;
  try {
    transport = await AdbDaemonTransport.authenticate({
      serial: device.serial,
      connection,
      credentialStore: new AdbWebCredentialStore("Hold setup"),
    });
  } catch (e) {
    throw new SetupError("connect", String(e));
  }
  const adb = new Adb(transport);
  transport.disconnected.then(onLost, onLost);

  return {
    shell: (command) => adb.subprocess.noneProtocol.spawnWaitText(command),
    async push(bytes, path, onProgress) {
      const sync = await adb.sync();
      const chunk = 64 * 1024;
      let sent = 0;
      try {
        await sync.write({
          filename: path,
          permission: 0o644,
          file: new ReadableStream({
            pull(controller) {
              if (sent >= bytes.length) return controller.close();
              controller.enqueue(bytes.subarray(sent, sent + chunk));
              sent = Math.min(sent + chunk, bytes.length);
              onProgress(sent / bytes.length);
            },
          }),
        });
      } finally {
        await sync.dispose();
      }
    },
    close: () => adb.close(),
  };
}
