<template>
    <NotFound
        v-if="empty"
        :title="`Build #${id} not found`"
        detail="It was cleaned up with older builds, or you don't have access to its job."
    />
    <div
        v-else
        ref="page"
        class="ui build-page"
        :class="{ 'has-box': outlineShown && outlineVariant === 'box' }"
    >
        <div class="build-main stack gap-4">
            <header class="panel build-header stack gap-2">
                <div class="cluster between gap-3">
                    <div class="cluster nowrap gap-3 grow">
                        <StatusIcon
                            :status="statusUpdate.status || 'pending'"
                            :progress="ring"
                            large
                        />
                        <div class="stack gap-0 grow">
                            <h1 class="title">{{ statusUpdate.name }}</h1>
                            <p
                                v-if="job.desc"
                                class="muted"
                            >
                                {{ job.desc }}
                            </p>
                        </div>
                    </div>
                    <div class="cluster nowrap gap-1">
                        <button
                            v-if="canRun && isDone"
                            type="button"
                            class="btn btn-primary btn-lg"
                            data-cy="run-again-button"
                            @click="runOpen = true"
                        >
                            <i class="icon small">replay</i> Run again
                        </button>
                        <button
                            v-if="canRun && !isDone"
                            type="button"
                            class="btn btn-danger btn-outline btn-lg"
                            data-cy="abort-build-button"
                            @click="abort"
                        >
                            <i class="icon small">stop</i> Abort
                        </button>
                        <!-- Only while it can still end -->
                        <SubscribeButton
                            v-if="statusUpdate.id && !isDone"
                            :build-id="statusUpdate.id"
                        />
                        <UiMenu label="More build actions">
                            <button
                                v-if="canRun && statusUpdate.status === 'pending'"
                                type="button"
                                role="menuitem"
                                data-cy="start-build-button"
                                @click="startNow"
                            >
                                <i class="icon">play_arrow</i> Start now and skip the queue
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                @click="hideAllLogs = !hideAllLogs"
                            >
                                <i class="icon">{{ hideAllLogs ? "visibility" : "visibility_off" }}</i>
                                {{ hideAllLogs ? "Show logs" : "Hide logs (Ctrl+Alt+H)" }}
                            </button>
                        </UiMenu>
                    </div>
                </div>
                <p
                    class="muted text-sm nums"
                    data-cy="build-facts"
                >
                    <span>#{{ statusUpdate.id }}</span>
                    <span v-if="statusText">
                        · <span data-cy="duration">{{ statusText }}</span></span
                    >
                    <span v-if="guessText">
                        ·
                        <span
                            :class="{ 'build-over': guessOver }"
                            :data-tip="guessTip"
                            data-cy="estimate"
                            >{{ guessText }}</span
                        ></span
                    >
                    <span v-if="startedText">
                        ·
                        <span
                            data-cy="started-ago"
                            :data-tip="startedExact"
                            >{{ startedText }}</span
                        ></span
                    >
                </p>
                <div
                    v-if="params.length"
                    class="cluster gap-1 build-tags"
                    data-cy="build-params"
                >
                    <ParamTag
                        v-for="item in params"
                        :key="item.name"
                        :item="item"
                        full
                    />
                </div>
            </header>

            <section
                v-if="summary"
                class="panel stack gap-2"
                data-cy="build-summary"
            >
                <h2 class="section-title">Summary</h2>
                <!-- Plain text: a summary can hold text from logs or pull requests -->
                <pre class="summary">{{ summary }}</pre>
            </section>

            <section
                v-if="failedTask && !hideAllLogs"
                data-step-failed
                data-cy="task-failed"
            >
                <LogViewer
                    :build-id="id"
                    :task="failedTask"
                    failed
                    :mark="markInList ? null : markFor(failedTask)"
                    @mark="setMark(failedTask, $event)"
                >
                    <template #title>
                        <h2 class="failure-title">
                            <span class="failed-name">{{ failedTask.name }}</span>
                            {{ failedTask.status === "timed out" ? "timed out" : "failed" }}
                            <span class="muted text-sm nums">{{ taskDuration(failedTask) }}</span>
                        </h2>
                    </template>
                </LogViewer>
            </section>

            <form
                v-if="!hideAllLogs"
                class="cluster nowrap gap-1"
                @submit.prevent="searchAll"
            >
                <SearchField
                    v-model="allQuery"
                    class="grow"
                    label="Search all tasks"
                    :main="!embedded"
                    cy="search-all"
                />
                <button
                    type="submit"
                    class="btn"
                    :disabled="allQuery.trim() === ''"
                >
                    Search
                </button>
            </form>
            <section
                v-if="allResults"
                class="panel stack gap-3"
                data-cy="search-all-results"
            >
                <div
                    v-for="result in allResults"
                    :key="result.task.id"
                    class="stack gap-1"
                >
                    <div class="cluster gap-2">
                        <span class="strong">{{ result.task.name }}</span>
                        <span class="muted text-sm">{{ result.text }}</span>
                    </div>
                    <button
                        v-for="match in result.matches"
                        :key="match.line"
                        type="button"
                        class="search-hit text-sm"
                        data-cy="search-all-hit"
                        @click="openAt(result.task, match.line)"
                    >
                        <span class="muted nums">{{ match.line }}</span>
                        <span class="mono ellipsis">{{ match.text }}</span>
                    </button>
                </div>
            </section>

            <section
                class="stack gap-4"
                data-cy="tasks"
            >
                <div
                    v-for="group in taskGroups"
                    :key="group.kind"
                >
                    <h2 class="rows-title">{{ group.title }}</h2>
                    <div class="rows">
                        <div
                            v-for="task in group.tasks"
                            :key="task.id"
                            :data-step="task.id"
                            :class="{ flash: flashId === task.id }"
                        >
                            <button
                                type="button"
                                class="task-row"
                                data-cy="task-title"
                                :data-cy-task="task.id"
                                :aria-expanded="isOpen(task) ? 'true' : 'false'"
                                @click="toggleTask(task)"
                            >
                                <span
                                    v-if="notRun(task)"
                                    class="status-icon small not-run"
                                    data-cy-status="pending"
                                    aria-hidden="true"
                                ></span>
                                <StatusIcon
                                    v-else
                                    :status="task.status"
                                    small
                                />
                                <span class="ellipsis">{{ task.name }}</span>
                                <span
                                    v-if="notRun(task)"
                                    class="muted text-sm"
                                    >not run</span
                                >
                                <span
                                    v-else
                                    class="muted text-sm nums"
                                    data-cy="duration"
                                    >{{ taskDuration(task) }}</span
                                >
                                <i class="icon muted">{{ isOpen(task) ? "expand_less" : "expand_more" }}</i>
                            </button>
                            <!-- No log to ask for -->
                            <p
                                v-if="isOpen(task) && task.status === 'pending'"
                                class="no-log muted text-sm"
                                data-cy="no-log"
                            >
                                {{ notRun(task) ? "This task didn't run, so it has no log." : "This task hasn't started. Its log shows here once it does." }}
                            </p>
                            <LogViewer
                                v-else-if="isOpen(task)"
                                :build-id="id"
                                :task="task"
                                :follow="following && runningTask.id === task.id"
                                :mark="isFailedTask(task) && !markInList ? null : markFor(task)"
                                @mark="setMark(task, $event, isFailedTask(task))"
                                @follow="setFollow"
                                @read="reading = true"
                                @resume="reading = false"
                                @end="end = $event"
                            />
                        </div>
                    </div>
                </div>
            </section>

            <ArtifactItem
                :artifacts="getArtifacts"
                :build-i-d="statusUpdate.id"
            />

            <!-- While the user reads elsewhere: back to the running task -->
            <div
                v-if="runningTask"
                class="follow-pill"
            >
                <button
                    v-if="!following && end && !end.inSight"
                    type="button"
                    class="btn btn-primary btn-sm"
                    data-cy="follow-pill"
                    @click="setFollow(true)"
                >
                    <i class="icon small">{{ end.above ? "arrow_upward" : "arrow_downward" }}</i>
                    <span class="ellipsis">Follow {{ runningTask.name }}</span>
                    <span
                        v-if="end.lines"
                        class="nowrap"
                        >· {{ end.lines.toLocaleString("en-US") }} new {{ end.lines === 1 ? "line" : "lines"
                        }}{{ end.matches ? `, ${end.matches} ${end.matches === 1 ? "match" : "matches"}` : "" }}</span
                    >
                </button>
            </div>

            <RunDialog
                v-if="statusUpdate.name"
                v-model:open="runOpen"
                :job-name="statusUpdate.name"
                :params="statusUpdate.params || []"
                :defaults="jobInfo.defaults"
                :labels="job.labels || []"
                :param-info="job.param_info || {}"
            />
        </div>
        <StepOutline
            v-if="outlineShown"
            :variant="outlineVariant"
            :groups="taskGroups"
            :current="currentId"
            :in-view="inView"
            :duration="taskDuration"
            :not-run="notRun"
            :status="statusUpdate.status || ''"
            @go="goToStep"
            @collapse="setOutlineCollapsed(true)"
            @expand="setOutlineCollapsed(false)"
        />
    </div>
</template>

<script>
import { abortBuild, startBuild } from "@/buildActions.js";
import { ago, dateTime, formatDuration, isZeroTime } from "@/analytics.js";
import ArtifactItem from "@/components/ArtifactItem.vue";
import LogViewer from "@/components/LogViewer.vue";
import NotFound from "@/components/NotFound.vue";
import ParamTag from "@/components/ParamTag.vue";
import RunDialog from "@/components/RunDialog.vue";
import StatusIcon from "@/components/StatusIcon.vue";
import StepOutline from "@/components/StepOutline.vue";
import SubscribeButton from "@/components/SubscribeButton.vue";
import SearchField from "@/components/ui/SearchField.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { clockTime, estimate, ringOf, roughDuration, slower, usualRange } from "@/estimate.js";
import { allValues, ordinal } from "@/feed.js";
import axios from "axios";
import vuex from "vuex";

// Where the build's hooks go in the task list, in the order they run
const GROUPS = [
    { kind: "pending", title: "Before start" },
    { kind: "running", title: "At start" },
    { kind: "main", title: "Tasks" },
    { kind: "failed", title: "After failure" },
    { kind: "aborted", title: "After abort" },
    { kind: "finished", title: "After success" },
    { kind: "finally", title: "Always" },
];

const DONE = ["failed", "finished", "aborted", "timed out", "skipped"];

// The step outline shows from this many tasks in the list: fewer fit in the
// window with a log open. It is a rail from this page width (px), which
// leaves the build about 830 px beside it
const OUTLINE_FROM = 6;
const RAIL_FROM = 1100;
// Where the browser keeps whether the user collapsed the outline's rail
const OUTLINE_KEY = "outline";

// The build page: one header, then the failure, then the tasks
// (B1-B3 in docs/ui-roadmap.md). Logs open under their task.
export default {
    components: { ArtifactItem, LogViewer, NotFound, ParamTag, RunDialog, SearchField, StatusIcon, StepOutline, SubscribeButton, UiMenu },
    props: {
        id: {
            type: Number,
            required: true,
        },
        // Shown beside the feed (F9): the page's title stays the feed's
        embedded: {
            type: Boolean,
            default: false,
        },
    },
    data: function () {
        return {
            job: {},
            summary: "",
            summaryRequests: 0,
            statusUpdate: {
                tasks: [],
                id: NaN,
            },
            // Each task's name, log and log size, which only the build's
            // fetch has
            taskInfo: {},
            buildLogSubscription: "build:log:" + this.id,
            buildUpdateSubscription: "build:update:" + this.id,
            hideAllLogs: false,
            empty: false,
            // The tasks whose log is open, by ID
            open: {},
            // Whether the failed task's log is open in the list too. Not in
            // open, and so not in the address: the log is at the top anyway
            failedOpen: false,
            // Lines of a log in the address: { task, from, to }
            mark: null,
            // The user marked them in the failed task's log in the list, not
            // in the one at the top
            markInList: false,
            // Whether the page keeps the running task's newest line in sight.
            // The browser remembers it
            follow: window.localStorage.getItem("follow") !== "false",
            // The user collapsed the step outline's rail to a strip. The
            // browser remembers it
            outlineCollapsed: window.localStorage.getItem(OUTLINE_KEY) === "collapsed",
            // The user looks at something else, so following waits until
            // they scroll back to the running log's end
            reading: false,
            // Where that end is: LogViewer's end event
            end: null,
            runOpen: false,
            // The page's width, for the step outline's form
            pageWidth: 0,
            // The tasks whose row, or the failure at the top, is in the window
            inView: [],
            // The task the step outline just went to, which lights up
            flashId: null,
            allQuery: "",
            // Per task: { task, text, matches: [{ line, text }] }, null
            // until searched
            allResults: null,
            now: Date.now(),
        };
    },
    computed: {
        ...vuex.mapState(["ws", "queue"]),
        ...vuex.mapGetters(["can"]),
        canRun() {
            return this.can("run", this.statusUpdate.name);
        },
        isDone() {
            return DONE.includes(this.statusUpdate.status);
        },
        tasks() {
            return (this.statusUpdate.tasks || []).map((task) => ({
                ...this.taskInfo[task.id],
                ...task,
                name: this.job.tasks?.[task.id]?.name || this.taskInfo[task.id]?.name || `Task ${task.id}`,
            }));
        },
        // Main and finally tasks always show; a hook only once it ran
        taskGroups() {
            const visible = this.tasks.filter((task) => task.kind === "main" || task.kind === "finally" || !isZeroTime(task.startedAt));
            return GROUPS.map((group) => ({ ...group, tasks: visible.filter((task) => task.kind === group.kind) })).filter((group) => group.tasks.length);
        },
        // The main task that stopped the build, whose log opens first (B2)
        failedTask() {
            if (!["failed", "timed out"].includes(this.statusUpdate.status)) {
                return null;
            }
            return this.tasks.find((task) => task.kind === "main" && ["failed", "timed out"].includes(task.status)) || null;
        },
        // The task whose log the page can follow. Not after a failure, which
        // shows at the top, so the tasks after it don't take the page away
        runningTask() {
            return (!this.failedTask && this.tasks.findLast((task) => task.status === "running" && this.isOpen(task))) || null;
        },
        // The step the build is at: the one that runs, or failed it
        currentId() {
            return this.tasks.findLast((task) => task.status === "running")?.id ?? this.failedTask?.id ?? null;
        },
        // The step outline is a rail beside the build where the build keeps
        // most of the width, or a strip there if the user collapsed it, else
        // a box in the window's corner
        outlineVariant() {
            if (this.pageWidth < RAIL_FROM) {
                return "box";
            }
            return this.outlineCollapsed ? "strip" : "rail";
        },
        // Only where the task list can be longer than the window
        outlineShown() {
            return !this.empty && this.taskGroups.reduce((n, group) => n + group.tasks.length, 0) >= OUTLINE_FROM;
        },
        following() {
            return this.follow && !this.reading && this.runningTask !== null;
        },
        started() {
            return !isZeroTime(this.statusUpdate.startedAt);
        },
        // "Failed after 7m 46s", "Running for 2m 03s", "3rd in queue"
        statusText() {
            const status = this.statusUpdate.status;
            if (status === "pending") {
                const i = this.queue.queuedIDs.indexOf(this.statusUpdate.id);
                return i < 0 ? "Queued" : `${ordinal(i + 1)} in queue`;
            }
            if (status === "running" && this.started) {
                return `Running for ${formatDuration(Math.max(0, this.now - new Date(this.statusUpdate.startedAt).getTime()) * 1e6)}`;
            }
            if (!this.statusUpdate.duration) {
                return status ? status[0].toUpperCase() + status.slice(1) : "";
            }
            const took = formatDuration(this.statusUpdate.duration);
            return (
                { finished: `Finished in ${took}`, failed: `Failed after ${took}`, aborted: `Aborted after ${took}`, "timed out": `Timed out after ${took}` }[
                    status
                ] || took
            );
        },
        // Where a running build stands against its job's usual duration
        guess() {
            return this.statusUpdate.status === "running" ? estimate(this.statusUpdate, this.now) : { state: "none" };
        },
        // "about 3m left (usually 7m–10m)", "16m over the usual 7m–10m", or
        // for a finished build, "1m 40s slower than usual" if it was
        // unusually slow; "" without an estimate
        guessText() {
            const guess = this.guess;
            if (guess.state === "left") {
                return `about ${roughDuration(guess.left)} left (usually ${usualRange(guess)})`;
            }
            if (guess.state === "soon") {
                return `any moment now (usually ${usualRange(guess)})`;
            }
            if (guess.state === "over") {
                return `${roughDuration(guess.over)} over the usual ${usualRange(guess)}`;
            }
            const late = this.statusUpdate.status === "finished" ? slower(this.statusUpdate) : 0;
            return late ? `${formatDuration(late)} slower than usual` : "";
        },
        // The ring around a running build's icon, null without one
        ring() {
            return this.statusUpdate.status === "running" ? ringOf(this.statusUpdate, this.now) : null;
        },
        guessOver() {
            return this.guess.state === "over" || (this.guess.state === "none" && this.guessText !== "");
        },
        guessTip() {
            return this.guess.state === "left" ? `Done about ${clockTime(this.guess.finishAt)}` : null;
        },
        // "started 11 min ago, 11:20 UTC"
        startedText() {
            if (!this.started) {
                return "";
            }
            const at = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", timeZoneName: "short" }).format(
                new Date(this.statusUpdate.startedAt),
            );
            return `started ${this.now && ago(this.statusUpdate.startedAt)}, ${at}`;
        },
        startedExact() {
            return dateTime(this.statusUpdate.startedAt) || null;
        },
        jobInfo() {
            return { defaults: Object.assign({}, ...(this.job.defaultParams || [])), labels: this.job.labels || [] };
        },
        // Every parameter: the labels and the ones this build changed first,
        // then those at the job's default (B6)
        params() {
            return allValues(this.statusUpdate.params, this.jobInfo);
        },
        getArtifacts() {
            if (this.statusUpdate.build_artifacts) {
                return this.statusUpdate.build_artifacts;
            }
            return (this.statusUpdate.artifacts || []).map((filename) => ({ filename }));
        },
    },
    watch: {
        "ws.connected": "onWSChange",
        "ws.reconnects": "fetch",
        hideAllLogs: "onHideAllLogsChange",
        "runningTask.id"() {
            this.end = null;
        },
        // The browser moves the page itself when what is above the window
        // changes its size (scroll anchoring), such as the log of an earlier
        // task that comes late. Following would take that for the user's
        // scroll and stop; it puts the log's end back itself (LogViewer's
        // onLayout). Otherwise anchoring keeps the reader's place
        following: {
            handler(on) {
                document.documentElement.style.overflowAnchor = on ? "none" : "";
            },
            immediate: true,
        },
        // A running task opens in its place and follows its end (B2)
        tasks(tasks) {
            for (const task of tasks) {
                if (task.status === "running" && !(task.id in this.open)) {
                    this.open = { ...this.open, [task.id]: true };
                }
            }
        },
    },
    mounted() {
        if (!this.embedded) {
            this.$store.commit("SET_CURRENT_PAGE", `#${this.id}`);
        }
        document.addEventListener("keyup", this.onKeyUp);
        this.readHash();
        // Not reactive: how many live updates came, so a fetch knows if one
        // came while it waited
        this.liveUpdates = 0;
        this.fetch();
        this.subscribe();
        this.emitter.on(this.buildUpdateSubscription, this.applyBuildUpdate);
        this.clock = setInterval(() => (this.now = Date.now()), 1000);
        this.seen = new Set();
        this.observed = new WeakSet();
        // The elements of steps in the window: a task's row, and the failure
        // at the top for the task that failed the build
        this.spy = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    entry.isIntersecting ? this.seen.add(entry.target) : this.seen.delete(entry.target);
                }
                const ids = [...this.seen]
                    .filter((el) => el.isConnected)
                    .map((el) => (el.dataset.step === undefined ? this.failedTask?.id : Number(el.dataset.step)));
                this.inView = [...new Set(ids.filter((id) => id !== undefined))];
            },
            { rootMargin: "-72px 0px 0px 0px" },
        );
        this.sizer = new ResizeObserver(() => (this.pageWidth = this.$refs.page?.clientWidth || 0));
        this.observeSteps();
    },
    updated() {
        this.observeSteps();
    },
    unmounted() {
        document.removeEventListener("keyup", this.onKeyUp);
        document.documentElement.style.overflowAnchor = "";
        this.unsubscribe();
        this.emitter.off(this.buildUpdateSubscription, this.applyBuildUpdate);
        clearInterval(this.clock);
        clearTimeout(this.flashTimer);
        this.spy.disconnect();
        this.sizer.disconnect();
    },
    methods: {
        setOutlineCollapsed(on) {
            this.outlineCollapsed = on;
            window.localStorage.setItem(OUTLINE_KEY, on ? "collapsed" : "open");
        },
        subscribe() {
            this.$store.commit("WS_SEND", {
                type: "in:subscribe",
                data: { to: this.hideAllLogs ? [this.buildUpdateSubscription] : [this.buildLogSubscription, this.buildUpdateSubscription] },
            });
        },
        unsubscribe() {
            this.$store.commit("WS_SEND", {
                type: "in:unsubscribe",
                data: { to: [this.buildLogSubscription, this.buildUpdateSubscription] },
            });
        },
        fetch() {
            const request = ++this.summaryRequests;
            const updates = this.liveUpdates;
            axios
                .get(`/api/build/${this.id}`)
                .then((response) => {
                    // A live update that came meanwhile is as new as this
                    // response or newer: it was sent while the page listened,
                    // and the server saves each update as it sends it. The
                    // browser may hand this response over after later
                    // updates, which it would take back
                    if (this.liveUpdates === updates) {
                        this.statusUpdate = response.data.status_update;
                    }
                    this.job = response.data.job;
                    this.taskInfo = Object.fromEntries(
                        (response.data.status_update.tasks || []).map((task) => [task.id, { name: task.name, log: task.log, logSize: task.logSize }]),
                    );
                    if (request === this.summaryRequests) {
                        this.summary = response.data.summary || "";
                    }
                    this.updateTitle();
                })
                .catch(() => {
                    this.empty = true;
                    if (!this.embedded) {
                        this.$store.commit("SET_CURRENT_PAGE", "Build not found");
                    }
                });
        },
        fetchSummary() {
            const request = ++this.summaryRequests;
            axios
                .get(`/api/build/${this.id}`)
                .then((response) => {
                    if (request === this.summaryRequests) {
                        this.summary = response.data.summary || "";
                    }
                })
                .catch(() => {});
        },
        abort() {
            abortBuild(this.id);
        },
        startNow() {
            startBuild(this.id);
        },
        applyBuildUpdate(ev) {
            this.liveUpdates++;
            const wasRunning = !this.isDone;
            this.statusUpdate = Object.assign({}, this.statusUpdate, ev);
            // The log the page followed moves to the top when its task fails
            if (wasRunning && this.failedTask && this.follow && !this.reading && !this.hideAllLogs) {
                this.$nextTick(() => window.scrollTo(0, 0));
            }
            this.updateTitle();
            // The last tasks usually write the summary, which updates don't
            // carry. The status is final before the on_* and finally tasks
            // run, so each of their updates reads it again.
            if (this.isDone) {
                this.fetchSummary();
            }
        },
        updateTitle() {
            if (this.embedded) {
                return;
            }
            const icons = { failed: "❌", finished: "✅", aborted: "🛑", "timed out": "⏱️", skipped: "⤵️", pending: "⏳", running: "▶️" };
            this.$store.commit("SET_CURRENT_PAGE", {
                title: `#${this.id}`,
                tab: `${this.statusUpdate.name} #${this.id}`,
                icon: icons[this.statusUpdate.status] || "",
            });
        },
        taskDuration(task) {
            if (task.status === "running" && !isZeroTime(task.startedAt)) {
                return formatDuration(Math.max(0, this.now - new Date(task.startedAt).getTime()) * 1e6);
            }
            return task.duration ? formatDuration(task.duration) : "";
        },
        // A main task that never ran, in a build that ended
        notRun(task) {
            return task.kind === "main" && task.status === "pending" && this.isDone;
        },
        // The task that failed the build: its log is at the top of the page
        isFailedTask(task) {
            return this.failedTask?.id === task.id;
        },
        isOpen(task) {
            return !this.hideAllLogs && Boolean(this.isFailedTask(task) ? this.failedOpen : this.open[task.id]);
        },
        // A click on a task opens its log under it, also the failed task's:
        // its row once scrolled to the log at the top instead, and did
        // nothing where that was in view
        toggleTask(task) {
            // With the logs hidden, a click asks for this one
            if (this.hideAllLogs) {
                this.hideAllLogs = false;
                this.failedOpen = false;
                this.open = { ...this.open, [task.id]: false };
            }
            // Reading another log: the page stays there
            if (task.id !== this.runningTask?.id) {
                this.reading = true;
            }
            if (this.isFailedTask(task)) {
                this.failedOpen = !this.failedOpen;
                return;
            }
            this.open = { ...this.open, [task.id]: !this.open[task.id] };
            if (!this.open[task.id] && this.mark?.task === task.id) {
                this.mark = null;
            }
            this.writeHash();
        },
        // observeSteps watches the steps the page has, to mark those in the
        // window
        observeSteps() {
            const page = this.$refs.page;
            if (!page) {
                return;
            }
            if (!this.observed.has(page)) {
                this.observed.add(page);
                this.sizer.observe(page);
            }
            for (const el of page.querySelectorAll("[data-step], [data-step-failed]")) {
                if (!this.observed.has(el)) {
                    this.observed.add(el);
                    this.spy.observe(el);
                }
            }
        },
        // goToStep opens a step's log and goes to it, as a click on its
        // row would, from the step outline. The failed task's log is the
        // one at the top. The running task, with following on, follows
        // again, which takes the page to its newest line; any other step
        // stops following, which would take the page back
        goToStep(task) {
            if (this.hideAllLogs) {
                this.hideAllLogs = false;
                this.failedOpen = false;
            }
            if (!this.isFailedTask(task) && !this.open[task.id]) {
                this.open = { ...this.open, [task.id]: true };
                this.writeHash();
            }
            if (task.id === this.runningTask?.id && this.follow) {
                this.reading = false;
                return;
            }
            this.reading = true;
            this.$nextTick(() => {
                const page = this.$refs.page;
                const el = (this.isFailedTask(task) && page?.querySelector("[data-step-failed]")) || page?.querySelector(`[data-step="${task.id}"]`);
                if (!el) {
                    return;
                }
                const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
                el.scrollIntoView({ block: "start", behavior: still ? "instant" : "smooth" });
                this.flashId = task.id;
                clearTimeout(this.flashTimer);
                this.flashTimer = setTimeout(() => (this.flashId = null), 1400);
            });
        },
        // The address has the tasks whose logs the user opened and the lines
        // they marked, as #t3,t5-L120-L125, so a reload or a shared link
        // shows the same
        readHash() {
            const open = {};
            for (const part of this.$route.hash.slice(1).split(",")) {
                const m = /^t(\d+)(?:-L(\d+)(?:-L(\d+))?)?$/.exec(part);
                if (m) {
                    open[m[1]] = true;
                    if (m[2]) {
                        const from = Number(m[2]);
                        this.mark = { task: Number(m[1]), from, to: Math.max(from, Number(m[3] || m[2])) };
                    }
                }
            }
            this.open = open;
            // The address asks for these, not for the running task
            this.reading = Object.keys(open).length > 0;
        },
        writeHash() {
            const { mark } = this;
            const ids = new Set(Object.keys(this.open).filter((id) => this.open[id]));
            if (mark) {
                ids.add(String(mark.task));
            }
            const parts = [...ids]
                .map(Number)
                .sort((a, b) => a - b)
                .map((id) => (mark?.task === id ? `t${id}-L${mark.from}${mark.to > mark.from ? `-L${mark.to}` : ""}` : `t${id}`));
            this.$router.replace({ query: this.$route.query, hash: parts.length ? `#${parts.join(",")}` : "" });
        },
        markFor(task) {
            return this.mark && this.mark.task === task.id ? this.mark : null;
        },
        // setMark puts the lines a user marked in the address, to share them
        setMark(task, lines, inList = false) {
            this.reading = true;
            this.markInList = inList;
            this.mark = { task: task.id, ...lines };
            this.writeHash();
        },
        // searchAll finds a text in every task's log with the server's
        // grep, as the log's own search does: ignoring case and the time
        // prefix. Tasks that haven't started have no log yet.
        searchAll() {
            const query = this.allQuery.trim();
            const tasks = this.taskGroups.flatMap((group) => group.tasks);
            Promise.all(
                tasks.map((task) => {
                    if (isZeroTime(task.startedAt)) {
                        return Promise.resolve({ task, text: "not started", matches: [] });
                    }
                    return axios
                        .get(`/api/build/${this.id}/log/${task.id}`, { params: { grep: query }, responseType: "text", transformResponse: (data) => data })
                        .then((response) => this.grepResult(task, response.data))
                        .catch(() => ({ task, text: "no log", matches: [] }));
                }),
            ).then((results) => (this.allResults = results));
        },
        // grepResult reads grep's "N: line" answer, which ends with how many
        // more lines it left out past 1,000
        grepResult(task, text) {
            const lines = text === "" ? [] : text.split("\n");
            let more = 0;
            const matches = [];
            for (const line of lines) {
                const left = /^\.\.\. (\d+) more matching lines$/.exec(line);
                if (left) {
                    more = Number(left[1]);
                    continue;
                }
                const m = /^(\d+): (.*)$/.exec(line);
                if (m) {
                    matches.push({ line: Number(m[1]), text: m[2] });
                }
            }
            const count = matches.length + more;
            let summary = count === 0 ? "no matches" : `${more ? "1,000+" : count} ${count === 1 ? "match" : "matches"}`;
            if (task.status === "running") {
                summary += ", more as it runs";
            }
            return { task, text: summary, matches: matches.slice(0, 20) };
        },
        // openAt opens a task's log at a line
        openAt(task, line) {
            if (!this.isFailedTask(task)) {
                this.open = { ...this.open, [task.id]: true };
            }
            this.setMark(task, { from: line, to: line });
        },
        onWSChange(value) {
            if (value) {
                this.subscribe();
                // The page loads before its first connection, and an update
                // in between, such as the build's last one, didn't arrive.
                // A later connection fetches too (ws.reconnects)
                if (this.ws.reconnects === 0 && !this.isDone) {
                    this.fetch();
                }
            } else {
                this.unsubscribe();
            }
        },
        onKeyUp(event) {
            if (event.ctrlKey && event.altKey && event.code === "KeyH") {
                this.hideAllLogs = !this.hideAllLogs;
            }
            if (event.ctrlKey && event.altKey && event.code === "KeyF") {
                this.setFollow(!this.following);
            }
        },
        setFollow(on) {
            this.follow = on;
            this.reading = false;
            window.localStorage.setItem("follow", String(on));
        },
        // Hidden logs don't stream; shown again, each opens fresh
        onHideAllLogsChange(value) {
            this.$store.commit("WS_SEND", { type: value ? "in:unsubscribe" : "in:subscribe", data: { to: [this.buildLogSubscription] } });
        },
    },
};
</script>

<style scoped>
/* The build, and its step outline beside it */
.build-page {
    display: flex;
    gap: var(--space-4);
    align-items: flex-start;
}

.build-main {
    flex: 1;
    min-inline-size: 0;
}

/* Where the step outline puts a step: under the app's header */
[data-step],
[data-step-failed] {
    scroll-margin-block-start: calc(4rem + var(--space-3));
}

/* The box in the window's corner (4.5rem high) covers neither the page's
   end nor the button that follows the build again, which hangs below the
   line it sticks to */
.has-box {
    padding-block-end: 6rem;
}

.has-box .follow-pill {
    inset-block-end: calc(var(--space-4) + 7.5rem);
}

/* A step the outline went to */
.flash > .task-row {
    animation: step-flash 1.4s ease-out;
}

@keyframes step-flash {
    0%,
    40% {
        background-color: color-mix(in srgb, var(--primary) 22%, var(--surface-container));
    }
}

/* Takes no room, so it doesn't move the page when it shows */
.follow-pill {
    position: sticky;
    inset-block-end: 44px;
    z-index: 5;
    display: flex;
    justify-content: center;
    block-size: 0;
    margin-block-start: calc(-1 * var(--space-4));
}

.follow-pill .btn {
    max-inline-size: min(32rem, 100%);
    border-radius: var(--radius-pill);
    box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
}

.no-log {
    padding: 0 var(--space-4) var(--space-3) calc(var(--space-4) + 36px);
}

/* A job's name can be one long word */
/* Unusually slow */
.build-over {
    color: var(--error);
    font-weight: 500;
}

.build-header .title {
    overflow-wrap: anywhere;
}

/* Each may use a whole line, so only a value longer than that is cut */
.build-tags :deep(.tag) {
    block-size: 28px;
    max-inline-size: 100%;
}

@media (max-width: 600px) {
    .build-header .status-icon {
        --_size: 40px;
    }
}

.failure-title {
    min-inline-size: 0;
    font-size: var(--text-md);
    overflow-wrap: anywhere;
}

.failed-name {
    color: var(--status-failed);
}

.summary {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: var(--text-sm);
}

.task-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: var(--space-3);
    min-block-size: 46px;
    inline-size: 100%;
    padding: 6px 14px;
    border: none;
    border-radius: inherit;
    background: none;
    color: var(--on-surface);
    font: inherit;
    text-align: start;
    cursor: pointer;
}

.task-row:hover {
    background-color: var(--card-hover);
}

.search-hit {
    display: grid;
    grid-template-columns: 3.5rem minmax(0, 1fr);
    gap: var(--space-2);
    padding: 2px var(--space-1);
    border: none;
    border-radius: 4px;
    background: none;
    color: var(--on-surface);
    font: inherit;
    font-size: var(--text-sm);
    text-align: start;
    cursor: pointer;
}

.search-hit:hover {
    background-color: color-mix(in srgb, var(--on-surface) 6%, transparent);
}

.search-hit .nums {
    text-align: end;
}
</style>
