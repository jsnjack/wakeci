// When a build should end, from its job's usual duration. The server sends
// eta, the median duration of the job's last finished builds, and etaSlow,
// their 90th percentile, in nanoseconds; both are 0 until the job has 3.
// Builds from before etaSlow have only eta.
import { isZeroTime } from "@/analytics.js";

const NS = 1e9;
const MS = 1e6;

// slowOf returns how long a slow but usual build takes: etaSlow, but at
// least a tenth more than eta, so a job whose builds all take as long isn't
// called slow a second past its usual time
function slowOf(build) {
    return Math.max(build.etaSlow || 0, build.eta * 1.1);
}

// estimate returns where a running build stands at now (ms):
//   { state: "none" } without an estimate, or before the build started;
//   { state: "left", left, finishAt } before the usual time;
//   { state: "soon" } between the usual time and a slow build's;
//   { state: "over", over } past a slow build's time: unusually slow.
// left and over are in nanoseconds, over from the usual time; finishAt is
// a Date. Each also has usual and slow, in nanoseconds.
export function estimate(build, now) {
    if (!build.eta || isZeroTime(build.startedAt)) {
        return { state: "none" };
    }
    const usual = build.eta;
    const slow = slowOf(build);
    const started = new Date(build.startedAt).getTime();
    const elapsed = Math.max(0, now - started) * MS;
    if (elapsed < usual) {
        return { state: "left", left: usual - elapsed, finishAt: new Date(started + usual / MS), usual, slow };
    }
    if (elapsed < slow) {
        return { state: "soon", usual, slow };
    }
    return { state: "over", over: elapsed - usual, usual, slow };
}

// slower returns how much longer than usual a finished build took, in
// nanoseconds, if it took as long as an unusually slow build; 0 otherwise
export function slower(build) {
    if (!build.eta || !build.duration || build.duration < slowOf(build)) {
        return 0;
    }
    return build.duration - build.eta;
}

// roughDuration writes nanoseconds as an estimate: "25s" (to the nearest 5
// seconds, at least 5), "3m", "1h 05m"
export function roughDuration(ns) {
    const s = ns / NS;
    if (s < 57.5) {
        return `${Math.max(5, Math.round(s / 5) * 5)}s`;
    }
    const m = Math.round(s / 60);
    if (m < 60) {
        return `${m}m`;
    }
    return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

// usualRange writes the usual time of a job's builds: "7m–10m", or "8m"
// where the two round to the same
export function usualRange({ usual, slow }) {
    const from = roughDuration(usual);
    const to = roughDuration(slow);
    return from === to ? from : `${from}–${to}`;
}

// stepText says how far along the main steps a build is, for a build without
// an estimate: "step 3 of 7" while one runs, "3 of 7 steps done" between them;
// "" for a build without main steps
export function stepText(tasks) {
    const main = (tasks || []).filter((task) => task.kind === "main");
    if (!main.length) {
        return "";
    }
    const running = main.findIndex((task) => task.status === "running");
    if (running >= 0) {
        return `step ${running + 1} of ${main.length}`;
    }
    const done = main.filter((task) => !["pending", "running"].includes(task.status)).length;
    return `${done} of ${main.length} steps done`;
}

// ringOf returns how far around a running build's icon its ring goes, from 0
// to 1: the running time against the usual duration, all of it from then
// on, or without an estimate the main steps that ended; null for a build
// without either
export function ringOf(build, now) {
    const guess = estimate(build, now);
    if (guess.state === "left") {
        return 1 - guess.left / guess.usual;
    }
    if (guess.state !== "none") {
        return 1;
    }
    const main = (build.tasks || []).filter((task) => task.kind === "main");
    if (!main.length) {
        return null;
    }
    return main.filter((task) => !["pending", "running"].includes(task.status)).length / main.length;
}

// clockTime writes a Date as the time of day, "14:32"
export function clockTime(date) {
    return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
}
