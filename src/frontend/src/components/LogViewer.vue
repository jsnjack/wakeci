<template>
    <div
        ref="root"
        class="log-view stack gap-0"
        :class="{ failed, all, 'only-matching': onlyMatching && matchCount > 0 }"
        data-cy="log-viewer"
        @keydown="onKeyDown"
    >
        <div
            ref="bar"
            class="log-bar cluster gap-1"
        >
            <slot name="title" />
            <!-- The task's own row is out of sight above -->
            <b
                v-if="isStuck && !$slots.title"
                class="log-name text-sm ellipsis"
                >{{ task.name }}</b
            >
            <span
                v-if="$slots.title && !searchOpen"
                class="grow"
            ></span>
            <template v-if="searchOpen">
                <label class="input-icon log-search">
                    <i class="icon small">search</i>
                    <input
                        ref="searchInput"
                        v-model="query"
                        type="search"
                        class="input"
                        aria-label="Search the log"
                        placeholder="Search the log"
                        data-cy="log-search"
                        @keydown.enter.prevent="$event.shiftKey ? previous() : next()"
                        @keydown.esc.prevent="closeSearch"
                    />
                </label>
                <span
                    class="muted text-sm nums nowrap-text"
                    data-cy="log-search-count"
                    >{{ countText }}</span
                >
                <button
                    type="button"
                    class="btn btn-ghost btn-icon btn-sm"
                    aria-label="Previous match"
                    data-tip="Previous (Shift+Enter)"
                    :disabled="!matchCount"
                    @click="previous"
                >
                    <i class="icon small">keyboard_arrow_up</i>
                </button>
                <button
                    type="button"
                    class="btn btn-ghost btn-icon btn-sm"
                    aria-label="Next match"
                    data-tip="Next (Enter)"
                    :disabled="!matchCount"
                    @click="next"
                >
                    <i class="icon small">keyboard_arrow_down</i>
                </button>
                <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    :aria-pressed="caseSensitive ? 'true' : 'false'"
                    aria-label="Match case"
                    data-tip="Match case"
                    @click="caseSensitive = !caseSensitive"
                >
                    Aa
                </button>
                <label class="cluster nowrap gap-1 text-sm log-toggle">
                    <input
                        v-model="onlyMatching"
                        type="checkbox"
                        data-cy="log-only-matching"
                    />
                    Only matching lines
                </label>
            </template>
            <button
                v-else
                type="button"
                class="btn btn-ghost btn-icon btn-sm"
                aria-label="Search the log"
                data-tip="Search (Ctrl+F)"
                data-cy="log-search-open"
                @click="openSearch"
            >
                <i class="icon small">search</i>
            </button>
            <span
                v-if="searchOpen || !$slots.title"
                class="grow"
            ></span>
            <span
                v-if="all && dropped"
                class="muted text-sm"
                >The first {{ dropped.toLocaleString("en-US") }} lines aren't shown</span
            >
            <label
                v-if="running"
                class="cluster nowrap text-sm log-toggle"
                data-tip="Keep the newest lines in sight, task after task (Ctrl+Alt+F)"
            >
                Follow
                <input
                    type="checkbox"
                    role="switch"
                    class="small"
                    :checked="follow"
                    data-cy="log-follow"
                    @change="$emit('follow', $event.target.checked)"
                />
            </label>
            <button
                type="button"
                class="btn btn-ghost btn-icon btn-sm"
                :aria-pressed="wrap ? 'true' : 'false'"
                aria-label="Wrap long lines"
                data-tip="Wrap long lines"
                @click="wrap = !wrap"
            >
                <i class="icon small">wrap_text</i>
            </button>
            <button
                v-if="canFold"
                type="button"
                class="btn btn-ghost btn-icon btn-sm"
                aria-label="Show only the end"
                data-tip="Show only the end"
                data-cy="log-show-end"
                @click="showEnd"
            >
                <i class="icon small">unfold_less</i>
            </button>
            <button
                v-if="marked"
                type="button"
                class="btn btn-ghost btn-icon btn-sm"
                aria-label="Copy the marked lines"
                data-tip="Copy the marked lines"
                data-cy="log-copy-lines"
                @click="copyMarked"
            >
                <i class="icon small">content_copy</i>
            </button>
            <button
                type="button"
                class="btn btn-ghost btn-icon btn-sm"
                aria-label="Reload the log"
                data-tip="Reload"
                data-cy="reload"
                @click="load()"
            >
                <i class="icon small">sync</i>
            </button>
            <a
                class="btn btn-ghost btn-icon btn-sm"
                :href="rawURL"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Raw log"
                data-tip="Raw log"
            >
                <i class="icon small">open_in_new</i>
            </a>
        </div>
        <button
            v-if="!all && dropped"
            type="button"
            class="log-more text-sm"
            data-cy="log-show-all"
            @click="showAll()"
        >
            <i class="icon small">unfold_more</i>
            {{ isHuge ? "Show more of the lines above" : `Show the ${dropped.toLocaleString("en-US")} ${dropped === 1 ? "line" : "lines"} above` }}
        </button>
        <div class="log-body">
            <div
                ref="editor"
                class="log-editor"
                :class="{ loading }"
                :style="!all && dropped && running ? { '--log-min': END_HEIGHT } : null"
                data-cy="task-log"
            ></div>
            <!-- Where the matches are in the whole log, and where the window
                 is; a click or drag goes to the closest match. The arrows
                 and Enter do the same from the keyboard -->
            <div
                v-if="searchOpen && matchCount > 0"
                class="log-ruler-column"
                aria-hidden="true"
            >
                <canvas
                    ref="ruler"
                    class="log-ruler"
                    data-cy="log-ruler"
                    :data-tip="rulerTip"
                    @pointerdown="onRulerDown"
                    @pointermove="onRulerMove"
                    @pointerup="rulerDrag = false"
                    @pointercancel="rulerDrag = false"
                ></canvas>
            </div>
        </div>
    </div>
</template>

<script>
import "@/assets/log.css";
import { AnsiParser, prefixEnd, shortTime } from "@/log/ansi.js";
import { backgroundColor, readableColor } from "@/log/colors.js";
import { LogSearch, lineMatches } from "@/log/search.js";
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, lineNumbers } from "@codemirror/view";
import axios from "axios";
import vuex from "vuex";

// A log above this size opens with its last lines (tail), and a running
// task's log that grows past it drops its oldest lines
const MAX_LOG_BYTES = 50 * 1024 * 1024;
const TAIL_LINES = 10000;

// A log opens with its end: as many of its last lines as fit in these rows,
// of the END_LINES it reads for them. A log with only a few lines more than
// that shows them all
const END_ROWS = 20;
const END_LINES = 100;
// A failed task's shows more, as test runners print the error above a summary
// of 20 lines or so: FAILED_LINES, whatever their width, so a phone shows the
// same ones, unless they take more than FAILED_ROWS
const FAILED_LINES = 60;
const FAILED_ROWS = 120;
const FEW_MORE = 10;
const ROW_HEIGHT = 19.5;
// A faint bar in each row, where a line's text would be: what a log shows
// where CodeMirror hasn't drawn its lines yet
const SKELETON_ROWS = `repeating-linear-gradient(to bottom, transparent 0 7px, color-mix(in srgb, var(--log-fg) 9%, transparent) 7px 12px, transparent 12px ${ROW_HEIGHT}px)`;
// The app's header, over the top of the page
const HEADER_HEIGHT = 64;

const URL_RE = /\bhttps?:\/\/[^\s<>"'`\\]+/g;

// A change that makes the decorations be drawn again
const redraw = StateEffect.define();

// The lines "Only matching lines" hides, as block widgets
const setGaps = StateEffect.define();
const gapsField = StateField.define({
    create: () => Decoration.none,
    update(gaps, tr) {
        gaps = gaps.map(tr.changes);
        for (const effect of tr.effects) {
            if (effect.is(setGaps)) {
                gaps = effect.value;
            }
        }
        return gaps;
    },
    provide: (field) => EditorView.decorations.from(field),
});

class GapWidget extends WidgetType {
    // from and to are the hidden lines; open shows them
    constructor(from, to, open) {
        super();
        this.from = from;
        this.to = to;
        this.lines = to - from + 1;
        this.open = open;
    }
    eq(other) {
        return other.from === this.from && other.to === this.to;
    }
    toDOM() {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "log-gap";
        el.dataset.cy = "log-gap";
        el.dataset.tip = this.lines === 1 ? "Show this line" : "Show these lines";
        el.textContent = `⋯ ${this.lines.toLocaleString("en-US")} ${this.lines === 1 ? "line" : "lines"}`;
        el.addEventListener("click", () => this.open(this.from, this.to));
        return el;
    }
    get estimatedHeight() {
        return 20;
    }
}

// The time prefix ("[     707ms] ") shows as a narrow column with the time
// alone, so lines have room for their text; wrapped lines go under the text
// (the theme's indent). The text, and copies of it, keep the prefix.
class TimeWidget extends WidgetType {
    constructor(time) {
        super();
        this.time = time;
    }
    eq(other) {
        return other.time === this.time;
    }
    toDOM() {
        const span = document.createElement("span");
        span.className = "log-time";
        span.textContent = this.time;
        return span;
    }
}
// A line without the prefix, such as a command's second line, starts where
// the text of the others does
const plainLine = Decoration.line({ class: "log-plain" });
const hitMark = Decoration.mark({ class: "log-hit" });
const currentHitMark = Decoration.mark({ class: "log-hit-current" });
const markedLine = Decoration.line({ class: "log-marked" });

// The class and style of a span of colour (ansi.js), in the theme
function spanDecoration(span, theme) {
    const { style } = span;
    const classes = [];
    const css = [];
    let fg = style.fg;
    let bg = style.bg;
    if (style.inverse) {
        [fg, bg] = [bg, fg === null ? 7 : fg];
    }
    if (typeof fg === "number") {
        classes.push(`ansi-fg-${fg}`);
    } else if (fg) {
        // Readable on its own RGB background too, which is drawn over the log's
        css.push(`color: ${readableColor(fg, theme, Array.isArray(bg) ? bg : null)}`);
    }
    if (typeof bg === "number") {
        classes.push(`ansi-bg-${bg}`);
    } else if (bg) {
        css.push(`background-color: ${backgroundColor(bg)}`);
    }
    for (const name of ["bold", "dim", "italic", "underline"]) {
        if (style[name]) {
            classes.push(`ansi-${name}`);
        }
    }
    const attributes = css.length ? { style: css.join("; ") } : {};
    if (span.href) {
        return Decoration.mark({
            tagName: "a",
            class: ["log-link", ...classes].join(" "),
            attributes: { ...attributes, href: span.href, rel: "noopener noreferrer", target: "_blank" },
        });
    }
    return Decoration.mark({ class: classes.join(" "), attributes });
}

const linkMark = (href) => Decoration.mark({ tagName: "a", class: "log-link", attributes: { href, rel: "noopener noreferrer", target: "_blank" } });

// LogViewer shows a task's log: its colours, links and line numbers, a
// search, and, while the task runs, the lines that arrive, numbered by the
// server so none is shown twice or missed (L2). It has no height of its own,
// so only the page scrolls: a long log shows its last lines and reads the
// rest when asked. Only the lines in view are drawn, so it stays quick at
// 10 MB and more (docs/logs.md).
export default {
    props: {
        buildId: {
            type: Number,
            required: true,
        },
        task: {
            type: Object,
            required: true,
        },
        // The log of what failed the build, on a card of its own colour
        failed: {
            type: Boolean,
            default: false,
        },
        // Whether the page keeps the newest line in sight. The build's page
        // decides (BuildView), since it goes on with the next task
        follow: {
            type: Boolean,
            default: false,
        },
        // Lines to mark and show, { from, to }, from the address (#t13-L120)
        mark: {
            type: Object,
            default: null,
        },
    },
    // follow: the switch; read and resume: the user scrolled away from the
    // end, or back to it; end: whether the end is in sight, with the lines
    // and matches that came while it wasn't
    emits: ["mark", "follow", "read", "resume", "end"],
    data() {
        return {
            loading: true,
            searchOpen: false,
            query: "",
            caseSensitive: false,
            onlyMatching: false,
            matchCount: 0,
            countText: "",
            wrap: true,
            // Whether the whole log shows, or only its end
            all: false,
            // Whether the bar is stuck to the top of the window
            isStuck: false,
            newLines: 0,
            newMatches: 0,
            // Lines before the first one here: those above a log's end, above
            // a huge log's tail, or dropped from a running task's log past
            // MAX_LOG_BYTES
            dropped: 0,
            marked: null,
            // Lines here, the last of which is the log's newest
            lineCount: 0,
            // The line under the pointer on the ruler
            rulerTip: null,
            rulerDrag: false,
        };
    },
    computed: {
        ...vuex.mapState(["theme"]),
        rawURL() {
            return `/storage/build/${this.buildId}/task_${this.task.id}.log`;
        },
        running() {
            return this.task.status === "running";
        },
        isHuge() {
            return (this.task.logSize || 0) > MAX_LOG_BYTES;
        },
        canFold() {
            return this.all && !this.loading && this.dropped + this.lineCount > (this.taskFailed ? FAILED_LINES : END_ROWS) + FEW_MORE;
        },
        taskFailed() {
            return ["failed", "timed out"].includes(this.task.status);
        },
    },
    watch: {
        query() {
            this.searchSoon();
        },
        caseSensitive() {
            this.search();
        },
        onlyMatching() {
            this.updateGaps();
            // The current match stays in sight as the lines around it come
            // and go
            const match = this.searchOpen && this.searchState?.matches[this.current];
            if (match) {
                this.view.dispatch({ effects: EditorView.scrollIntoView(this.view.state.doc.line(match.line).from, { y: "center" }) });
            }
        },
        wrap(value) {
            this.view.dispatch({ effects: this.wrapping.reconfigure(value ? EditorView.lineWrapping : []) });
        },
        theme() {
            this.view.dispatch({ effects: redraw.of(null) });
            this.rulerSoon();
        },
        // A task that fails while its log is open, such as a hook
        taskFailed(failed) {
            if (failed && !this.all && this.dropped > 0) {
                const end = this.$refs.editor.getBoundingClientRect().bottom;
                this.load(() => this.holdEnd(end));
            }
        },
        follow(on) {
            if (on && !this.loading) {
                this.keepInSight();
                this.checkEnd();
            }
        },
        mark(value) {
            // Not for the line the user just clicked, which is in view
            if (value?.from !== this.marked?.from || value?.to !== this.marked?.to) {
                this.showMark(value);
            }
        },
    },
    created() {
        this.END_HEIGHT = `${END_ROWS * ROW_HEIGHT + 12}px`;
    },
    mounted() {
        // Not reactive: CodeMirror keeps its own state
        this.wrapping = new Compartment();
        this.spans = new Map();
        this.parser = new AnsiParser();
        this.pending = [];
        this.searchState = null;
        this.current = -1;
        // The ranges of lines a click on a gap showed, [from, to] in order,
        // in "Only matching lines"
        this.opened = [];
        this.lastY = window.scrollY;
        this.view = new EditorView({
            parent: this.$refs.editor,
            state: this.newState(""),
        });
        window.addEventListener("scroll", this.onScroll, { passive: true });
        for (const type of ["wheel", "touchmove", "keydown"]) {
            window.addEventListener(type, this.onUserScroll, { passive: true });
        }
        // What is above the log can grow after its last line came, such as
        // the logs of earlier tasks
        this.layout = new ResizeObserver(() => this.onLayout());
        this.layout.observe(document.body);
        window.addEventListener("resize", this.onLayout);
        this.emitter.on(this.messageType(), this.onMessage);
        // A marked line is rarely among the last ones
        this.all = this.mark !== null;
        this.load(() => this.showMark(this.mark));
    },
    unmounted() {
        window.removeEventListener("scroll", this.onScroll);
        for (const type of ["wheel", "touchmove", "keydown"]) {
            window.removeEventListener(type, this.onUserScroll);
        }
        this.layout.disconnect();
        window.removeEventListener("resize", this.onLayout);
        this.emitter.off(this.messageType(), this.onMessage);
        cancelAnimationFrame(this.frame);
        cancelAnimationFrame(this.rulerFrame);
        clearTimeout(this.searchTimer);
        // A log that arrives now has nowhere to go
        this.request = null;
        this.view.destroy();
    },
    methods: {
        messageType() {
            return `build:log:${this.buildId}:task-${this.task.id}`;
        },
        newState(doc) {
            const viewer = this;
            const decorations = ViewPlugin.fromClass(
                class {
                    constructor(view) {
                        this.decorations = viewer.decorate(view);
                    }
                    update(update) {
                        if (update.docChanged || update.viewportChanged || update.transactions.some((tr) => tr.effects.some((e) => e.is(redraw)))) {
                            this.decorations = viewer.decorate(update.view);
                        }
                    }
                },
                { decorations: (plugin) => plugin.decorations },
            );
            return EditorState.create({
                doc,
                extensions: [
                    EditorState.readOnly.of(true),
                    lineNumbers({
                        formatNumber: (n) => String(n + this.dropped),
                        domEventHandlers: {
                            mousedown: (view, line, event) => {
                                this.markLine(view.state.doc.lineAt(line.from).number + this.dropped, event.shiftKey);
                                return true;
                            },
                        },
                    }),
                    // The page's header and the bar cover the window's top
                    EditorView.scrollMargins.of(() => ({ top: 116, bottom: 12 })),
                    this.wrapping.of(this.wrap ? EditorView.lineWrapping : []),
                    decorations,
                    gapsField,
                    EditorView.domEventHandlers({
                        // Links open in a new tab; CodeMirror would only move
                        // the cursor
                        click: (event, view) => {
                            const link = event.target.closest("a.log-link");
                            if (link) {
                                window.open(link.href, "_blank", "noopener,noreferrer");
                                event.preventDefault();
                                return true;
                            }
                            // In "Only matching lines", a click on a line, not a
                            // drag that selects text, opens it in the whole log
                            if (this.onlyMatching && event.button === 0 && !window.getSelection()?.toString()) {
                                const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
                                if (pos !== null) {
                                    this.openLine(view.state.doc.lineAt(pos).number);
                                    return true;
                                }
                            }
                            return false;
                        },
                    }),
                    EditorView.theme({
                        "&": { backgroundColor: "var(--log-bg)", color: "var(--log-fg)", fontSize: "13px" },
                        "&.cm-focused": { outline: "none" },
                        ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.5" },
                        // Where CodeMirror hasn't drawn the lines yet, as a fast
                        // scroll passes them, faint bars stand for them, so
                        // the log doesn't flash empty: cm-gap in the text, and
                        // the gutter behind its drawn numbers. The time's bar
                        // ends where the times do, and is out of sight when a
                        // narrow viewer has no time column
                        ".cm-gap": {
                            backgroundImage: `${SKELETON_ROWS}, ${SKELETON_ROWS}`,
                            backgroundSize: "4ch 100%, min(40%, 32rem) 100%",
                            backgroundPosition: "left calc(var(--log-time) - 5ch) top, left calc(var(--log-time) + 2px) top",
                            backgroundRepeat: "no-repeat",
                        },
                        ".cm-gutters": {
                            backgroundColor: "var(--log-bg)",
                            color: "var(--log-muted)",
                            border: "none",
                            backgroundImage: SKELETON_ROWS,
                            backgroundSize: "3ch 100%",
                            backgroundPosition: "right 10px top 6px",
                            backgroundRepeat: "no-repeat",
                        },
                        ".cm-gutterElement": { backgroundColor: "var(--log-bg)" },
                        ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 12px", cursor: "pointer", userSelect: "none" },
                        ".cm-lineNumbers .cm-gutterElement:hover": { color: "var(--primary)", textDecoration: "underline" },
                        ".cm-content": { padding: "6px 0" },
                        // Room for the time column (log-time), which a wrapped line's
                        // second row leaves empty
                        ".cm-line": { padding: "0 12px 0 calc(var(--log-time) + 2px)", textIndent: "calc(-1 * var(--log-time))" },
                        ".cm-line.log-plain": { textIndent: "0" },
                        ".log-time": {
                            display: "inline-block",
                            inlineSize: "var(--log-time)",
                            paddingInlineEnd: "1ch",
                            textAlign: "end",
                            textIndent: "0",
                            whiteSpace: "nowrap",
                            color: "var(--log-muted)",
                            userSelect: "none",
                        },
                        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "rgb(103 80 164 / 0.3)" },
                    }),
                ],
            });
        },
        // decorate draws the lines in view: the time prefix in grey, the
        // colours and links, the search's matches and the marked lines
        decorate(view) {
            const builder = new RangeSetBuilder();
            const doc = view.state.doc;
            const current = this.searchState?.matches[this.current];
            for (const { from, to } of view.visibleRanges) {
                for (let pos = from; pos <= to;) {
                    const line = doc.lineAt(pos);
                    const number = line.number + this.dropped;
                    if (this.marked && number >= this.marked.from && number <= this.marked.to) {
                        builder.add(line.from, line.from, markedLine);
                    }
                    const marks = [];
                    const end = prefixEnd(line.text);
                    if (end > 0) {
                        marks.push([0, end, Decoration.replace({ widget: new TimeWidget(shortTime(line.text.slice(1, end - 2).trim())) })]);
                    } else {
                        builder.add(line.from, line.from, plainLine);
                    }
                    const spans = this.spans.get(line.number) || [];
                    for (const span of spans) {
                        if (span.to > end) {
                            marks.push([Math.max(span.from, end), span.to, spanDecoration(span, this.theme)]);
                        }
                    }
                    if (!spans.some((span) => span.href)) {
                        for (const m of line.text.matchAll(URL_RE)) {
                            const href = m[0].replace(/[.,;:)\]]+$/, "");
                            marks.push([m.index, m.index + href.length, linkMark(href)]);
                        }
                    }
                    if (this.searchState?.query) {
                        for (const [hitFrom, hitTo] of lineMatches(line.text, this.searchState.query, this.searchState.caseSensitive)) {
                            const isCurrent = current && current.line === line.number && current.from === hitFrom;
                            marks.push([hitFrom, hitTo, isCurrent ? currentHitMark : hitMark]);
                        }
                    }
                    marks.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
                    for (const [markFrom, markTo, deco] of marks) {
                        if (markTo > markFrom) {
                            builder.add(line.from + markFrom, line.from + markTo, deco);
                        }
                    }
                    pos = line.to + 1;
                }
            }
            return builder.finish();
        },
        // load reads the log's end, or all of it, or a huge one's last lines,
        // then takes the lines that arrived meanwhile. then runs once the
        // lines are in place
        load(then = null) {
            this.loading = true;
            this.afterLoad = then;
            this.pending = [];
            // The log read has them; appended after it, they'd show twice
            cancelAnimationFrame(this.frame);
            this.queued = [];
            const tail = !this.all ? END_LINES : this.isHuge ? TAIL_LINES : 0;
            const url = `/api/build/${this.buildId}/log/${this.task.id}?ansi=1${tail ? `&tail=${tail}` : ""}`;
            // The user may ask for the rest before the end is here
            const request = (this.request = {});
            axios
                .get(url, { responseType: "text", transformResponse: (data) => data })
                .then((response) => request === this.request && this.setLog(response.data, tail > 0, Number(response.headers["x-first-line"]) || 0))
                .catch(() => request === this.request && this.setLog("", false));
        },
        // first is the number of a tail's first line in the log (X-First-Line)
        setLog(text, tail, first = 0) {
            this.parser = new AnsiParser();
            this.spans = new Map();
            const lines = text === "" ? [] : text.replace(/\n$/, "").split("\n");
            // A running task may be writing its last line; the live log
            // sends it whole, so the line count leaves it out (a tail has
            // none: the server leaves it out)
            if (!tail && text !== "" && !text.endsWith("\n")) {
                lines.pop();
            }
            const visible = lines.map((line, i) => this.parse(line, i + 1));
            // A tail is numbered from where it starts, so line links,
            // matches of the search of all tasks and the streamed lines'
            // check stay right; one that doesn't say takes streamed lines
            // without the check
            this.tail = tail && !first && text !== "";
            this.dropped = first > 0 ? first - 1 : 0;
            // Read again because live lines skipped some (gapID): if the
            // file still doesn't have them, as when the disk is full, reading
            // it again won't help, so live lines are taken as they come
            if (this.gapID && this.dropped + lines.length + 1 < this.gapID) {
                this.tail = true;
            }
            this.gapID = 0;
            this.lineCount = lines.length;
            // Without the last line break, which would show an empty line
            this.view.setState(this.newState(visible.join("\n")));
            if (!this.all) {
                this.keepEnd();
            }
            this.loading = false;
            this.newLines = 0;
            this.newMatches = 0;
            this.search();
            const pending = this.pending;
            this.pending = [];
            pending.forEach((msg) => this.onMessage(msg));
            const then = this.afterLoad;
            this.afterLoad = null;
            this.$nextTick(() => {
                then?.();
                if (this.follow) {
                    this.keepInSight();
                }
                this.checkEnd();
            });
        },
        // parse returns a line's text and keeps its colours, for line number
        parse(line, number) {
            const { text, spans } = this.parser.line(line);
            if (spans.length) {
                this.spans.set(number, spans);
            } else {
                this.spans.delete(number);
            }
            return text;
        },
        // onMessage takes a batch of lines the server sent, numbered from
        // msg.id: those the log already has are dropped, and a gap, such as
        // after a reconnect, reads the log again
        onMessage(msg) {
            if (this.loading) {
                this.pending.push(msg);
                return;
            }
            const lines = (msg.ansi || msg.data).replace(/\n$/, "").split("\n");
            // With the lines that wait for the next frame (appendQueued):
            // two batches in one frame, or in a background tab, are no gap
            const have = this.dropped + this.lineCount + (this.queued?.length || 0);
            let start = 0;
            if (!this.tail) {
                if (msg.id > have + 1) {
                    this.gapID = msg.id;
                    this.load();
                    // Replayed after the read, which usually has its lines
                    // already: then they are skipped
                    this.pending.push(msg);
                    return;
                }
                start = have + 1 - msg.id;
                if (start >= lines.length) {
                    return;
                }
            }
            this.queued = (this.queued || []).concat(lines.slice(start));
            cancelAnimationFrame(this.frame);
            this.frame = requestAnimationFrame(this.appendQueued);
        },
        // appendQueued adds the lines that arrived, once a frame. The end of a
        // log gives up as many of its first lines, so it doesn't grow
        appendQueued() {
            const lines = this.queued || [];
            this.queued = [];
            if (lines.length === 0) {
                return;
            }
            const first = this.lineCount + 1;
            const visible = lines.map((line, i) => this.parse(line, first + i));
            const insert = (this.lineCount > 0 ? "\n" : "") + visible.join("\n");
            this.view.dispatch({ changes: { from: this.view.state.doc.length, insert } });
            this.lineCount += lines.length;
            let added = 0;
            if (this.searchState?.query) {
                const before = this.searchState.count;
                this.searchState.add(first, visible);
                added = this.searchState.count - before;
                this.showCount();
                this.updateGaps();
            }
            if (this.all) {
                this.dropOldLines();
            } else {
                this.keepEnd();
            }
            if (this.follow) {
                this.keepInSight();
            } else if (!this.endInSight()) {
                this.newLines += lines.length;
                this.newMatches += added;
            }
            this.checkEnd();
        },
        // belowWindow is how far the log's end is below the window's
        belowWindow() {
            return this.$refs.editor.getBoundingClientRect().bottom + 12 - window.innerHeight;
        },
        // isAbove is whether the log's end is above what shows of the page
        isAbove() {
            return this.$refs.editor.getBoundingClientRect().bottom < HEADER_HEIGHT + ROW_HEIGHT;
        },
        endInSight() {
            return this.belowWindow() <= 2 * ROW_HEIGHT && !this.isAbove();
        },
        // checkEnd tells the page when a running log's end leaves the window
        // or returns, and what came meanwhile
        checkEnd() {
            if (!this.running || !this.$refs.editor) {
                return;
            }
            const inSight = this.endInSight();
            if (inSight) {
                this.newLines = 0;
                this.newMatches = 0;
            }
            const end = { inSight, above: this.isAbove(), lines: this.newLines, matches: this.newMatches };
            if (JSON.stringify(end) !== JSON.stringify(this.end)) {
                this.end = end;
                this.$emit("end", end);
            }
        },
        // keepInSight moves the page only when the log's end is outside it
        keepInSight() {
            if (this.belowWindow() > 0 || this.isAbove()) {
                this.holdEnd(window.innerHeight - 12);
            }
        },
        // onLayout puts the log's end back where it was after the page or the
        // window changed its size
        onLayout() {
            this.rulerSoon();
            if (!this.running || this.loading) {
                return;
            }
            if (this.follow) {
                this.keepInSight();
            }
            this.checkEnd();
        },
        // onUserScroll: scrolling up means reading, so following stops before
        // the page has moved: the browser moves it over some frames, and a
        // line that arrives meanwhile would take it back to the end. Scrolling
        // down at the end starts it again, also where the page ends and
        // doesn't move
        onUserScroll(event) {
            if (!this.running || event.ctrlKey || event.target.closest?.("input, textarea, select, dialog")) {
                return;
            }
            const { type, key } = event;
            if (type === "wheel" ? event.deltaY < 0 : type === "touchmove" || ["ArrowUp", "PageUp", "Home"].includes(key)) {
                if (this.follow && window.scrollY > 0) {
                    this.$emit("read");
                }
            } else if (!this.follow && (type === "wheel" ? event.deltaY > 0 : ["ArrowDown", "PageDown", "End"].includes(key)) && this.endInSight()) {
                this.$emit("resume");
            }
        },
        onScroll() {
            this.rulerSoon();
            if (this.all) {
                this.isStuck = this.$refs.root.getBoundingClientRect().top < this.stickyTop() - 8;
            }
            const y = window.scrollY;
            const moved = y - this.lastY;
            this.lastY = y;
            if (!this.running) {
                return;
            }
            // Not where holdEnd put the page: the user moved it, perhaps with
            // the scrollbar. Away from the end by more than a row, since the
            // browser moves it by a few pixels when the page gets shorter at
            // its end
            const off = Math.abs(y - this.ownY);
            if (moved !== 0 && off > 1) {
                const inSight = this.endInSight();
                if (this.follow && !inSight && off > ROW_HEIGHT) {
                    this.$emit("read");
                } else if (!this.follow && inSight && moved > 0) {
                    this.$emit("resume");
                }
            }
            this.checkEnd();
        },
        // stickyTop is where the bar sticks, under what else sticks there
        stickyTop() {
            return parseFloat(getComputedStyle(this.$refs.bar).insetBlockStart) || 0;
        },
        // keepEnd drops all but the last lines that a log opens with
        keepEnd() {
            const [maxLines, maxRows] = this.taskFailed ? [FAILED_LINES, FAILED_ROWS] : [END_ROWS, END_ROWS];
            const { doc } = this.view.state;
            const width = this.view.contentDOM.clientWidth / this.view.defaultCharacterWidth - 11;
            const perRow = this.wrap && width > 10 ? width : Infinity;
            let rows = 0;
            let keep = 0;
            while (keep < Math.min(doc.lines, maxLines)) {
                rows += Math.max(1, Math.ceil(doc.line(doc.lines - keep).length / perRow));
                if (rows > maxRows && keep > 0) {
                    break;
                }
                keep++;
            }
            const extra = doc.lines - keep;
            if (this.dropped + extra > FEW_MORE) {
                this.dropFirst(extra);
            }
        },
        // showAll reads the rest of the log and shows it in the page, above
        // the lines that show already: those stay where they are, unless
        // then goes to another line
        showAll(then = null) {
            const end = this.$refs.editor.getBoundingClientRect().bottom;
            this.all = true;
            this.load(then || (() => this.holdEnd(end)));
        },
        // holdEnd scrolls the page so the log's end is at y in the window.
        // Again while CodeMirror measures the lines it draws there, whose
        // heights it only guessed before
        holdEnd(y, times = 6) {
            const { follow } = this;
            window.scrollBy(0, this.$refs.editor.getBoundingClientRect().bottom - y);
            this.ownY = window.scrollY;
            this.view.requestMeasure({
                read: () => this.$refs.editor?.getBoundingClientRect().bottom - y,
                write: (off) => {
                    if (Math.abs(off) > 1 && times > 0 && follow === this.follow) {
                        this.holdEnd(y, times - 1);
                    }
                },
            });
        },
        // showEnd folds the log to its end, which frees the rest, and brings
        // it back into the window if it was above
        showEnd() {
            this.all = false;
            this.isStuck = false;
            this.newLines = 0;
            this.newMatches = 0;
            this.closeSearch();
            this.load(() => {
                const { top } = this.$refs.root.getBoundingClientRect();
                const bar = this.stickyTop() + 8;
                if (top < bar) {
                    window.scrollBy(0, top - bar);
                }
            });
        },
        // dropOldLines keeps a running task's log under MAX_LOG_BYTES
        dropOldLines() {
            const doc = this.view.state.doc;
            if (doc.length <= MAX_LOG_BYTES) {
                return;
            }
            this.dropFirst(doc.lineAt(Math.floor(doc.length / 5)).number);
            this.search();
        },
        // dropFirst removes the first lines, and their colours
        dropFirst(count) {
            if (count <= 0) {
                return;
            }
            const { doc } = this.view.state;
            const spans = new Map();
            for (const [line, value] of this.spans) {
                if (line > count) {
                    spans.set(line - count, value);
                }
            }
            this.spans = spans;
            this.dropped += count;
            this.lineCount -= count;
            this.view.dispatch({ changes: { from: 0, to: Math.min(doc.length, doc.line(count).to + 1) } });
        },
        openSearch() {
            this.searchOpen = true;
            this.$nextTick(() => this.$refs.searchInput?.focus());
        },
        closeSearch() {
            this.searchOpen = false;
            this.query = "";
            this.onlyMatching = false;
        },
        // Ctrl+F and / inside the viewer search it: the browser can't find
        // lines that aren't drawn
        onKeyDown(event) {
            const inInput = event.target.closest("input");
            if (((event.ctrlKey || event.metaKey) && event.key === "f") || (event.key === "/" && !inInput)) {
                event.preventDefault();
                this.openSearch();
            }
        },
        searchSoon() {
            clearTimeout(this.searchTimer);
            this.searchTimer = setTimeout(this.search, 150);
        },
        // search finds the query in the whole log; lines that arrive later
        // add their matches (appendQueued)
        search() {
            if (!this.view) {
                return;
            }
            if (this.query && !this.all && this.dropped) {
                // setLog searches again
                this.showAll();
                return;
            }
            const state = new LogSearch(this.query, this.caseSensitive);
            this.opened = [];
            if (this.query) {
                const lines = [];
                for (const iter = this.view.state.doc.iterLines(); !iter.next().done;) {
                    lines.push(iter.value);
                }
                state.add(1, lines);
            }
            this.searchState = state;
            this.current = state.matches.length ? state.nearest(this.topLine()) : -1;
            this.showCount();
            this.updateGaps();
            this.view.dispatch({ effects: redraw.of(null) });
        },
        showCount() {
            const state = this.searchState;
            this.matchCount = state?.count || 0;
            this.rulerSoon();
            if (!state?.query) {
                this.countText = "";
            } else if (this.onlyMatching) {
                this.countText = `${state.lines.length.toLocaleString("en-US")} matching lines of ${this.lineCount.toLocaleString("en-US")}`;
            } else if (state.count === 0) {
                this.countText = "No matches";
            } else {
                this.countText = `${(this.current + 1).toLocaleString("en-US")} of ${state.countText()}`;
            }
        },
        topLine() {
            const top = this.$refs.bar.getBoundingClientRect().bottom;
            const block = this.view.lineBlockAtHeight(Math.max(0, top - this.view.documentTop));
            return this.view.state.doc.lineAt(block.from).number;
        },
        next() {
            this.go(1);
        },
        previous() {
            this.go(-1);
        },
        // go moves to the next or previous match; the view leaves the end,
        // so following stops while the user reads a match
        go(step) {
            const matches = this.searchState?.matches || [];
            if (!matches.length) {
                return;
            }
            this.goTo((this.current + step + matches.length) % matches.length);
        },
        // goTo moves to match i
        goTo(i) {
            const matches = this.searchState?.matches || [];
            if (i < 0 || i >= matches.length) {
                return;
            }
            this.current = i;
            this.$emit("read");
            const match = matches[this.current];
            const line = this.view.state.doc.line(match.line);
            this.view.dispatch({ effects: [EditorView.scrollIntoView(line.from + match.from, { y: "center" }), redraw.of(null)] });
            this.showCount();
        },
        // updateGaps hides the lines without a match, in "Only matching lines"
        updateGaps() {
            const doc = this.view.state.doc;
            const builder = new RangeSetBuilder();
            if (this.onlyMatching && this.searchState?.query) {
                let next = 1;
                const gap = (fromLine, toLine) => {
                    if (toLine >= fromLine) {
                        builder.add(
                            doc.line(fromLine).from,
                            doc.line(toLine).to,
                            Decoration.replace({ widget: new GapWidget(fromLine, toLine, this.openGap), block: true }),
                        );
                    }
                };
                // Lines a click on a gap showed stay
                const hide = (fromLine, toLine) => {
                    let start = fromLine;
                    for (const [from, to] of this.opened) {
                        if (to >= start && from <= toLine) {
                            gap(start, from - 1);
                            start = Math.max(start, to + 1);
                        }
                    }
                    gap(start, toLine);
                };
                for (const line of this.searchState.lines) {
                    hide(next, line - 1);
                    next = line + 1;
                }
                hide(next, this.lineCount);
            }
            this.view.dispatch({ effects: setGaps.of(builder.finish()) });
            this.showCount();
        },
        // openGap shows the lines of a gap, which stay while the search does
        openGap(from, to) {
            this.opened.push([from, to]);
            this.opened.sort((a, b) => a[0] - b[0]);
            this.updateGaps();
        },
        // openLine shows line in the whole log, marked, from "Only matching
        // lines": its first match becomes the current one
        openLine(number) {
            const i = this.searchState?.nearest(number) ?? -1;
            if (i >= 0 && this.searchState.matches[i].line === number) {
                this.current = i;
            }
            this.onlyMatching = false;
            this.$nextTick(() => this.markLine(number + this.dropped, false));
        },
        rulerSoon() {
            if (!this.rulerFrame) {
                this.rulerFrame = requestAnimationFrame(() => this.drawRuler());
            }
        },
        // drawRuler draws the whole log's matches on the ruler, merged where
        // they fall on one pixel row and darker the more there are, the
        // current one across it, and the lines in the window shaded
        drawRuler() {
            this.rulerFrame = 0;
            const canvas = this.$refs.ruler;
            const state = this.searchState;
            if (!canvas || !state?.lines.length || !this.view) {
                return;
            }
            // It sticks under the bar, whose height changes as it wraps
            this.$refs.root.style.setProperty("--ruler-top", `${this.stickyTop() + this.$refs.bar.offsetHeight}px`);
            const w = canvas.clientWidth;
            const h = canvas.clientHeight;
            if (!w || !h) {
                return;
            }
            const ratio = window.devicePixelRatio || 1;
            if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
                canvas.width = Math.round(w * ratio);
                canvas.height = Math.round(h * ratio);
            }
            const g = canvas.getContext("2d");
            g.setTransform(ratio, 0, 0, ratio, 0, 0);
            g.clearRect(0, 0, w, h);
            const style = getComputedStyle(canvas);
            const ink = style.getPropertyValue("--on-surface").trim();
            const total = Math.max(1, this.view.state.doc.lines);
            const y = (line) => ((line - 1) / total) * h;

            const [first, last] = this.linesInView();
            g.fillStyle = ink;
            g.globalAlpha = 0.12;
            g.fillRect(0, y(first), w, Math.max(4, y(last + 1) - y(first)));

            g.fillStyle = style.getPropertyValue("--primary").trim();
            let row = -1;
            let count = 0;
            const flush = () => {
                if (count) {
                    g.globalAlpha = Math.min(1, 0.55 + count * 0.15);
                    g.fillRect(2, row, w - 4, 2);
                }
            };
            for (const line of state.lines) {
                const r = Math.min(h - 2, Math.floor(y(line)));
                if (r !== row) {
                    flush();
                    row = r;
                    count = 0;
                }
                count++;
            }
            flush();

            const current = state.matches[this.current];
            if (current) {
                g.globalAlpha = 1;
                g.fillStyle = ink;
                g.fillRect(0, Math.min(h - 3, Math.max(0, Math.floor(y(current.line)) - 1)), w, 3);
            }
        },
        // linesInView returns the first and last lines in the window
        linesInView() {
            const doc = this.view.state.doc;
            const top = this.topLine();
            const bottom = this.view.lineBlockAtHeight(Math.max(0, window.innerHeight - this.view.documentTop));
            return [top, Math.max(top, doc.lineAt(Math.min(doc.length, bottom.from)).number)];
        },
        // rulerLine is the line at the pointer's height on the ruler
        rulerLine(event) {
            const r = event.currentTarget.getBoundingClientRect();
            const share = Math.min(1, Math.max(0, (event.clientY - r.top) / r.height));
            return 1 + Math.round(share * (this.view.state.doc.lines - 1));
        },
        onRulerDown(event) {
            if (event.button !== 0) {
                return;
            }
            this.rulerDrag = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            this.goTo(this.searchState?.closest(this.rulerLine(event)) ?? -1);
        },
        onRulerMove(event) {
            const line = this.rulerLine(event);
            this.rulerTip = `Line ${(line + this.dropped).toLocaleString("en-US")}`;
            if (this.rulerDrag) {
                this.goTo(this.searchState?.closest(line) ?? -1);
            }
        },
        // markLine marks a line, or the range to it with Shift, and puts it
        // in the address
        markLine(number, extend) {
            const from = extend && this.marked ? Math.min(this.marked.from, number) : number;
            const to = extend && this.marked ? Math.max(this.marked.from, number) : number;
            this.marked = { from, to };
            this.view.dispatch({ effects: redraw.of(null) });
            this.$emit("mark", this.marked);
        },
        showMark(mark) {
            if (!mark || !this.view || this.loading) {
                return;
            }
            this.marked = { from: mark.from, to: mark.to };
            this.$emit("read");
            const line = mark.from - this.dropped;
            if (line < 1 && !this.all) {
                this.showAll(() => this.showMark(mark));
                return;
            }
            if (line >= 1 && line <= this.view.state.doc.lines) {
                this.view.dispatch({ effects: [EditorView.scrollIntoView(this.view.state.doc.line(line).from, { y: "center" }), redraw.of(null)] });
            }
        },
        copyMarked() {
            const doc = this.view.state.doc;
            const from = doc.line(Math.max(1, this.marked.from - this.dropped)).from;
            const to = doc.line(Math.min(doc.lines, this.marked.to - this.dropped)).to;
            navigator.clipboard.writeText(doc.sliceString(from, to)).then(
                () => this.$notify({ text: "Copied", type: "primary", duration: 1500 }),
                () => {},
            );
        },
    },
};
</script>

<style scoped>
/* The bar wraps on a narrow screen instead of scrolling */
.log-view {
    /* The time column: 8 characters for times such as 13m33.1s (shortTime),
       and a space */
    --log-time: 9ch;
    position: relative;
    container-type: inline-size;
}

/* A card of its own, unlike a log under its task, which is on the task's */
.log-view.failed {
    --log-radius: 14px;
    border-radius: var(--radius-container);
    background-color: var(--card-failed);
}

.log-bar {
    padding: 6px 10px;
}

/* The whole log is as long as the page needs, so the bar stays in view */
.log-view.all .log-bar {
    position: sticky;
    inset-block-start: var(--sticky-top, 4rem);
    z-index: 4;
    border-radius: inherit;
    /* The task's card, which the lines scroll under */
    background-color: var(--card);
}

.log-view.failed.all .log-bar {
    background-color: var(--card-failed);
}

.log-name {
    flex: 0 1 auto;
    min-inline-size: 0;
}

.log-view.failed .log-bar {
    padding: 10px 10px 8px 14px;
}

.log-view :deep(.cm-editor) {
    margin: 0 6px 6px;
    border-radius: var(--log-radius, var(--radius-control));
    /* A running log's end keeps its height while its lines come and go */
    min-block-size: var(--log-min, 0);
    /* The line numbers have a background of their own, with square corners */
    overflow: clip;
}

/* The log, and while a search has matches, the ruler beside it */
.log-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
}

.log-ruler-column {
    padding: 0 6px 6px 0;
}

/* As tall as the window below the bar, or the log if it is shorter, and
   in the window however far the page scrolls */
.log-ruler {
    position: sticky;
    inset-block-start: var(--ruler-top, 7rem);
    display: block;
    inline-size: 10px;
    block-size: min(100%, calc(100dvh - var(--ruler-top, 7rem) - 12px));
    border-radius: 5px;
    background-color: color-mix(in srgb, var(--on-surface) 6%, transparent);
    cursor: pointer;
    touch-action: none;
}

/* A line opens in the whole log */
.log-view.only-matching :deep(.cm-line) {
    cursor: pointer;
}

.log-view.only-matching :deep(.cm-line:hover) {
    background-color: color-mix(in srgb, var(--on-surface) 6%, transparent);
}

.log-search {
    flex: 1 1 14rem;
    max-inline-size: 22rem;
}

.log-search .input {
    block-size: 28px;
    font-size: var(--text-sm);
}

.log-toggle {
    white-space: nowrap;
    cursor: pointer;
}

.log-editor.loading {
    min-block-size: 3rem;
    opacity: 0.6;
}

.log-more {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 6px 6px;
    padding: 5px 10px;
    border: none;
    border-radius: var(--radius-control);
    background: none;
    color: var(--primary);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 500;
    cursor: pointer;
}

.log-more:hover {
    background-color: color-mix(in srgb, var(--primary) 10%, transparent);
}

/* A narrow viewer, e.g. on a phone, gives its width to the text: no time
   column (the raw log and copied lines keep the times), slimmer numbers */
@container (max-width: 34rem) {
    .log-view :deep(.cm-editor) {
        --log-time: 0px;
    }
    /* No room beside the text; "Only matching lines" lists them instead */
    .log-ruler-column {
        display: none;
    }
    .log-view :deep(.log-time) {
        display: none;
    }
    .log-view :deep(.cm-lineNumbers .cm-gutterElement) {
        padding: 0 6px 0 6px;
    }
}
</style>
