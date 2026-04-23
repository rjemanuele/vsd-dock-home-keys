const { Plugins, Actions, log } = require('./utils/plugin');
const { exec } = require('child_process');

// Build an osascript command from an array of AppleScript lines + a positional arg.
// The shortcut name arrives as argv[1] inside the script, avoiding all quoting issues.
function osaCmd(lines, arg) {
    const flags = lines.map(l => `-e ${sq(l)}`).join(' ');
    return `osascript ${flags} ${sq(arg)}`;
}

const plugin = new Plugins();

// ─── Shortcut runners ────────────────────────────────────────────────────────

// Single-quote a string for safe shell interpolation.
// Handles names containing spaces, apostrophes, or other special characters.
function sq(s) {
    return `'${s.replace(/'/g, "'\\''")}'`;
}

function runShortcutWithOutput(name) {
    return new Promise((resolve, reject) => {
        const cmd = osaCmd([
            'on run argv',
            'tell application "Shortcuts Events"',
            'set r to run shortcut (item 1 of argv)',
            'return r',
            'end tell',
            'end run',
        ], name);
        exec(cmd, { timeout: 15000 }, (err, stdout, stderr) => {
            if (err) {
                const detail = [
                    err.message,
                    stdout?.trim() && `stdout: ${stdout.trim()}`,
                    stderr?.trim() && `stderr: ${stderr.trim()}`,
                ].filter(Boolean).join(' | ');
                return reject(new Error(`Shortcut "${name}" failed — ${detail}`));
            }
            resolve(stdout.trim());
        });
    });
}

function runShortcut(name) {
    return new Promise((resolve, reject) => {
        const cmd = osaCmd([
            'on run argv',
            'tell application "Shortcuts Events"',
            'run shortcut (item 1 of argv)',
            'end tell',
            'end run',
        ], name);
        exec(cmd, { timeout: 15000 }, (err, stdout, stderr) => {
            if (err) {
                const detail = [
                    err.message,
                    stdout?.trim() && `stdout: ${stdout.trim()}`,
                    stderr?.trim() && `stderr: ${stderr.trim()}`,
                ].filter(Boolean).join(' | ');
                return reject(new Error(`Shortcut "${name}" failed — ${detail}`));
            }
            resolve();
        });
    });
}

// ─── State resolution ─────────────────────────────────────────────────────────

// Built-in mappings for common HomeKit state text values.
// Keys are lowercased raw shortcut output.
const BUILT_IN = {
    // Power / generic boolean
    '0':         { label: 'OFF',      color: '#e74c3c' },
    '1':         { label: 'ON',       color: '#2ecc71' },
    'false':     { label: 'OFF',      color: '#e74c3c' },
    'true':      { label: 'ON',       color: '#2ecc71' },
    'on':        { label: 'ON',       color: '#2ecc71' },
    'off':       { label: 'OFF',      color: '#e74c3c' },
    // Door / window (text)
    'open':      { label: 'OPEN',     color: '#2ecc71' },
    'closed':    { label: 'CLOSED',   color: '#e74c3c' },
    'opening':   { label: 'OPENING',  color: '#f1c40f' },
    'closing':   { label: 'CLOSING',  color: '#e67e22' },
    // Lock
    'locked':    { label: 'LOCKED',   color: '#3498db' },
    'unlocked':  { label: 'UNLOCKED', color: '#e74c3c' },
    'jammed':    { label: 'JAMMED',   color: '#e74c3c' },
    // Security
    'armed':     { label: 'ARMED',    color: '#e74c3c' },
    'disarmed':  { label: 'DISARMED', color: '#2ecc71' },
    'triggered': { label: 'ALARM',    color: '#e74c3c' },
    // Misc
    'stopped':   { label: 'STOPPED',  color: '#95a5a6' },
    'active':    { label: 'ACTIVE',   color: '#2ecc71' },
    'inactive':  { label: 'INACTIVE', color: '#e74c3c' },
    'idle':      { label: 'IDLE',     color: '#95a5a6' },
};

// Float characteristic values returned by Shortcuts differ by device type.
const DEVICE_FLOATS = {
    garage: {
        '0.0': { label: 'OPEN',    color: '#2ecc71' },
        '1.0': { label: 'CLOSED',  color: '#e74c3c' },
        '2.0': { label: 'OPENING', color: '#f1c40f' },
        '3.0': { label: 'CLOSING', color: '#e67e22' },
        '4.0': { label: 'STOPPED', color: '#95a5a6' },
    },
    // outlet / bulb / fan: boolean On characteristic — 0=Off, 1=On
    default: {
        '0.0': { label: 'OFF', color: '#e74c3c' },
        '1.0': { label: 'ON',  color: '#2ecc71' },
    },
};

function resolveAppearance(rawValue, stateMapJson, actionType) {
    const key = String(rawValue).trim().toLowerCase();

    let custom = {};
    try { custom = JSON.parse(stateMapJson || '{}'); } catch (_) {}

    const floats = DEVICE_FLOATS[actionType] || DEVICE_FLOATS.default;
    // Custom map wins, then device-type floats, then generic built-in, then raw text
    const entry = custom[key] ?? custom[rawValue] ?? floats[key] ?? BUILT_IN[key];
    if (entry) return entry;

    // Unknown value: show the raw text in neutral gray
    return { label: String(rawValue).toUpperCase().slice(0, 10), color: '#95a5a6' };
}

// ─── Icon rendering ───────────────────────────────────────────────────────────

function makeIcon(rawValue, settings, actionType) {
    const { label, color } = resolveAppearance(rawValue, settings.stateMap, actionType);
    const deviceLabel = (settings.buttonLabel || '').toUpperCase().slice(0, 12);

    // Scale font size to label length
    const fontSize = label.length <= 4 ? 30 : label.length <= 7 ? 22 : 16;

    const svg = `<svg width="144" height="144" xmlns="http://www.w3.org/2000/svg">
  <rect width="144" height="144" rx="10" fill="#111111"/>
  <rect width="144" height="6" rx="0" fill="${color}" opacity="0.85"/>
  <circle cx="72" cy="64" r="40" fill="${color}" opacity="0.12"/>
  <circle cx="72" cy="64" r="28" fill="${color}" opacity="0.10"/>
  <text x="72" y="${64 + fontSize * 0.38}"
        font-family="Arial,sans-serif" font-weight="bold" font-size="${fontSize}"
        fill="${color}" text-anchor="middle">${label}</text>
  <line x1="18" y1="106" x2="126" y2="106" stroke="${color}" stroke-width="0.6" opacity="0.25"/>
  <text x="72" y="128"
        font-family="Arial,sans-serif" font-size="13" font-weight="600"
        fill="#707070" text-anchor="middle" letter-spacing="0.5">${deviceLabel}</text>
</svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function makeErrorIcon(message) {
    const svg = `<svg width="144" height="144" xmlns="http://www.w3.org/2000/svg">
  <rect width="144" height="144" rx="10" fill="#111111"/>
  <rect width="144" height="6" fill="#e74c3c" opacity="0.7"/>
  <text x="72" y="60" font-family="Arial,sans-serif" font-size="32" fill="#e74c3c" text-anchor="middle">!</text>
  <text x="72" y="90" font-family="Arial,sans-serif" font-size="11" fill="#666" text-anchor="middle">Shortcut</text>
  <text x="72" y="104" font-family="Arial,sans-serif" font-size="11" fill="#666" text-anchor="middle">error</text>
</svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

// ─── State classification ──────────────────────────────────────────────────────
// Determines which of the two directional shortcuts to run on key press.

const ACTIVE_STATES = new Set([
    'on', 'open', 'opening', 'unlocked', 'disarmed', 'active', 'triggered', 'true', '1',
]);
const INACTIVE_STATES = new Set([
    'off', 'closed', 'closing', 'locked', 'armed', 'inactive', 'idle', 'stopped', 'false', '0',
]);

// HomeKit float values from Shortcuts — semantics differ by device type:
//   garage: 0=Open(active)  1=Closed(inactive)  2=Opening(active)  3=Closing(inactive)  4=Stopped(inactive)
//   others: 0=Off(inactive) 1=On(active)
function classifyState(raw, actionType) {
    const key = String(raw).trim().toLowerCase();
    if (actionType === 'garage') {
        if (key === '0.0' || key === '2.0') return 'active';
        if (key === '1.0' || key === '3.0' || key === '4.0') return 'inactive';
    } else {
        if (key === '1.0') return 'active';
        if (key === '0.0') return 'inactive';
    }
    if (ACTIVE_STATES.has(key))   return 'active';
    if (INACTIVE_STATES.has(key)) return 'inactive';
    return 'unknown';
}

function pickShortcut(s, lastRaw, actionType) {
    if (lastRaw != null) {
        const cls = classifyState(lastRaw, actionType);
        if (cls === 'active'   && s.deactivateShortcut) return s.deactivateShortcut;
        if (cls === 'inactive' && s.activateShortcut)   return s.activateShortcut;
    }
    // State not yet known — prefer actionShortcut, then activateShortcut, then deactivateShortcut
    return s.actionShortcut || s.activateShortcut || s.deactivateShortcut || null;
}

// ─── Plugin action ─────────────────────────────────────────────────────────────

const pollingTimers  = {};
const pollingBusy    = {};  // per-context guard: skip poll if previous one is still running
const lastKnownState = {};  // per-context: last raw value from getStateShortcut
const actionTypes    = {};  // per-context: last segment of action UUID (garage/bulb/fan/outlet)

// All action types share identical behaviour — one instance handles all four.
const homekitAction = new Actions({
    default: {
        getStateShortcut:   '',
        activateShortcut:   '',
        deactivateShortcut: '',
        actionShortcut:     '',
        buttonLabel:        '',
        stateMap:           '',
        pollInterval:       5
    },

    async _willAppear({ context, payload, action }) {
        actionTypes[context] = action?.split('.').pop() || 'outlet';
        const s = this.data[context];
        const label = s?.buttonLabel || context.slice(0, 8);
        log.info(`[${label}] appeared — getState="${s?.getStateShortcut}" activate="${s?.activateShortcut}" deactivate="${s?.deactivateShortcut}" toggle="${s?.actionShortcut}"`);

        if (s?.getStateShortcut) {
            try {
                const raw = await runShortcutWithOutput(s.getStateShortcut);
                lastKnownState[context] = raw;
                log.info(`[${label}] initial state: "${raw}"`);
                plugin.setImage(context, makeIcon(raw, s, actionTypes[context]));
            } catch (e) {
                log.error(`[${label}] initial poll failed: ${e.message}`);
                plugin.setImage(context, makeErrorIcon());
            }
        } else {
            log.info(`[${label}] no getStateShortcut configured — skipping initial poll`);
        }

        const interval = Math.max(2, Number(s?.pollInterval) || 5) * 1000;
        log.info(`[${label}] polling every ${interval / 1000}s`);

        pollingTimers[context] = setInterval(async () => {
            if (pollingBusy[context]) {
                log.info(`[${label}] poll skipped — previous still running`);
                return;
            }
            const s = this.data[context];
            if (!s?.getStateShortcut) return;
            pollingBusy[context] = true;
            try {
                const raw = await runShortcutWithOutput(s.getStateShortcut);
                if (raw !== lastKnownState[context]) {
                    log.info(`[${label}] state changed: "${lastKnownState[context]}" → "${raw}"`);
                }
                lastKnownState[context] = raw;
                plugin.setImage(context, makeIcon(raw, s, actionTypes[context]));
            } catch (e) {
                log.error(`[${label}] poll failed: ${e.message}`);
            } finally {
                pollingBusy[context] = false;
            }
        }, interval);
    },

    _willDisappear({ context }) {
        const label = this.data[context]?.buttonLabel || context.slice(0, 8);
        log.info(`[${label}] disappeared — stopping poll`);
        clearInterval(pollingTimers[context]);
        delete pollingTimers[context];
        delete pollingBusy[context];
        delete lastKnownState[context];
        delete actionTypes[context];
    },

    async keyUp({ context }) {
        const s = this.data[context];
        const label = s?.buttonLabel || context.slice(0, 8);
        const shortcut = pickShortcut(s, lastKnownState[context], actionTypes[context]);

        log.info(`[${label}] key pressed — last state: "${lastKnownState[context]}" → running: "${shortcut}"`);

        if (!shortcut) {
            log.error(`[${label}] key pressed but no shortcut configured`);
            plugin.showAlert(context);
            return;
        }
        try {
            await runShortcut(shortcut);
            log.info(`[${label}] shortcut "${shortcut}" completed`);
            plugin.showOk(context);
            // Re-poll immediately so the icon reflects the new state
            if (s.getStateShortcut && !pollingBusy[context]) {
                pollingBusy[context] = true;
                try {
                    const raw = await runShortcutWithOutput(s.getStateShortcut);
                    if (raw !== lastKnownState[context]) {
                        log.info(`[${label}] post-action state: "${lastKnownState[context]}" → "${raw}"`);
                    }
                    lastKnownState[context] = raw;
                    plugin.setImage(context, makeIcon(raw, s, actionTypes[context]));
                } catch (e) {
                    log.error(`[${label}] post-action poll failed: ${e.message}`);
                }
                pollingBusy[context] = false;
            }
        } catch (e) {
            log.error(`[${label}] shortcut "${shortcut}" failed: ${e.message}`);
            plugin.showAlert(context);
        }
    }
});

// Register all four action types — last segment of UUID matches property name
plugin.garage = homekitAction;
plugin.bulb   = homekitAction;
plugin.fan    = homekitAction;
plugin.outlet = homekitAction;
