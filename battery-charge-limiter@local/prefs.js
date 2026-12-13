import Adw from 'gi://Adw';
import Gio from 'gi://Gio';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class BatteryChargeLimiterPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        const page = new Adw.PreferencesPage({
            title: _('General'),
            icon_name: 'battery-level-80-symbolic',
        });
        window.add(page);

        const limitGroup = new Adw.PreferencesGroup({
            title: _('Charge Limit'),
            description: _('Keeping the battery below full charge while plugged in reduces wear and extends its lifespan.'),
        });
        page.add(limitGroup);

        const limitRow = Adw.SpinRow.new_with_range(20, 99, 1);
        limitRow.set({
            title: _('Maximum Charge'),
            subtitle: _('Charging stops at this level when the limit is on'),
        });
        settings.bind('limit', limitRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        limitGroup.add(limitRow);

        const appearanceGroup = new Adw.PreferencesGroup({
            title: _('Appearance'),
        });
        page.add(appearanceGroup);

        const indicatorRow = new Adw.SwitchRow({
            title: _('Top Bar Indicator'),
            subtitle: _('Show an icon in the top bar while charging is limited'),
        });
        settings.bind('show-indicator', indicatorRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(indicatorRow);

        window._settings = settings;
    }
}
