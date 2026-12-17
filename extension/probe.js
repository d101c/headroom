// Measures how late the Shell's main loop runs a timer that is due every
// few milliseconds. A late timer means the loop was busy, or that the kernel
// did not give the Shell a processor in time: both show up as a stutter.
import GLib from 'gi://GLib';

const PERIOD_MS = 4;
const STALL_MS = 8;

export class Probe {
    constructor() {
        this._source = 0;
    }

    /** Runs for `seconds`, then calls back with the summary. */
    start(seconds, done) {
        this.stop();
        const delays = [];
        const end = GLib.get_monotonic_time() + seconds * 1e6;
        let last = GLib.get_monotonic_time();
        this._source = GLib.timeout_add(GLib.PRIORITY_HIGH, PERIOD_MS, () => {
            const now = GLib.get_monotonic_time();
            delays.push(Math.max(0, (now - last) / 1000 - PERIOD_MS));
            last = now;
            if (now < end)
                return GLib.SOURCE_CONTINUE;
            this._source = 0;
            done(summarize(delays, seconds));
            return GLib.SOURCE_REMOVE;
        });
    }

    stop() {
        if (this._source) {
            GLib.source_remove(this._source);
            this._source = 0;
        }
    }
}

export function summarize(delays, seconds) {
    const sorted = [...delays].sort((a, b) => a - b);
    const at = q => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 0;
    const round = v => Math.round(v * 10) / 10;
    return {
        seconds,
        samples: sorted.length,
        stalls: sorted.filter(d => d >= STALL_MS).length,
        median: round(at(0.5)),
        p99: round(at(0.99)),
        worst: round(at(1)),
    };
}
