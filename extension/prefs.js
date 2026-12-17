import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import * as System from './system.js';

const MEASURE_SECONDS = 30;
const HISTORY_MAX = 20;

function textRow(text) {
    const label = new Gtk.Label({
        label: text, wrap: true, xalign: 0,
        margin_top: 10, margin_bottom: 10, margin_start: 12, margin_end: 12,
    });
    return new Gtk.ListBoxRow({child: label, activatable: false});
}

function commandRow(title, command) {
    const row = new Adw.ActionRow({title, subtitle: command, subtitle_selectable: true});
    row.add_css_class('property');
    const button = new Gtk.Button({
        icon_name: 'edit-copy-symbolic', valign: Gtk.Align.CENTER,
        tooltip_text: _('Copy the command'),
    });
    button.add_css_class('flat');
    button.connect('clicked', () => Gdk.Display.get_default().get_clipboard().set(command));
    row.add_suffix(button);
    return row;
}

function settingRow(title, paragraphs) {
    const row = new Adw.ExpanderRow({title});
    for (const paragraph of paragraphs)
        row.add_row(textRow(paragraph));
    return row;
}

function formatGb(kb) {
    return _('%s GB').replace('%s', (kb / 1048576).toFixed(1));
}

export default class HeadroomPreferences extends ExtensionPreferences {
    async fillPreferencesWindow(window) {
        this._settings = this.getSettings();
        this._loader = new System.Loader();
        this._load = [];
        window.set_default_size(720, 780);
        window.add(this._settingsPage());
        window.add(this._measurePage());
        window.connect('close-request', () => {
            this._closed = true;
            this._cancelMeasure?.();
            this._stopLoad();
            return false;
        });
        this._closed = false;
        await this._refresh();
    }

    _settingsPage() {
        const page = new Adw.PreferencesPage({
            title: _('Settings'), icon_name: 'preferences-system-symbolic',
        });

        const intro = new Adw.PreferencesGroup({
            title: _('What makes a desktop stutter'),
            description: _('Rarely a lack of power: usually a queue that is badly ordered. ' +
                'Each setting below acts on one queue. Open a row to read what it does, ' +
                'then measure before and after on the Measure page.'),
        });
        page.add(intro);

        const main = new Adw.PreferencesGroup({title: _('Settings that showed a gain')});
        page.add(main);

        this._schedulerRow = settingRow(_('Processor: who runs first'), [
            _('Programs take turns on the processor. The kernel gives every program a fair share, ' +
              'so when sixteen computations run, the desktop waits in line like the others.'),
            _('A sched_ext scheduler replaces that rule while the computer runs, without a restart. ' +
              'scx_lavd watches each task: one that wakes up often for a short job and that others wait for ' +
              '(the desktop, sound, the pointer) goes first; a computation that never pauses goes after.'),
            _('If the scheduler fails, the kernel takes back its own at once. ' +
              'Turning it off here lasts until the next restart; what starts at boot is set in scx_loader\'s configuration.'),
        ]);
        this._schedulerSwitch = new Gtk.Switch({valign: Gtk.Align.CENTER});
        // Also emitted by set_active() in _refresh().
        this._schedulerSwitch.connect('state-set', (_switch, state) => {
            if (state !== this._schedulerActive)
                this._setScheduler(state);
            return true;
        });
        this._schedulerRow.add_suffix(this._schedulerSwitch);
        this._loaderHelp = commandRow(_('scx_loader is not installed. How to install it'),
            'https://github.com/d101c/headroom#installing-the-scheduler');
        this._schedulerRow.add_row(this._loaderHelp);
        main.add(this._schedulerRow);

        this._zramRow = settingRow(_('Memory: what happens when it is full'), [
            _('When memory runs out, the kernel moves what is least used to the disk, and reading it back is slow. ' +
              'That is when a computer freezes for seconds.'),
            _('zram keeps that overflow in memory instead, compressed. Reading it back is many times faster ' +
              'than from a disk, at the price of a little processor time. The swap on disk stays as a second line.'),
            _('It only matters when memory is nearly full: with plenty of free memory, nothing changes.'),
        ]);
        this._zramHelp = commandRow(_('Turn it on (takes effect at the next restart)'),
            'sudo apt install systemd-zram-generator');
        this._zramRow.add_row(this._zramHelp);
        main.add(this._zramRow);

        const minor = new Adw.PreferencesGroup({
            title: _('Settings with a small or narrow gain'),
            description: _('Shown so that you know what they are. None of them makes the desktop smoother.'),
        });
        page.add(minor);

        this._bbrRow = settingRow(_('Network: how fast to send'), [
            _('Congestion control decides how fast this computer sends data. The usual rule (cubic) slows down ' +
              'when packets are lost; BBR measures the link and keeps its speed on a lossy line such as busy Wi-Fi.'),
            _('It acts only on what this computer sends: uploads, video calls, backups. Downloads do not change.'),
        ]);
        this._bbrRow.add_row(commandRow(_('Turn it on'),
            'echo "net.ipv4.tcp_congestion_control = bbr" | sudo tee /etc/sysctl.d/90-bbr.conf && sudo sysctl --system'));
        minor.add(this._bbrRow);

        this._packagesRow = settingRow(_('Packages built for recent processors'), [
            _('Most distributions build their programs for any 64-bit processor since 2003. ' +
              'A build for the x86-64-v3 level uses instructions added around 2013 (AVX2).'),
            _('The gain is a few percent in heavy computation such as compression, video or local AI, ' +
              'and none in how smooth the desktop feels. It replaces many packages: try it in a virtual machine first.'),
        ]);
        this._packagesHelp = commandRow(_('Turn it on (Ubuntu 25.10 and later)'),
            'echo \'APT::Architecture-Variants "amd64v3";\' | sudo tee /etc/apt/apt.conf.d/99-amd64v3 && sudo apt update && sudo apt full-upgrade');
        this._packagesRow.add_row(this._packagesHelp);
        minor.add(this._packagesRow);

        this._mirrorRow = settingRow(_('Package mirror'), [
            _('Updates are downloaded from a mirror. One that is close to you can be several times faster; ' +
              'it changes how long updates take, nothing else.'),
            _('Choose it in Software & Updates, under "Download from".'),
        ]);
        minor.add(this._mirrorRow);

        const password = new Adw.PreferencesGroup({title: _('Why a password is asked')});
        const passwordRow = settingRow(_('What happens when you flip the first switch'), [
            _('Choosing who runs on the processor concerns every user of the computer, so the system reserves it ' +
              'to an administrator. The extension itself never runs as administrator and never sees your password.'),
            _('It sends a request to scx_loader, a system service. That service asks polkit, the part of the system ' +
              'that shows the password window, whether you are allowed. The answer is remembered for a few minutes.'),
            _('The other settings are not changed by the extension: it shows the command, and you run it yourself in a terminal.'),
        ]);
        password.add(passwordRow);
        page.add(password);
        return page;
    }

    _measurePage() {
        const page = new Adw.PreferencesPage({
            title: _('Measure'), icon_name: 'utilities-system-monitor-symbolic',
        });
        const group = new Adw.PreferencesGroup({
            title: _('Before and after'),
            description: _('For %d seconds the desktop sets itself an alarm every 4 milliseconds and notes how late each one rings. ' +
                'An alarm more than 8 ms late is counted as a hold-up: at 60 images per second, that is a frame at risk. ' +
                'Measure, change one setting, measure again.').replace('%d', MEASURE_SECONDS),
        });
        page.add(group);

        this._restButton = this._measureRow(group, _('At rest'),
            _('Leave the computer alone during the measurement.'), false);
        this._loadButton = this._measureRow(group, _('Under load'),
            _('Starts two computations per processor thread, then stops them. The fan will speed up.'), true);
        this._progress = new Gtk.ProgressBar({margin_top: 12, visible: false});
        group.add(this._progress);

        this._historyGroup = new Adw.PreferencesGroup({title: _('Results')});
        const clear = new Gtk.Button({label: _('Clear'), valign: Gtk.Align.CENTER});
        clear.add_css_class('flat');
        clear.connect('clicked', () => {
            this._settings.set_strv('history', []);
            this._showHistory();
        });
        this._historyGroup.set_header_suffix(clear);
        page.add(this._historyGroup);
        this._historyRows = [];
        this._showHistory();
        return page;
    }

    _measureRow(group, title, subtitle, withLoad) {
        const row = new Adw.ActionRow({title, subtitle});
        const button = new Gtk.Button({label: _('Measure'), valign: Gtk.Align.CENTER});
        button.connect('clicked', () => this._measure(withLoad));
        row.add_suffix(button);
        group.add(row);
        return button;
    }

    async _refresh() {
        const [scheduler, available, swaps, congestion, level, mirrors] = await Promise.all([
            System.kernelScheduler(), this._loader.available(), System.swapAreas(),
            System.congestionControl(), System.cpuLevel(), System.packageMirrors(),
        ]);
        if (this._closed)
            return;

        this._schedulerActive = scheduler.name !== null;
        this._schedulerSwitch.set_state(this._schedulerActive);
        this._schedulerSwitch.set_active(this._schedulerActive);
        this._schedulerSwitch.sensitive = scheduler.supported && available;
        this._loaderHelp.visible = scheduler.supported && !available;
        if (!scheduler.supported)
            this._schedulerRow.subtitle = _('Not possible: this kernel has no sched_ext');
        else if (scheduler.name)
            this._schedulerRow.subtitle = _('Active: %s').replace('%s', scheduler.name);
        else
            this._schedulerRow.subtitle = _('Off: the kernel\'s own scheduler is running');

        const zram = swaps.filter(s => s.zram);
        this._zramHelp.visible = zram.length === 0;
        this._zramRow.subtitle = zram.length
            ? _('Active: %s of compressed swap').replace('%s', formatGb(zram.reduce((sum, s) => sum + s.sizeKb, 0)))
            : _('Off: the overflow goes to the disk');

        this._bbrRow.subtitle = congestion === 'bbr'
            ? _('Active: BBR')
            : _('Off: %s is in use').replace('%s', congestion ?? '?');

        this._packagesHelp.visible = level >= 3 && mirrors.length > 0;
        this._packagesRow.subtitle = level >= 3
            ? _('This processor can run x86-64-v%d packages').replace('%d', level)
            : _('This processor cannot run them');

        this._mirrorRow.visible = mirrors.length > 0;
        this._mirrorRow.subtitle = _('In use: %s').replace('%s', mirrors.join(', '));
    }

    async _setScheduler(on) {
        try {
            if (on)
                await this._loader.start(this._settings.get_string('scheduler'));
            else
                await this._loader.stop();
        } catch (e) {
            if (!e.matches?.(Gio.DBusError, Gio.DBusError.ACCESS_DENIED))
                console.warn(`Headroom: ${e.message}`);
        }
        await this._refresh();
    }

    async _measure(withLoad) {
        this._restButton.sensitive = this._loadButton.sensitive = false;
        this._progress.visible = true;
        this._progress.fraction = 0;
        if (withLoad)
            await this._startLoad();

        const started = GLib.get_monotonic_time();
        const tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._progress.fraction = Math.min(1, (GLib.get_monotonic_time() - started) / (MEASURE_SECONDS * 1e6));
            return GLib.SOURCE_CONTINUE;
        });
        const result = await this._askShell();
        GLib.source_remove(tick);
        this._stopLoad();
        if (this._closed)
            return;

        if (result) {
            const [scheduler, swaps] = await Promise.all([System.kernelScheduler(), System.swapAreas()]);
            const entry = {
                ...result, load: withLoad, time: Math.floor(Date.now() / 1000),
                scheduler: scheduler.name, zram: swaps.some(s => s.zram),
            };
            delete entry.id;
            const history = [JSON.stringify(entry), ...this._settings.get_strv('history')];
            this._settings.set_strv('history', history.slice(0, HISTORY_MAX));
        }
        this._showHistory(result ? null : _('No answer from the desktop: is the extension turned on?'));
        this._progress.visible = false;
        this._restButton.sensitive = this._loadButton.sensitive = true;
    }

    _askShell() {
        return new Promise(resolve => {
            const id = GLib.uuid_string_random();
            let changed = 0, timeout = 0;
            const finish = value => {
                this._settings.disconnect(changed);
                if (timeout)
                    GLib.source_remove(timeout);
                this._cancelMeasure = null;
                resolve(value);
            };
            this._cancelMeasure = () => finish(null);
            changed = this._settings.connect('changed::probe-result', () => {
                let result = null;
                try {
                    result = JSON.parse(this._settings.get_string('probe-result'));
                } catch {
                    return;
                }
                if (result.id === id)
                    finish(result);
            });
            timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, MEASURE_SECONDS + 15, () => {
                timeout = 0;
                finish(null);
                return GLib.SOURCE_REMOVE;
            });
            this._settings.set_value('probe-request', new GLib.Variant('(su)', [id, MEASURE_SECONDS]));
        });
    }

    async _startLoad() {
        const count = 2 * await System.cpuCount();
        const flags = Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE;
        try {
            for (let i = 0; i < count; i++)
                this._load.push(Gio.Subprocess.new(['sha256sum', '/dev/zero'], flags));
        } catch (e) {
            console.warn(`Headroom: ${e.message}`);
        }
    }

    _stopLoad() {
        for (const process of this._load)
            process.force_exit();
        this._load = [];
    }

    _showHistory(message = null) {
        for (const row of this._historyRows)
            this._historyGroup.remove(row);
        this._historyRows = [];
        const add = row => {
            this._historyGroup.add(row);
            this._historyRows.push(row);
        };
        if (message)
            add(new Adw.ActionRow({title: message}));
        const history = this._settings.get_strv('history');
        if (!history.length && !message)
            add(new Adw.ActionRow({title: _('Nothing measured yet')}));
        for (const text of history) {
            let entry;
            try {
                entry = JSON.parse(text);
            } catch {
                continue;
            }
            const when = GLib.DateTime.new_from_unix_local(entry.time).format('%H:%M');
            const title = _('%d hold-ups, longest %s ms')
                .replace('%d', entry.stalls).replace('%s', entry.worst);
            const setup = [
                entry.load ? _('under load') : _('at rest'),
                entry.scheduler ?? _('kernel scheduler'),
                entry.zram ? _('zram on') : _('zram off'),
            ].join(' · ');
            const row = new Adw.ActionRow({title, subtitle: `${when} · ${setup}`});
            row.add_suffix(new Gtk.Label({
                label: _('99 %% under %s ms').replace('%s', entry.p99).replace('%%', '%'),
            }));
            add(row);
        }
    }
}
