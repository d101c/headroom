import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {Probe} from './probe.js';
import {Loader, Mode, kernelScheduler} from './system.js';

export default class HeadroomExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._loader = new Loader();
        this._probe = new Probe();
        this._requestId = this._settings.connect('changed::probe-request', () => this._onRequest());

        // Quick Settings builds its tiles after extensions are enabled at
        // login: look for the Power Mode menu until it is there.
        this._waitId = 0;
        if (!this._addToPowerMenu()) {
            let tries = 0;
            this._waitId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                if (!this._addToPowerMenu() && ++tries < 30)
                    return GLib.SOURCE_CONTINUE;
                this._waitId = 0;
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    disable() {
        if (this._waitId) {
            GLib.source_remove(this._waitId);
            this._waitId = 0;
        }
        this._settings.disconnect(this._requestId);
        this._probe.stop();
        if (this._menu) {
            this._menu.disconnect(this._openId);
            this._separator.destroy();
            this._switch.destroy();
            this._details.destroy();
        }
        this._menu = null;
        this._separator = null;
        this._switch = null;
        this._details = null;
        this._probe = null;
        this._loader = null;
        this._settings = null;
    }

    // One switch in the Power Mode menu, under the list of profiles.
    _addToPowerMenu() {
        const toggle = Main.panel.statusArea.quickSettings._powerProfiles?.quickSettingsItems[0];
        if (!toggle)
            return false;

        this._menu = toggle.menu;
        this._switch = new PopupMenu.PopupSwitchMenuItem(_('Responsive Under Load'), false);
        // 'toggled' is also emitted when the state is set from _refresh():
        // only a state that differs from the kernel's is a request.
        this._switch.connect('toggled', (_item, state) => {
            if (state !== this._active)
                this._setScheduler(state);
        });
        this._details = new PopupMenu.PopupMenuItem(_('Explanations and Measurements'));
        this._details.connect('activate', () => this.openPreferences());
        this._separator = new PopupMenu.PopupSeparatorMenuItem();
        this._menu.addMenuItem(this._separator, 1);
        this._menu.addMenuItem(this._switch, 2);
        this._menu.addMenuItem(this._details, 3);

        this._openId = this._menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._refresh();
        });
        this._refresh();
        return true;
    }

    async _refresh() {
        const [scheduler, available] = await Promise.all([kernelScheduler(), this._loader.available()]);
        if (!this._switch)
            return;
        this._active = scheduler.name !== null;
        this._switch.setToggleState(this._active);
        this._switch.setSensitive(scheduler.supported && available);
    }

    async _setScheduler(on) {
        const loader = this._loader;
        try {
            if (on)
                await loader.start(this._settings.get_string('scheduler'), Mode.AUTO);
            else
                await loader.stop();
        } catch (e) {
            // A dismissed password prompt lands here too; the switch is set
            // back from what the kernel reports just below.
            if (!e.matches?.(Gio.DBusError, Gio.DBusError.ACCESS_DENIED))
                console.warn(`Headroom: ${e.message}`);
        }
        if (this._loader)
            await this._refresh();
    }

    // The preferences window is another process: it asks for a measurement
    // through GSettings and reads the answer the same way.
    _onRequest() {
        const [id, seconds] = this._settings.get_value('probe-request').deepUnpack();
        if (!id || seconds < 1 || seconds > 120)
            return;
        this._probe.start(seconds, summary => {
            this._settings.set_string('probe-result', JSON.stringify({id, ...summary}));
        });
    }
}
