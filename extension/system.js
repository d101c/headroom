// What the computer is currently doing with each setting. Reads only, all
// asynchronous; shared by the Shell side and the preferences.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'load_contents_async');
Gio._promisify(Gio.DBusProxy, 'new_for_bus');
Gio._promisify(Gio.DBusProxy.prototype, 'call');

const LOADER_NAME = 'org.scx.Loader';
const LOADER_PATH = '/org/scx/Loader';

export const Mode = {AUTO: 0, GAMING: 1, POWERSAVE: 2, LOWLATENCY: 3, SERVER: 4};

async function readText(path) {
    try {
        const [bytes] = await Gio.File.new_for_path(path).load_contents_async(null);
        return new TextDecoder().decode(bytes).trim();
    } catch {
        return null;
    }
}

/** The sched_ext scheduler loaded in the kernel, or null for the kernel's own. */
export async function kernelScheduler() {
    const state = await readText('/sys/kernel/sched_ext/state');
    if (state === null)
        return {supported: false, name: null};
    if (state !== 'enabled')
        return {supported: true, name: null};
    const ops = await readText('/sys/kernel/sched_ext/root/ops');
    return {supported: true, name: ops ? `scx_${ops.split('_')[0]}` : 'sched_ext'};
}

/** Swap areas, with zram ones told apart. */
export async function swapAreas() {
    const text = await readText('/proc/swaps') ?? '';
    return text.split('\n').slice(1).filter(l => l).map(line => {
        const [name, , sizeKb, usedKb, priority] = line.split(/\s+/);
        return {
            name,
            zram: name.startsWith('/dev/zram'),
            sizeKb: Number(sizeKb),
            usedKb: Number(usedKb),
            priority: Number(priority),
        };
    });
}

export function congestionControl() {
    return readText('/proc/sys/net/ipv4/tcp_congestion_control');
}

/** Highest x86-64 level the processor can run: 1 to 4, or 0 when unknown. */
export async function cpuLevel() {
    const text = await readText('/proc/cpuinfo');
    const line = text?.split('\n').find(l => l.startsWith('flags'));
    if (!line)
        return 0;
    const flags = new Set(line.split(':')[1].trim().split(' '));
    const has = names => names.every(n => flags.has(n));
    if (!has(['cx16', 'lahf_lm', 'popcnt', 'sse4_1', 'sse4_2', 'ssse3']))
        return 1;
    if (!has(['avx', 'avx2', 'bmi1', 'bmi2', 'f16c', 'fma', 'abm', 'movbe']))
        return 2;
    if (!has(['avx512f', 'avx512bw', 'avx512cd', 'avx512dq', 'avx512vl']))
        return 3;
    return 4;
}

export async function cpuCount() {
    const text = await readText('/proc/cpuinfo') ?? '';
    return Math.max(1, text.split('\n').filter(l => l.startsWith('processor')).length);
}

/** Host names of the package mirrors of an Ubuntu system, empty elsewhere. */
export async function packageMirrors() {
    const text = await readText('/etc/apt/sources.list.d/ubuntu.sources') ?? '';
    const hosts = new Set();
    for (const line of text.split('\n')) {
        const match = line.match(/^URIs:\s*https?:\/\/([^/\s]+)/);
        if (match)
            hosts.add(match[1]);
    }
    return [...hosts];
}

/** Client of scx_loader, the scheduler loader of the sched-ext project. */
export class Loader {
    async _proxy() {
        this._dbus ??= await Gio.DBusProxy.new_for_bus(
            Gio.BusType.SYSTEM,
            Gio.DBusProxyFlags.DO_NOT_CONNECT_SIGNALS | Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES |
                Gio.DBusProxyFlags.DO_NOT_AUTO_START,
            null, LOADER_NAME, LOADER_PATH, LOADER_NAME, null);
        return this._dbus;
    }

    /** True when the service is installed, running or not. */
    async available() {
        try {
            const bus = await Gio.DBusProxy.new_for_bus(
                Gio.BusType.SYSTEM,
                Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES | Gio.DBusProxyFlags.DO_NOT_CONNECT_SIGNALS,
                null, 'org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', null);
            const names = [];
            for (const method of ['ListNames', 'ListActivatableNames']) {
                const reply = await bus.call(method, null, Gio.DBusCallFlags.NONE, -1, null);
                names.push(...reply.deepUnpack()[0]);
            }
            return names.includes(LOADER_NAME);
        } catch {
            return false;
        }
    }

    async supported() {
        try {
            const proxy = await this._proxy();
            const reply = await proxy.call('org.freedesktop.DBus.Properties.Get',
                new GLib.Variant('(ss)', [LOADER_NAME, 'SupportedSchedulers']),
                Gio.DBusCallFlags.NO_AUTO_START, -1, null);
            return reply.deepUnpack()[0].deepUnpack();
        } catch {
            return [];
        }
    }

    // Both calls make polkit ask for an administrator password, unless one
    // was given in the last few minutes.
    async start(name, mode = Mode.AUTO) {
        const proxy = await this._proxy();
        await proxy.call('SwitchScheduler', new GLib.Variant('(su)', [name, mode]),
            Gio.DBusCallFlags.ALLOW_INTERACTIVE_AUTHORIZATION, -1, null);
    }

    async stop() {
        const proxy = await this._proxy();
        await proxy.call('StopScheduler', null,
            Gio.DBusCallFlags.ALLOW_INTERACTIVE_AUTHORIZATION, -1, null);
    }
}
