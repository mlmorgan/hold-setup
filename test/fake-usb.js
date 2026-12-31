// Gives the page a WebUSB "phone" that is really an adbd listening on TCP, such as an emulator's
// port 5555. The page's own USB and adb code runs unchanged.
import net from "node:net";

export async function bridge(page, port, { busy = false } = {}) {
  let socket, buffer = Buffer.alloc(0), wake = () => {}, payload = 0, closed = false;
  await page.exposeFunction("__open", () => new Promise((resolve, reject) => {
    socket?.destroy();
    buffer = Buffer.alloc(0); payload = 0; closed = false;
    socket = net.connect(port, "127.0.0.1", resolve);
    socket.on("error", reject);
    socket.on("data", (d) => { buffer = Buffer.concat([buffer, d]); wake(); });
    socket.on("close", () => { closed = true; wake(); });
  }));
  await page.exposeFunction("__close", () => { socket?.destroy(); });
  await page.exposeFunction("__out", (b64) => new Promise((r) => { socket.write(Buffer.from(b64, "base64"), () => r()); }));
  // One USB transfer is either a 24-byte header or that packet's payload.
  await page.exposeFunction("__in", async () => {
    const size = payload || 24;
    while (buffer.length < size) {
      if (closed) return null;
      await new Promise((r) => (wake = r));
    }
    const data = buffer.subarray(0, size);
    buffer = buffer.subarray(size);
    payload = payload ? 0 : data.readUInt32LE(12);
    return data.toString("base64");
  });
  await page.addInitScript((busy) => {
    const alternate = {
      alternateSetting: 0, interfaceClass: 0xff, interfaceSubclass: 0x42, interfaceProtocol: 1,
      endpoints: [{ endpointNumber: 1, direction: "in", packetSize: 512 }, { endpointNumber: 1, direction: "out", packetSize: 512 }],
    };
    const interface_ = { interfaceNumber: 0, claimed: false, alternate, alternates: [alternate] };
    const configuration = { configurationValue: 1, interfaces: [interface_] };
    const gone = () => new DOMException("The device was disconnected.", "NetworkError");
    const device = {
      vendorId: 0x18d1, productId: 0x4ee7, serialNumber: "test", productName: "Test phone", opened: false,
      configurations: [configuration], configuration,
      async open() { await __open(); this.opened = true; },
      async close() { this.opened = false; interface_.claimed = false; await __close(); },
      async claimInterface() { if (busy) throw new DOMException("Unable to claim interface.", "NetworkError"); interface_.claimed = true; },
      async selectConfiguration() {}, async selectAlternateInterface() {},
      async transferIn() {
        const b64 = await __in();
        if (b64 === null) { usb.unplug(); throw gone(); }
        return { status: "ok", data: new DataView(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer) };
      },
      async transferOut(_, data) {
        const bytes = new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength);
        let s = "";
        for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
        if (s) await __out(btoa(s));
        return { status: "ok", bytesWritten: bytes.length };
      },
    };
    globalThis.USBConnectionEvent = class extends Event { constructor(type, init) { super(type); this.device = init.device; } };
    const usb = new EventTarget();
    usb.requestDevice = async () => device;
    usb.getDevices = async () => [device];
    usb.unplug = () => usb.dispatchEvent(new USBConnectionEvent("disconnect", { device }));
    Object.defineProperty(navigator, "usb", { value: usb });
  }, busy);
}
