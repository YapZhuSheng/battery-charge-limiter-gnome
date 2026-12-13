// Battery Charge Limiter — Quick Settings toggle for the kernel's
// charge_control_end_threshold, modelled on GNOME Shell's own Power Mode toggle.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickMenuToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');
Gio._promisify(Gio.File.prototype, 'load_contents_async');

const HELPER = '/usr/local/libexec/battery-charge-limiter-helper';
const POWER_SUPPLY_DIR = '/sys/class/power_supply';
const THRESHOLD_FILE = 'charge_control_end_threshold';
const PRESETS = [60, 70, 80, 90];
const FULL = 100;

// pkexec exit codes
const PKEXEC_DISMISSED = 126;
const PKEXEC_NOT_AUTHORIZED = 127;

function findThresholdFile() {
    try {
        const dir = Gio.File.new_for_path(POWER_SUPPLY_DIR);
        const enumerator = dir.enumerate_children('standard::name',
            Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = enumerator.next_file(null))) {
            const name = info.get_name();
            if (!name.startsWith('BAT'))
                continue;
            const file = dir.get_child(name).get_child(THRESHOLD_FILE);
            if (file.query_exists(null))
                return file;
        }
    } catch (e) {
        console.warn(`Battery Charge Limiter: ${e.message}`);
    }
    return null;
}

function iconForLevel(level) {
    const rounded = Math.min(100, Math.max(0, Math.floor(level / 10) * 10));
    return `battery-level-${rounded}-symbolic`;
}

const ChargeLimitToggle = GObject.registerClass(
class ChargeLimitToggle extends QuickMenuToggle {
    _init(settings, thresholdFile) {
        super._init({
            title: _('Charge Limit'),
            iconName: iconForLevel(settings.get_int('limit')),
            toggleMode: false,
        });

        this._settings = settings;
        this._thresholdFile = thresholdFile;
        this._current = null;
        this._busy = false;
        this._items = new Map();

        this.connect('clicked', () => {
            const target = this.checked ? FULL : this._settings.get_int('limit');
            this._setLimit(target).catch(logError);
        });

        this.menu.setHeader(iconForLevel(this._settings.get_int('limit')),
            _('Charge Limit'),
            _('Stop charging early to extend battery lifespan'));

        this._itemsSection = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._itemsSection);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.menu.addSettingsAction(_('Power Settings'), 'gnome-power-panel.desktop');

        this.menu.connect('open-state-changed', (_menu, isOpen) => {
            if (isOpen)
                this.refresh().catch(logError);
        });

        this._settings.connectObject(
            'changed::limit', () => this._onPreferredLimitChanged(),
            this);

        this._rebuildItems();
        this.refresh().catch(logError);
    }

    _presets() {
        const preferred = this._settings.get_int('limit');
        return [...new Set([...PRESETS, preferred])].sort((a, b) => a - b);
    }

    _rebuildItems() {
        this._itemsSection.removeAll();
        this._items.clear();

        for (const level of this._presets()) {
            /* Translators: a charge limit level, e.g. "80%" */
            const label = _('%d%%').format(level);
            const item = new PopupMenu.PopupImageMenuItem(label, iconForLevel(level));
            item.connect('activate', () => {
                this._setLimit(level).then(ok => {
                    if (ok)
                        this._settings.set_int('limit', level);
                }).catch(logError);
            });
            this._items.set(level, item);
            this._itemsSection.addMenuItem(item);
        }

        this._sync();
    }

    _onPreferredLimitChanged() {
        this._rebuildItems();

        // Keep an active limit in sync with changes made in Preferences.
        const preferred = this._settings.get_int('limit');
        if (this.checked && this._current !== preferred)
            this._setLimit(preferred).catch(logError);
    }

    async refresh() {
        try {
            const [contents] = await this._thresholdFile.load_contents_async(null);
            const value = parseInt(new TextDecoder().decode(contents).trim(), 10);
            this._current = Number.isNaN(value) ? null : value;
        } catch (e) {
            console.warn(`Battery Charge Limiter: cannot read threshold: ${e.message}`);
            this._current = null;
        }
        this._sync();
    }

    _sync() {
        const current = this._current;
        const limited = current !== null && current < FULL;

        for (const [level, item] of this._items) {
            item.setOrnament(level === current
                ? PopupMenu.Ornament.CHECK
                : PopupMenu.Ornament.NONE);
        }

        let subtitle;
        if (current === null)
            subtitle = _('Unavailable');
        else if (limited)
            subtitle = _('%d%%').format(current);
        else
            subtitle = _('Off');

        this.set({
            checked: limited,
            subtitle,
            iconName: iconForLevel(limited ? current : this._settings.get_int('limit')),
        });
    }

    async _setLimit(level) {
        if (this._busy)
            return false;

        if (!GLib.file_test(HELPER, GLib.FileTest.IS_EXECUTABLE)) {
            Main.notifyError(_('Battery Charge Limiter'),
                _('The helper is not installed. Run install.sh from the extension sources.'));
            return false;
        }

        this._busy = true;
        this.reactive = false;
        try {
            const proc = Gio.Subprocess.new(['pkexec', HELPER, String(level)],
                Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE);
            const [, stderr] = await proc.communicate_utf8_async(null, null);

            if (proc.get_successful()) {
                this._current = level;
                return true;
            }

            const status = proc.get_exit_status();
            if (status === PKEXEC_DISMISSED)
                return false;

            const reason = status === PKEXEC_NOT_AUTHORIZED
                ? _('Not authorized to change the charge limit.')
                : stderr?.trim() || _('Unknown error');
            Main.notifyError(_('Could not change the charge limit'), reason);
            return false;
        } catch (e) {
            Main.notifyError(_('Could not change the charge limit'), e.message);
            return false;
        } finally {
            this._busy = false;
            this.reactive = true;
            await this.refresh();
        }
    }

    destroy() {
        this._settings.disconnectObject(this);
        super.destroy();
    }
});

const ChargeLimitIndicator = GObject.registerClass(
class ChargeLimitIndicator extends SystemIndicator {
    _init(settings, thresholdFile) {
        super._init();

        this._settings = settings;
        this._indicator = this._addIndicator();

        this._toggle = new ChargeLimitToggle(settings, thresholdFile);
        this._toggle.bind_property('icon-name',
            this._indicator, 'icon-name',
            GObject.BindingFlags.SYNC_CREATE);

        this._toggle.connect('notify::checked', () => this._syncIndicator());
        this._settings.connectObject('changed::show-indicator',
            () => this._syncIndicator(), this);
        this._syncIndicator();

        this.quickSettingsItems.push(this._toggle);

        // Re-read the threshold each time Quick Settings opens, so changes
        // made elsewhere (scripts, other tools) are reflected.
        Main.panel.statusArea.quickSettings.menu.connectObject(
            'open-state-changed', (_menu, isOpen) => {
                if (isOpen)
                    this._toggle.refresh().catch(logError);
            }, this);
    }

    _syncIndicator() {
        this._indicator.visible =
            this._toggle.checked && this._settings.get_boolean('show-indicator');
    }

    destroy() {
        this._settings.disconnectObject(this);
        Main.panel.statusArea.quickSettings.menu.disconnectObject(this);
        this.quickSettingsItems.forEach(item => item.destroy());
        this.quickSettingsItems = [];
        super.destroy();
    }
});

export default class BatteryChargeLimiterExtension extends Extension {
    enable() {
        const thresholdFile = findThresholdFile();
        if (!thresholdFile) {
            console.warn('Battery Charge Limiter: no battery with charge threshold support found');
            return;
        }

        this._settings = this.getSettings();
        this._indicator = new ChargeLimitIndicator(this._settings, thresholdFile);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
        this._settings = null;
    }
}
