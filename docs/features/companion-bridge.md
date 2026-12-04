<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# A Phone as the Bluetooth Link

## What Riders Get

The computer that shows the ride is often not next to the bike: a Mac across the room, a TV, a laptop with weak Bluetooth. With ridrs, a phone next to the bike runs the **ridrs companion**:
- it holds the Bluetooth link to the trainer, the heart-rate strap and the controller;
- it forwards their traffic over the home Wi-Fi.

Riders do not configure anything:
- **Pairing takes one scan.** ridrs shows a QR code, the phone scans it, done. Or the rider types the 6-digit code from the phone.
- **The pairing is kept.** Later starts connect by themselves.
- **Both links at once.** A device that the computer and the phone can both reach is listed once per link, and the rider can switch it to the other link with one button.
- **Everything works through it,** trainer control and virtual shifting included ([the trainer follows the road](trainer-control.md)).

## Why It Is Hard

- **Wi-Fi is not Bluetooth.** Packets stall: up to 0.8 s were seen. Phones put apps to sleep, and Android cuts an app off the network when the screen goes off.
- **Two devices must agree on the state.** "Connected" on the computer must mean "connected" on the phone, through disconnects, forgets and restarts of either app. Otherwise the rider is stuck with no button that helps.
- **Clocks differ.** The phone's clock was measured 0.6 s off the computer's.
- **Devices must not care.** The trainer's decoder, the metrics and the replay should not know whether bytes came over Bluetooth or over Wi-Fi.
- **Security on a home network.** Anyone on the Wi-Fi could try to connect.

## How ridrs Solves It

**The network is just another transport** ([companion bridge](../architecture/ble-bridge.md)). To ridrs, the companion is a remote `ble.central`:
- it forwards raw GATT traffic and never decodes a payload;
- the device plugins, the metrics, the activity and the widgets are unchanged.

```text
 Companion (phone)                                    ridrs (computer)
 trainer ◄─BLE─► ridrs-ble (Rust)                      device-ftms-trainer ◄─ ble.central ─┐
                    │                                                                       │
                 BridgeServer + PairingAuthority        transport-ble-bridge (BridgeLink) ──┘
                    │                                       │
                 ridrs-bridge (Rust) ── WebSocket, mDNS ── ridrs-bridge (Rust)
```

- **A small protocol.**
  - Commands and answers are JSON over WebSocket, validated with zod.
  - Notifications are binary frames: a subscription id, the phone's time and the payload.
  - ridrs stamps each notification with its own clock when it arrives. The phone's time is kept for diagnostics only, so a wrong phone clock does no harm, and the bytes enter the [deterministic input queue](deterministic-replay.md) like any Bluetooth notification.
- **Found by mDNS, paired by a secret.**
  - The QR code carries a one-time secret, good for ten minutes. The 6-digit code locks for a minute after five wrong tries.
  - Both ways earn a token, which ridrs keeps in its encrypted secrets store.
  - Only one ridrs at a time is served.
- **Liveness without false alarms.** Both sides ping every second, and any message counts. After 5 s of silence either side closes the link, so a short Wi-Fi stall is not a connection loss. When the link closes, the phone releases every scan, subscription and Bluetooth connection.
- **Both sides always agree, and there is always a way out.**
  - Deliberate ends (disconnect, forget) are announced before the socket closes.
  - A disconnect stays until someone connects, across restarts of either app.
  - Forget reaches the other side even when it was away.
  - Connecting never hangs, and after 30 s ridrs says why (refused, network, timeout).
  - Scenarios tagged `@consistent` check after every step that "connected" on one side means "connected" on the other.
- **The same device over both links.** Advertising data (manufacturer and service data) and the name tell that two devices found over different links are one device ([ADR 0051](../decisions/0051-same-device-over-both-links-by-advertising-data.md)). Connecting stays per link, with the direct link first ([ADR 0042](../decisions/0042-device-links-in-the-peripheral-link.md), [ADR 0046](../decisions/0046-one-link-per-device-and-signal-strength.md)).
- **Versioned.** The protocol grew from 1.0 to 1.4: writes, signal strength and advertising data, writes with response and reads for trainer control, vanished devices. A companion sends new fields only to a ridrs that announced the version, and ridrs fails a call at once, with the reason, if the companion is too old ([ADR 0052](../decisions/0052-ble-write-with-response-read-and-indications.md)).
- **Kept awake.** On Android the companion keeps the screen on and holds a multicast lock and a low-latency Wi-Fi lock while in the foreground.
- **A developer companion with dummy trainers.** It adds simulated FTMS trainers next to real Bluetooth, so ridrs can be tried without hardware:
  - steady;
  - a ramp;
  - dropouts;
  - malformed packets;
  - sliders for power and cadence.

  Release builds contain none of this code, and a test checks it.

## Measured

- **Network quality, from the spike on real phones:** Wi-Fi stalls of up to 0.8 s, which the 5 s liveness tolerates, and a phone clock 0.6 s off, which the receive timestamps make harmless.
- **Release build:** checked on a Pixel 8 over wireless debugging ([release companion](../guide/release-companion-android.md)).
- **Without phones:**
  - the bridge scenarios run the real protocol and plugins on a simulated network;
  - a full ride over the bridge is covered (`tests/features/apps/ride-over-bridge.feature`);
  - `cargo test` covers the address filtering and the framing in Rust.

## Try It

The steps, from the QR code to the developer companion and the emulator probe, are in [getting started](../guide/getting-started.md#a-phone-as-the-bluetooth-link).

```bash
pnpm --filter @ridrs/companion tauri android dev
```

## Further

- Architecture: [companion bridge](../architecture/ble-bridge.md), [devices and metrics](../architecture/devices-and-metrics.md).
- Protocol: `packages/contracts/src/ble-bridge.ts`.
- Decisions:
  - [ADR 0018](../decisions/0018-companion-app-tauri-mobile.md): the companion app;
  - [ADR 0019](../decisions/0019-bridge-network-tokio-tungstenite-mdns-sd.md): the network;
  - [ADR 0020](../decisions/0020-simulated-bridge-network.md): scenarios on a simulated network;
  - [ADR 0021](../decisions/0021-qr-pairing-uqr-barcode-scanner.md): QR pairing;
  - [ADR 0051](../decisions/0051-same-device-over-both-links-by-advertising-data.md): the same device over both links.
- Code: `apps/companion/`, `packages/ble-bridge/`, `plugins/transport-ble-bridge/`, `plugins/bridge-connector-tauri/`, `crates/ridrs-bridge/`.
