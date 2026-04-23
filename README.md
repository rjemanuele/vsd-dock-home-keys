# HomeKit Shortcuts — Stream Dock Plugin

Control any Apple Home accessory from a Stream Dock button. The button polls live state and displays it with a color-coded label. Pressing the button runs a configurable macOS Shortcut.

## Requirements

- macOS 12 Monterey or later (for the `shortcuts` CLI)
- [Docker](https://www.docker.com/) (for building and packaging)
- Stream Dock with software version 3.10.188.226 or later

## Setup

### 1. Create your Shortcuts

You need two Shortcuts per button: one to **read** the current state, one to **act** when the button is pressed. Open the **Shortcuts** app on your Mac to create them.

---

#### Get State Shortcut

This shortcut is polled every few seconds to update the button display.

1. Click **+** to create a new shortcut and give it a name like *"Garage Door State"*
2. In the search bar on the right, search for **"Get state"**
3. Select **"Get state of"** from the Home category — it will appear as *"Get state of [Home Accessory]"*
4. Click the blue **[Home Accessory]** placeholder and select your device from the list, then choose the characteristic to read:
   - Garage door → **Current Door State**
   - Light / switch → **On**
   - Lock → **Lock Current State**
   - Fan → **On**
   - Outlet → **On**
5. In the search bar, search for **"Stop and output"**
6. Select **"Stop and Output"** — it will appear as *"Stop and output [result]"*
7. Click the **[result]** placeholder and select the magic variable from step 3 (it will appear as the name of your accessory)

The shortcut should look like:
```
Get state of "Garage Door" Current Door State
Stop and Output [Garage Door - Current Door State]
```

> **Why "Stop and Output"?** Without it, the shortcut runs silently and the plugin receives no data. "Stop and Output" is what causes the result to be written to the output file the plugin reads.

The plugin understands the text that HomeKit returns — `"Open"`, `"Closed"`, `"On"`, `"Off"`, `"Locked"`, `"Unlocked"`, etc. You do not need to convert it to a number.

---

#### Action Shortcut

This shortcut runs when you press the button. It can do anything — toggle a device, activate a scene, or set a specific state.

**Option A — Toggle (simplest):**
1. Click **+** to create a new shortcut, e.g. *"Toggle Garage Door"*
2. Search for **"Set"** and select **"Set [Home Accessory]"** from the Home category
3. Click the accessory placeholder and select your device
4. Set the value to the action you want — for a toggle, add two **"Set"** actions with opposite states, or use **"Toggle"** if available for your device type

**Option B — Fixed state (more reliable for garage doors):**

Create two separate shortcuts: *"Open Garage Door"* and *"Close Garage Door"*, each with a single **"Set [Garage Door] to Open/Closed"** action. Then set both in the plugin's Property Inspector — it will call the right one based on current state.

**Option C — Run a Scene:**
1. Search for **"Set scene"** or **"Activate"**
2. Select your Home scene

---

#### Example: Garage Door

| Shortcut name | Actions |
|---|---|
| *Garage Door State* | Get state of [Garage Door] Current Door State → Stop and Output |
| *Open Garage Door* | Set [Garage Door] to Open |
| *Close Garage Door* | Set [Garage Door] to Close |

#### Example: Bedroom Light

| Shortcut name | Actions |
|---|---|
| *Bedroom Light State* | Get state of [Bedroom Light] On → Stop and Output |
| *Toggle Bedroom Light* | Toggle [Bedroom Light] |

#### Example: Front Door Lock

| Shortcut name | Actions |
|---|---|
| *Front Lock State* | Get state of [Front Door Lock] Lock Current State → Stop and Output |
| *Lock Front Door* | Set [Front Door Lock] to Locked |
| *Unlock Front Door* | Set [Front Door Lock] to Unlocked |

### 2. Install and deploy (local development)

```bash
make install   # Install npm dependencies via Docker
make deploy    # Install + copy bundle to Stream Dock plugins folder
```

Restart Stream Dock after deploying.

## Configuration

Add the **HomeKit Shortcut** action to a button, then open its Property Inspector:

| Field | Description |
|---|---|
| **Get State Shortcut** | Name of the shortcut that returns the current state |
| **Action Shortcut** | Name of the shortcut to run on button press |
| **Button Label** | Text shown at the bottom of the button (e.g. `GARAGE`, `LIGHTS`) |
| **Poll Interval** | How often to refresh state, in seconds (minimum 2, default 5) |
| **State Map** | Optional JSON to override label and color per state value (see below) |

## Built-in State Values

These common HomeKit output values are recognized automatically:

| Output | Label | Color |
|---|---|---|
| `on` / `1` / `true` | ON | Green |
| `off` / `0` / `false` | OFF | Red |
| `open` | OPEN | Green |
| `closed` | CLOSED | Red |
| `opening` | OPENING | Yellow |
| `closing` | CLOSING | Orange |
| `locked` | LOCKED | Blue |
| `unlocked` | UNLOCKED | Red |
| `armed` | ARMED | Red |
| `disarmed` | DISARMED | Green |
| `active` | ACTIVE | Green |
| `inactive` | INACTIVE | Red |

Unknown values are displayed as-is in gray.

## Custom State Map

To override colors or labels, paste JSON into the **State Map** field:

```json
{
  "on":  { "label": "RUNNING", "color": "#2ecc71" },
  "off": { "label": "IDLE",    "color": "#555555" }
}
```

Keys match shortcut output case-insensitively.

## Makefile Reference

```bash
# Development
make install    # Install npm dependencies via Docker
make deploy     # Install + copy bundle to Stream Dock plugins folder
make clean      # Remove node_modules, build artifacts, and dist/
make reinstall  # clean + install

# Distribution
make icons            # Generate plugin icon PNGs via Docker
make bundle           # Bundle JS + dependencies into a single file via ncc
make package          # icons + bundle + create dist/com.rje.homekit.sdPlugin.zip
make package-install  # package + unzip into Stream Dock plugins folder
make package-uninstall # Remove plugin from Stream Dock plugins folder
```

## Publishing to the VSD Plugin Store

### 1. Build the package

```bash
make package
```

This produces `dist/com.rje.homekit.sdPlugin.zip` — a self-contained bundle with:
- All plugin source files
- A single bundled `plugin/index.js` (no `node_modules` required at runtime)
- Plugin icons at 72px and 144px (@2x)

### 2. Submission checklist

Before submitting to the [VSD plugin store](https://key123.vip):

- [ ] Plugin icons present: `static/homekit-icon.png` and `static/homekit-icon@2x.png`
- [ ] `manifest.json` has accurate `Name`, `Description`, `Author`, `Version`, and `URL`
- [ ] `en.json` localization is complete
- [ ] Plugin tested on real Stream Dock hardware
- [ ] `CodePathMac` points to `plugin/index.js` (the bundled file in the zip)
- [ ] No `node_modules` directory in the zip
- [ ] macOS-only platform declared in `manifest.json` (plugin uses `shortcuts` CLI)

### 3. Icon specification

VSD requires PNG icons at two sizes. Replace the generated placeholders with proper artwork:

| File | Size | Used for |
|---|---|---|
| `static/homekit-icon.png` | 72 × 72 px | Action icon, category icon |
| `static/homekit-icon@2x.png` | 144 × 144 px | Retina displays |
