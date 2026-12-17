import { LABEL_SUFFIX, shownName } from "./store/utils.js";

// Values longer than this are cut in the middle
const MAX_VALUE_LENGTH = 32;

// rowValues returns what a feed row shows of a build's params, as
// { name, title, value, short, label }, where a label's title is the name the
// search finds it by (branch for BRANCH_LABEL): the labels first, in the job's
// order, then the other params the build changed. Empty values and values at
// the job's default say nothing about the build and are left out, except the
// job's first label: it tells what was built, and a build of main should say
// so, though not the placeholder jobs use for none, unknown. job is { defaults: { NAME: value }, labels: [NAME] }, or null while
// unknown: then every value counts as changed. Without labels, the *_LABEL
// params are the labels, as on the server (Job.labelNames).
export function rowValues(params, job) {
    const defaults = job?.defaults || {};
    const labels = job?.labels?.length ? job.labels : (params || []).map((param) => Object.keys(param)[0]).filter((name) => name.endsWith(LABEL_SUFFIX));
    const shown = [];
    for (const param of params || []) {
        const [name, value] = Object.entries(param)[0] || [];
        const isDefault = Object.hasOwn(defaults, name) && defaults[name] === value;
        if (name === undefined || value === "" || (isDefault && (name !== labels[0] || value === "unknown"))) {
            continue;
        }
        const label = labels.includes(name);
        shown.push({ name, title: label ? shownName(name) : name, value, short: shortValue(value), label });
    }
    const rank = (name) => {
        const i = labels.indexOf(name);
        return i < 0 ? labels.length : i;
    };
    // sort is stable, so the other params keep their order
    return shown.sort((a, b) => rank(a.name) - rank(b.name));
}

// allValues returns all of a build's params, as the build's page shows them:
// those of rowValues, then the rest, which are empty or at the job's default
export function allValues(params, job) {
    const shown = rowValues(params, job);
    const names = new Set(shown.map((item) => item.name));
    const rest = (params || [])
        .map((param) => Object.entries(param)[0] || [])
        .filter(([name]) => name !== undefined && !names.has(name))
        .map(([name, value]) => ({ name, title: name, value, short: shortValue(value), label: false, unchanged: true }));
    return [...shown, ...rest];
}

// shortValue shortens a commit hash to 7 characters, and cuts a long value
// in the middle, keeping a leading ticket number such as T-4821
export function shortValue(value) {
    if (/^[0-9a-f]{40}$/i.test(value)) {
        return value.slice(0, 7);
    }
    if (value.length <= MAX_VALUE_LENGTH) {
        return value;
    }
    const ticket = /^([A-Za-z]+-\d+|#?\d+)/.exec(value);
    const head = ticket ? ticket[0] : value.slice(0, 14);
    return `${head}…${value.slice(-(MAX_VALUE_LENGTH - head.length - 1))}`;
}

// ordinal writes 1st, 2nd, 3rd, 4th, 11th, 21st…
export function ordinal(n) {
    const tens = n % 100;
    if (tens >= 11 && tens <= 13) {
        return `${n}th`;
    }
    return n + ({ 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th");
}

// splitTerms splits a search into its terms as the server does
// (SplitFilterQuery): at spaces outside quotes, keeping the quotes
export function splitTerms(query) {
    const terms = [];
    let current = "";
    let quote = null;
    for (const ch of query) {
        if ((ch === '"' || ch === "'") && (quote === null || quote === ch)) {
            quote = quote === null ? ch : null;
            current += ch;
        } else if (ch === " " && quote === null) {
            if (current) {
                terms.push(current);
            }
            current = "";
        } else {
            current += ch;
        }
    }
    if (current) {
        terms.push(current);
    }
    return terms;
}

// termText is a term without its quotes: +"a b" is +a b
function termText(term) {
    const sign = /^[+-]/.test(term) ? term[0] : "";
    const rest = term.slice(sign.length).replace(/^(["'])(.*)\1$/, "$2");
    return sign + rest;
}

// quoteTerm writes a term with quotes if it has a space or a quote, after
// its sign: +"status=timed out"
export function quoteTerm(term) {
    const sign = /^[+-]/.test(term) ? term[0] : "";
    const rest = term.slice(sign.length);
    if (!/[\s"']/.test(rest)) {
        return term;
    }
    return sign + (rest.includes('"') ? `'${rest}'` : `"${rest}"`);
}

export function hasTerm(query, term) {
    return splitTerms(query).some((t) => termText(t) === termText(term));
}

// withoutTerms leaves the given terms out of a search
export function withoutTerms(query, terms) {
    const drop = terms.map(termText);
    return splitTerms(query)
        .filter((t) => !drop.includes(termText(t)))
        .join(" ");
}

// toggleTerms adds the terms to a search, or takes them out if it has them
// all
export function toggleTerms(query, terms) {
    if (terms.length && terms.every((term) => hasTerm(query, term))) {
        return withoutTerms(query, terms);
    }
    const missing = terms.filter((term) => !hasTerm(query, term)).map(quoteTerm);
    return [query.trim(), ...missing].filter(Boolean).join(" ");
}

// The statuses of builds that ended, which "Running and queued" leaves out
export const DONE_STATUSES = ["finished", "failed", "aborted", "timed out", "skipped"];

// runValues returns the values to run a build again with, from its
// [{ NAME: value }], as [name, value] pairs, without those at the job's
// defaults ({ NAME: value }, null while unknown): the server uses them
// anyway, and one who may not edit jobs can't send a default that holds a
// quote or a secret reference
export function runValues(params, defaults) {
    return (params || [])
        .flatMap((param) => Object.entries(param))
        .filter(([name, value]) => !defaults || !Object.hasOwn(defaults, name) || defaults[name] !== value);
}

// dayStart is the start of a time's day, in the browser's time zone
function dayStart(time) {
    const day = new Date(time);
    day.setHours(0, 0, 0, 0);
    return day.getTime();
}

// dayTitle names a day: Today, Yesterday, Monday, 14 December, and with the
// year when it isn't this one
export function dayTitle(day, now) {
    const today = dayStart(now);
    if (day >= today) {
        return "Today";
    }
    // The day before noon yesterday is yesterday, also when the clocks
    // change and a day has 23 or 25 hours
    if (day === dayStart(today - 12 * 3600 * 1000)) {
        return "Yesterday";
    }
    const options = { weekday: "long", day: "numeric", month: "long" };
    if (new Date(day).getFullYear() !== new Date(now).getFullYear()) {
        options.year = "numeric";
    }
    return new Intl.DateTimeFormat(undefined, options).format(day);
}

// groupByDay splits builds, newest first, into [{ day, builds }] by the day
// they were created, which is the order they are in. Builds from before
// wakeci recorded that go by their start. A build with neither goes with the
// one above it, and so does one that started later than that one's day, so
// each day shows once.
export function groupByDay(builds, now) {
    const groups = [];
    let day = dayStart(now);
    for (const build of builds) {
        const time = [build.queuedAt, build.startedAt].find((t) => t && !t.startsWith("0001-"));
        if (time) {
            day = Math.min(day, dayStart(time));
        }
        if (groups.at(-1)?.day !== day) {
            groups.push({ day, builds: [] });
        }
        groups.at(-1).builds.push(build);
    }
    return groups;
}
