/// <reference path="../utils/common.js" />
/// <reference path="../utils/action.js" />

const $local = false, $back = false, $dom = {
    main: $('#mainWrapper')
};

const FIELDS = ['getStateShortcut', 'activateShortcut', 'deactivateShortcut', 'actionShortcut', 'buttonLabel', 'stateMap', 'pollInterval'];

const $propEvent = {
    didReceiveSettings({ settings }) {
        FIELDS.forEach(key => {
            const el = document.getElementById(key);
            if (el && settings[key] != null) el.value = settings[key];
        });
    },
    didReceiveGlobalSettings() {},
    sendToPropertyInspector() {}
};

FIELDS.forEach(key => {
    const el = document.getElementById(key);
    if (!el) return;
    el.addEventListener('input', () => {
        if (typeof $settings !== 'undefined' && $settings) $settings[key] = el.value;
    });
});
