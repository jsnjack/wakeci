<template>
    <nav
        v-if="steps.length"
        ref="root"
        class="step-outline"
        :class="variant"
        aria-label="Steps"
        data-cy="step-outline"
        :data-variant="variant"
    >
        <!-- Collapsed beside the build: the bar down a narrow column -->
        <template v-if="variant === 'strip'">
            <button
                type="button"
                class="btn btn-ghost btn-icon btn-sm"
                aria-label="Show the steps"
                data-tip="Show the steps"
                data-cy="outline-expand"
                @click="$emit('expand')"
            >
                <i class="icon small">right_panel_open</i>
            </button>
            <button
                type="button"
                class="so-count nums"
                :disabled="!currentStep"
                :data-tip="headline"
                :aria-label="headline"
                data-cy="outline-current"
                @click="goCurrent"
            >
                <template v-if="count">{{ count.at }}/<wbr />{{ count.of }}</template>
                <template v-else>✓</template>
            </button>
            <div
                class="so-bar"
                :style="{ '--steps': steps.length }"
            >
                <button
                    v-for="step in steps"
                    :key="step.task.id"
                    type="button"
                    class="so-seg"
                    :class="[`s-${statusOf(step)}`, { here: inViewSet.has(step.task.id) }]"
                    :data-tip="stepTip(step)"
                    :aria-label="stepTip(step)"
                    tabindex="-1"
                    @click="go(step)"
                ></button>
            </div>
        </template>

        <!-- Where the build is, and every step as a segment of a bar -->
        <div
            v-else
            class="so-card"
        >
            <button
                type="button"
                class="so-current"
                :disabled="!currentStep"
                :data-tip="currentStep ? 'Go to this step' : null"
                data-cy="outline-current"
                @click="goCurrent"
            >
                <span
                    v-if="currentStep"
                    class="so-dot"
                    :class="`s-${statusOf(currentStep)}`"
                ></span>
                <span class="stack gap-0 grow">
                    <span class="so-headline">{{ headline }}</span>
                    <span class="so-sub ellipsis">{{ subline }}</span>
                </span>
            </button>
            <span class="cluster nowrap gap-0">
                <button
                    v-if="variant === 'rail'"
                    type="button"
                    class="btn btn-ghost btn-icon btn-sm"
                    aria-label="Collapse the steps"
                    data-tip="Collapse the steps"
                    data-cy="outline-collapse"
                    @click="$emit('collapse')"
                >
                    <i class="icon small">right_panel_close</i>
                </button>
                <button
                    v-if="variant === 'box'"
                    type="button"
                    class="btn btn-ghost btn-icon btn-sm"
                    :aria-expanded="open ? 'true' : 'false'"
                    :aria-label="open ? 'Hide the steps' : 'All steps'"
                    :data-tip="open ? 'Hide the steps' : 'All steps'"
                    data-cy="outline-toggle"
                    @click="open = !open"
                >
                    <i class="icon small">{{ open ? "unfold_less" : "unfold_more" }}</i>
                </button>
            </span>
            <div class="so-bar">
                <button
                    v-for="step in steps"
                    :key="step.task.id"
                    type="button"
                    class="so-seg"
                    :class="[`s-${statusOf(step)}`, { here: inViewSet.has(step.task.id) }]"
                    :data-tip="stepTip(step)"
                    :aria-label="stepTip(step)"
                    tabindex="-1"
                    @click="go(step)"
                ></button>
            </div>
        </div>

        <!-- The steps by name: always in the rail, on request in the box -->
        <ol
            v-if="variant === 'rail' || open"
            class="so-list"
            data-cy="outline-list"
        >
            <template
                v-for="item in variant === 'rail' ? railItems : allItems"
                :key="item.key"
            >
                <li
                    v-if="item.type === 'heading'"
                    class="so-heading"
                >
                    {{ item.title }}
                </li>
                <li v-else-if="item.type === 'more'">
                    <button
                        type="button"
                        class="so-row so-more"
                        data-cy="outline-more"
                        @click="expanded = { ...expanded, [item.key]: true }"
                    >
                        <span class="so-dot">{{ item.done ? "✓" : "⋯" }}</span>
                        {{ item.label }}
                    </button>
                </li>
                <li v-else>
                    <button
                        type="button"
                        class="so-row"
                        :class="{ here: inViewSet.has(item.step.task.id), current: item.step.task.id === current }"
                        :aria-current="item.step.task.id === current ? 'step' : null"
                        data-cy="outline-step"
                        @click="go(item.step)"
                    >
                        <span
                            class="so-dot"
                            :class="`s-${statusOf(item.step)}`"
                        ></span>
                        <span class="so-num nums">{{ item.step.number || "" }}</span>
                        <span class="so-name ellipsis">{{ item.step.task.name }}</span>
                        <span class="so-time nums">{{ duration(item.step.task) }}</span>
                    </button>
                </li>
            </template>
        </ol>
    </nav>
</template>

<script>
// A row of the rail is this high, with the space between rows
const ROW = 26;
// What the rail needs around its rows: the app's header, the rail's own
// head and bar, and the space above and below it
const RAIL_CHROME = 220;

// StepOutline says where a build is and goes to any of its steps: a rail
// beside the build where it has room, else a box in the window's corner
// (docs/logs.md). It marks the step that runs or failed the build, and those
// in the window
export default {
    props: {
        // rail, box, or strip: the rail the user collapsed
        variant: { type: String, default: "rail" },
        // The build page's task groups: { kind, title, tasks }
        groups: { type: Array, required: true },
        // The id of the task that runs, or failed the build
        current: { type: Number, default: null },
        // Ids of the tasks in the window
        inView: { type: Array, default: () => [] },
        duration: { type: Function, required: true },
        notRun: { type: Function, required: true },
        // The build's status
        status: { type: String, default: "" },
    },
    emits: ["go", "collapse", "expand"],
    data() {
        return { open: false, expanded: {}, height: window.innerHeight };
    },
    computed: {
        // Every task in the list's order; main tasks are numbered steps
        steps() {
            let n = 0;
            return this.groups.flatMap((group) => group.tasks.map((task) => ({ task, group, number: group.kind === "main" ? ++n : 0 })));
        },
        mainCount() {
            return this.steps.filter((step) => step.number).length;
        },
        currentStep() {
            return this.steps.find((step) => step.task.id === this.current) || null;
        },
        inViewSet() {
            return new Set(this.inView);
        },
        // "Step 7 of 15", "Failed at step 12 of 15", "All 15 steps done", or
        // the group of the hook that runs
        headline() {
            const step = this.currentStep;
            if (this.status === "pending") {
                return "Waiting to start";
            }
            if (!step) {
                if (this.status === "finished") {
                    return `All ${this.mainCount} steps done`;
                }
                return this.status ? this.status[0].toUpperCase() + this.status.slice(1) : "";
            }
            if (!step.number) {
                return step.group.title;
            }
            const verb = { failed: "Failed at step", "timed out": "Timed out at step" }[step.task.status] || "Step";
            return `${verb} ${step.number} of ${this.mainCount}`;
        },
        // The strip's short form of the headline: the step that runs or
        // failed, else how many are done, of all; null for a finished build
        count() {
            if (!this.currentStep && this.status === "finished") {
                return null;
            }
            const done = this.steps.filter((step) => step.number && step.task.status === "finished").length;
            return { at: this.currentStep?.number || done, of: this.mainCount };
        },
        subline() {
            const step = this.currentStep;
            if (!step) {
                return this.status === "finished" ? "Finished" : "";
            }
            const time = this.duration(step.task);
            return time ? `${step.task.name} · ${time}` : step.task.name;
        },
        // The groups' titles and their steps, as the list has them
        allItems() {
            const items = [];
            for (const group of this.groups) {
                if (group.kind !== "main" || this.groups.length > 1) {
                    items.push({ type: "heading", key: `h-${group.kind}`, title: group.title });
                }
                for (const step of this.steps.filter((s) => s.group.kind === group.kind)) {
                    items.push({ type: "step", key: `s-${step.task.id}`, step });
                }
            }
            return items;
        },
        // What fits the window, so the rail never needs to scroll: runs of
        // steps away from the current one and from the window fold into one
        // line, which opens on a click. Headings, failed steps and those in
        // the window stay
        railItems() {
            const room = Math.max(8, Math.floor((this.height - RAIL_CHROME) / ROW));
            const items = this.allItems;
            if (items.length <= room) {
                return items;
            }
            const keep = new Set();
            const index = items.findIndex((item) => item.step?.task.id === this.current);
            const near = (i, by) => {
                for (let j = Math.max(0, i - by); j <= Math.min(items.length - 1, i + by); j++) {
                    keep.add(j);
                }
            };
            items.forEach((item, i) => {
                if (item.type === "heading" || ["failed", "timed out"].includes(item.step.task.status) || this.inViewSet.has(item.step.task.id)) {
                    keep.add(i);
                }
            });
            if (index >= 0) {
                near(index, 2);
            }
            // More around the current step, or from both ends, while there
            // is room
            for (let by = 3; keep.size < room - 2 && by < items.length; by++) {
                if (index >= 0) {
                    near(index, by);
                } else {
                    keep.add(by);
                    keep.add(items.length - by);
                }
            }
            const out = [];
            let run = [];
            const flush = () => {
                if (run.length === 1) {
                    out.push(run[0]);
                } else if (run.length > 1) {
                    const key = `m-${run[0].key}`;
                    if (this.expanded[key]) {
                        out.push(...run);
                    } else {
                        const done = run.every((item) => item.step.task.status === "finished");
                        const first = run[0].step.number;
                        const last = run[run.length - 1].step.number;
                        out.push({ type: "more", key, done, label: first && last ? `Steps ${first}–${last}` : `${run.length} more` });
                    }
                }
                run = [];
            };
            items.forEach((item, i) => {
                if (keep.has(i)) {
                    flush();
                    out.push(item);
                } else {
                    run.push(item);
                }
            });
            flush();
            return out;
        },
    },
    watch: {
        // The list closes on a click outside it or on Escape
        open(on) {
            const method = on ? "addEventListener" : "removeEventListener";
            document[method]("pointerdown", this.onPointerDown);
            document[method]("keydown", this.onKeyDown);
        },
    },
    mounted() {
        this.onResize = () => (this.height = window.innerHeight);
        window.addEventListener("resize", this.onResize);
    },
    unmounted() {
        window.removeEventListener("resize", this.onResize);
        document.removeEventListener("pointerdown", this.onPointerDown);
        document.removeEventListener("keydown", this.onKeyDown);
    },
    methods: {
        // The box's list closes once it took the user to a step
        go(step) {
            this.$emit("go", step.task);
            this.open = false;
        },
        goCurrent() {
            if (this.currentStep) {
                this.go(this.currentStep);
            }
        },
        onPointerDown(event) {
            if (!this.$refs.root?.contains(event.target)) {
                this.open = false;
            }
        },
        onKeyDown(event) {
            if (event.key === "Escape") {
                this.open = false;
            }
        },
        statusOf(step) {
            return this.notRun(step.task) ? "not-run" : step.task.status.replace(" ", "-");
        },
        stepTip(step) {
            const time = this.duration(step.task);
            const status = this.notRun(step.task) ? "not run" : step.task.status;
            return `${step.number ? `${step.number}. ` : `${step.group.title}: `}${step.task.name} · ${time || status}`;
        },
    },
};
</script>

<style scoped>
.step-outline {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    font-size: var(--text-sm);
}

.so-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-2) var(--space-1);
    align-items: center;
}

.so-current {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-inline-size: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
}

.so-current:disabled {
    cursor: default;
}

.so-headline {
    font-weight: 600;
    white-space: nowrap;
}

.so-sub {
    color: var(--on-surface-variant);
    min-inline-size: 0;
}

/* A status as a dot, as the build list's icons: filled once it ran, a ring
   before, a faint ring when it didn't run. The running one beats */
.so-dot {
    flex: none;
    inline-size: 10px;
    block-size: 10px;
    border-radius: 50%;
    background: var(--_c, transparent);
    box-shadow: inset 0 0 0 1.5px var(--_r, transparent);
}

.s-finished {
    --_c: var(--status-finished);
}
.s-failed {
    --_c: var(--status-failed);
}
.s-timed-out {
    --_c: var(--status-timed-out);
}
.s-aborted,
.s-skipped {
    --_c: var(--status-aborted);
}
.s-running {
    --_c: var(--status-running);
    --_r: color-mix(in srgb, var(--status-running) 50%, var(--on-surface));
}
.s-pending {
    --_r: var(--outline);
}
.s-not-run {
    --_r: var(--outline-variant);
}

.so-dot.s-running {
    animation: so-beat 1.2s ease-in-out infinite;
}

@keyframes so-beat {
    50% {
        transform: scale(1.35);
    }
}

/* The bar: one segment per step, in its status's colour */
.so-bar {
    grid-column: 1 / -1;
    display: flex;
    gap: 2px;
}

.so-seg {
    flex: 1 1 0;
    min-inline-size: 3px;
    block-size: 6px;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: var(--_c, transparent);
    box-shadow: inset 0 0 0 1px var(--_r, transparent);
    cursor: pointer;
}

.so-seg.s-running {
    background: repeating-linear-gradient(-45deg, var(--status-running) 0 4px, color-mix(in srgb, var(--status-running) 55%, var(--surface)) 4px 8px);
    background-size: 11.3px 100%;
    animation: so-move 0.8s linear infinite;
}

@keyframes so-move {
    to {
        background-position: 11.3px 0;
    }
}

.so-seg:hover {
    filter: brightness(0.85);
}

@media (prefers-reduced-motion: reduce) {
    .so-dot.s-running,
    .so-seg.s-running {
        animation: none;
    }
}

/* The steps by name */
.so-list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.so-heading {
    padding: var(--space-2) var(--space-2) 2px;
    color: var(--on-surface-variant);
    font-size: var(--text-xs, 0.75rem);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
}

.so-row {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    inline-size: 100%;
    min-block-size: 26px;
    padding: 0 var(--space-2);
    border: 0;
    border-inline-start: 3px solid transparent;
    border-radius: 0 6px 6px 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
}

.so-row:hover {
    background: var(--surface-container-high);
}

/* In the window: marked on the side, like a table of contents */
.so-row.here {
    border-inline-start-color: var(--primary);
    background: var(--surface-container);
}

.so-row.current .so-name {
    font-weight: 600;
}

.so-more {
    color: var(--primary);
}

.so-more .so-dot {
    background: none;
    box-shadow: none;
    block-size: auto;
    text-align: center;
}

.so-num {
    flex: none;
    min-inline-size: 1.5em;
    color: var(--on-surface-variant);
    text-align: end;
}

.so-name {
    flex: 1;
    min-inline-size: 0;
}

.so-time {
    flex: none;
    color: var(--on-surface-variant);
}

/* -- Rail: beside the build, in the window as the page scrolls -------- */

.rail {
    position: sticky;
    inset-block-start: calc(4rem + var(--space-4));
    flex: none;
    inline-size: 16rem;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-2);
    border-radius: var(--radius-card, 20px);
    background: var(--surface-container-low);
}

.rail .so-card {
    padding: 0 var(--space-2);
}

/* -- Strip: the rail collapsed, the bar down a narrow column ---------- */

.strip {
    position: sticky;
    inset-block-start: calc(4rem + var(--space-4));
    flex: none;
    align-items: center;
    inline-size: 2.75rem;
    gap: var(--space-2);
    padding: var(--space-2) 0 var(--space-3);
    border-radius: var(--radius-card, 20px);
    background: var(--surface-container-low);
}

.so-count {
    max-inline-size: 100%;
    padding: 0;
    text-align: center;
    border: 0;
    background: none;
    color: var(--on-surface-variant);
    font: inherit;
    font-size: var(--text-xs, 0.75rem);
    font-weight: 600;
    cursor: pointer;
}

/* At most 12px a step, and 60% of the window's height: with many steps
   the gaps shrink first, then the segments, to 1px */
.strip .so-bar {
    flex-direction: column;
    gap: clamp(0px, calc(60vh / var(--steps) / 3), 2px);
    inline-size: 8px;
    block-size: min(60vh, calc(var(--steps) * 12px));
}

.strip .so-seg {
    min-inline-size: 0;
    min-block-size: 1px;
    block-size: auto;
}

/* -- Box: in the window's corner, its list above it ------------------- */

.box {
    position: fixed;
    inset-block-end: var(--space-4);
    inset-inline-end: var(--space-4);
    z-index: 20;
    inline-size: min(20rem, calc(100vw - 2 * var(--space-4)));
    flex-direction: column-reverse;
}

.box .so-card,
.box .so-list {
    border-radius: 16px;
    background: var(--surface-container-high);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.18);
}

.box .so-card {
    padding: var(--space-2) var(--space-2) var(--space-3) var(--space-3);
}

.box .so-card .so-bar {
    padding-inline-end: var(--space-1);
}

/* A menu, which may scroll on its own, unlike the page's parts */
.box .so-list {
    max-block-size: min(60vh, 32rem);
    overflow: auto;
    overscroll-behavior: contain;
    padding: var(--space-2) var(--space-1);
}
</style>
