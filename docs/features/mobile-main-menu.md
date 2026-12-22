<!-- SPDX-License-Identifier: CC-BY-SA-4.0 -->

# Navigating the main app on a phone

## What riders get

Switch between **Ride** and **Training** at the bottom. Open the menu at the top right for **Devices**, **Garage**, **Profile**, **Settings**, background jobs when present, and **Trash**. The dot on the menu follows the device status.

## Why it is hard

The window can be narrow on desktop and wide on a phone in landscape. The bin needs to accept a dragged workout even while the menu is closed.

## How it works

The mobile layout reuses the same area buttons and actions. Dragging a removable item reveals the bin beside the menu until the drag ends. Back closes the menu before leaving the page underneath.

## Dimensions

The header occupies 52 CSS pixels inside the safe area. On compact displays, Next Ride, search and the import cards share a 16 CSS pixel side margin. Import descriptions wrap.

## Try it

Open Training, open the menu, then press Back. Training stays selected. Open Devices and return. Rotate the phone and check both bars.

## Further reading

[Layout decision](../decisions/0263-mobile-main-menu.md) and [manual check](../testing/manual-checks/mobile-main-menu.md).
