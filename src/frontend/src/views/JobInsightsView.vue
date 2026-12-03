<template>
    <div class="ui analytics-page insights-page stack gap-6">
        <div class="stack gap-3">
            <JobTabs
                :name="name"
                current="insights"
            />

            <div class="toolbar">
                <div
                    class="segmented"
                    role="group"
                    aria-label="Builds"
                >
                    <button
                        v-for="count in counts"
                        :key="count"
                        type="button"
                        :aria-pressed="builds === count ? 'true' : 'false'"
                        :data-cy="`builds-${count}`"
                        @click="builds = count"
                    >
                        Last {{ count }}
                    </button>
                </div>
                <span
                    v-show="loading"
                    class="status-ring spinner"
                    aria-label="Loading"
                ></span>
                <span
                    v-if="data"
                    class="range-text"
                    data-cy="in-history"
                >
                    {{ data.inHistory }} {{ data.inHistory === 1 ? "build" : "builds" }} of {{ name }} in the history, which keeps the last builds of all jobs
                    (Settings)
                </span>
            </div>
        </div>

        <template v-if="data && data.builds.length">
            <section class="section">
                <article
                    v-if="data.failing"
                    class="failing"
                    data-cy="insights-failing"
                >
                    <StatusIcon :status="data.failing.last.status" />
                    <div class="grow">
                        Failing since #{{ data.failing.first.id }}, {{ ago(data.failing.first.startedAt) }}: {{ data.failing.builds }}
                        {{ data.failing.builds === 1 ? "build" : "builds in a row"
                        }}<span v-if="data.failing.last.failedTask"
                            >, the last stopped at <b>{{ data.failing.last.failedTask }}</b></span
                        >.
                    </div>
                    <router-link
                        :to="{ name: 'build', params: { id: data.failing.last.id } }"
                        class="btn btn-sm btn-outline"
                        >Open build</router-link
                    >
                </article>

                <div class="tiles">
                    <StatTile
                        v-for="tile in tiles"
                        :key="tile.key"
                        v-bind="tile"
                        :data-cy="`insight-${tile.key}`"
                    />
                </div>

                <article class="card">
                    <div class="card-head">
                        <h2 class="card-title">Duration of each build, by task</h2>
                        <StatusLegend />
                    </div>
                    <TaskBarsChart
                        :builds="data.builds"
                        :series-of="seriesOf"
                    />
                    <div class="chart-legend">
                        <span
                            v-for="item in taskLegend"
                            :key="item.name"
                        >
                            <span
                                class="swatch"
                                :class="item.cls"
                            ></span
                            >{{ item.name }}
                        </span>
                    </div>
                    <p class="chart-note">Oldest on the left. The mark under a bar is the build's result. Click a bar to open the build.</p>
                </article>
            </section>

            <section class="section">
                <div class="section-head">
                    <h2 class="section-title">Tasks</h2>
                </div>
                <article
                    class="card"
                    data-cy="tasks-table"
                >
                    <div class="table-scroll">
                        <table class="data-table">
                            <thead>
                                <tr>
                                    <th class="pinned">Task</th>
                                    <th class="num">Runs</th>
                                    <th class="num">Failed</th>
                                    <th class="num">Skipped</th>
                                    <th class="num">Median</th>
                                    <th class="num">p95</th>
                                    <th
                                        class="num"
                                        data-tip="Median of the last 10 finished runs against the runs before; needs 15"
                                    >
                                        Change, last 10
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                    v-for="task in data.tasks"
                                    :key="task.name"
                                    :data-cy="`task-row-${task.name}`"
                                >
                                    <td class="pinned task-name">
                                        <span
                                            class="legend-swatch"
                                            :class="seriesOf(task.name)"
                                        ></span
                                        >{{ task.name }}
                                    </td>
                                    <td class="num">{{ task.runs }}</td>
                                    <td
                                        class="num"
                                        :class="{ muted: task.failed === 0, failed: task.failed > 0 }"
                                        data-cy="task-failed"
                                    >
                                        {{ task.failed }}
                                    </td>
                                    <td
                                        class="num"
                                        :class="{ muted: task.skipped === 0 }"
                                    >
                                        {{ task.skipped }}
                                    </td>
                                    <td class="num">{{ task.duration.count ? formatDuration(task.duration.p50) : "—" }}</td>
                                    <td class="num">{{ task.duration.count ? formatDuration(task.duration.p95) : "—" }}</td>
                                    <td
                                        class="num"
                                        data-cy="task-change"
                                    >
                                        <DeltaChip
                                            v-if="task.change !== null"
                                            :change="task.change"
                                            tip="Median of the last 10 finished runs against the runs before"
                                        />
                                        <span
                                            v-else
                                            class="muted"
                                            data-tip="Needs 15 finished runs"
                                            >—</span
                                        >
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </article>
            </section>

            <section class="section">
                <div class="section-head">
                    <h2 class="section-title">Failures</h2>
                </div>
                <div class="pair">
                    <article
                        class="card"
                        data-cy="stopped-at"
                    >
                        <h3 class="card-title">Where failed builds stopped</h3>
                        <BarList
                            v-if="data.stoppedAt.length"
                            :items="stoppedItems"
                            :max="failedBuilds"
                            bar-class="s-failed"
                        />
                        <p
                            v-else
                            class="chart-note"
                        >
                            None of these builds failed.
                        </p>
                    </article>
                    <article
                        class="card"
                        data-cy="params"
                    >
                        <div class="card-head">
                            <h3 class="card-title">Success by parameter</h3>
                            <label
                                v-if="data.params.length > 1"
                                class="param-pick"
                            >
                                <span class="sr-only">Parameter</span>
                                <select
                                    v-model="shownParam"
                                    class="select"
                                    data-cy="param-pick"
                                >
                                    <option
                                        v-for="p in data.params"
                                        :key="p.name"
                                        :value="p.name"
                                    >
                                        {{ p.name }}
                                    </option>
                                </select>
                            </label>
                        </div>
                        <div
                            v-if="data.params.length"
                            class="table-scroll"
                        >
                            <table class="data-table">
                                <thead>
                                    <tr>
                                        <th>{{ shownParamData.name }}</th>
                                        <th class="num">Builds</th>
                                        <th class="num">Success</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr
                                        v-for="value in shownParamData.values"
                                        :key="value.value"
                                    >
                                        <td class="param-value">
                                            <code>{{ value.value || "(empty)" }}</code>
                                        </td>
                                        <td class="num">{{ value.builds }}</td>
                                        <td class="num">{{ formatRate(value.successRate) }}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                        <p
                            v-else
                            class="chart-note"
                        >
                            No parameter had more than one value in these builds.
                        </p>
                    </article>
                </div>
            </section>
        </template>

        <article
            v-else-if="data"
            class="card empty"
            data-cy="insights-empty"
        >
            <i class="icon large">insights</i>
            <h2>No builds of {{ name }} in the history</h2>
            <p class="muted">Insights appear once a build of this job has ended.</p>
        </article>
    </div>
</template>

<script>
import "@/assets/charts.css";
import { STATUSES, ago, formatDuration, formatRate } from "@/analytics";
import BarList from "@/components/charts/BarList.vue";
import DeltaChip from "@/components/charts/DeltaChip.vue";
import JobTabs from "@/components/JobTabs.vue";
import StatTile from "@/components/charts/StatTile.vue";
import StatusIcon from "@/components/StatusIcon.vue";
import StatusLegend from "@/components/charts/StatusLegend.vue";
import TaskBarsChart from "@/components/charts/TaskBarsChart.vue";
import { oneOf, queryState, text } from "@/queryState";
import { humanFileSize } from "@/store/utils";
import axios from "axios";
import debounce from "lodash/debounce";
import vuex from "vuex";

const COUNTS = [20, 40, 100];
// Main tasks with a colour of their own; the others share one
const TASK_SERIES = 5;
const FINAL = new Set(STATUSES.map((s) => s.status));

export default {
    components: { BarList, DeltaChip, JobTabs, StatTile, StatusIcon, StatusLegend, TaskBarsChart },
    // The builds counted and the parameter shown are in the address: a
    // reload or a link shows the same view
    mixins: [
        queryState({
            builds: { key: "builds", default: 40, parse: oneOf(COUNTS) },
            paramName: { key: "param", default: "", parse: text },
        }),
    ],
    beforeRouteUpdate(to) {
        this.readQuery(to.query);
    },
    props: {
        name: {
            type: String,
            required: true,
        },
    },
    data() {
        return {
            counts: COUNTS,
            builds: 40,
            data: null,
            loading: false,
            paramName: "",
            subscription: "build:update:",
        };
    },
    computed: {
        ...vuex.mapState(["ws"]),
        ...vuex.mapGetters(["canAny"]),
        tiles() {
            const d = this.data;
            return [
                {
                    key: "success",
                    label: "Success rate",
                    value: formatRate(d.totals.successRate),
                    sub: `${d.totals.failed + d.totals.timedOut} of ${d.totals.builds} failed or timed out`,
                },
                {
                    key: "flaky",
                    label: "Flaky failures",
                    value: d.flakyChecked ? `${d.flaky} of ${d.flakyChecked}` : "—",
                    sub: "failed, then passed with the same parameters",
                },
                { key: "fix", label: "Time to fix", ...this.timeToFix },
                {
                    key: "duration",
                    label: "Median duration",
                    value: d.duration.count ? formatDuration(d.duration.p50) : "—",
                    sub: d.duration.count ? `p95 ${formatDuration(d.duration.p95)} · successful builds` : "no successful builds",
                    spark: d.duration.count > 1 ? d.builds.map((b) => (b.status === "finished" && b.duration > 0 ? b.duration : null)) : null,
                },
                { key: "disk", label: "Disk", ...this.disk },
            ];
        },
        // What all the job's builds in the history keep on disk
        disk() {
            const disk = this.data.disk;
            if (!disk?.builds) {
                return { value: "—", sub: "measured as builds end" };
            }
            const parts = [
                ["artifacts", disk.artifacts],
                ["logs", disk.logs],
                ["workspaces", disk.workspace],
            ]
                .filter(([, size]) => size > 0)
                .map(([what, size]) => `${what} ${humanFileSize(size)}`);
            const builds = `${disk.builds} ${disk.builds === 1 ? "build" : "builds"}`;
            const pending = disk.unmeasured ? `, ${disk.unmeasured} not measured yet` : "";
            return {
                value: humanFileSize(disk.logs + disk.artifacts + disk.workspace),
                sub: `${parts.join(" · ") || "empty"} · ${builds}${pending}`,
            };
        },
        timeToFix() {
            const d = this.data;
            const fixes = d.timeToFix.count;
            const since = d.failing ? `since #${d.failing.first.id}, ${ago(d.failing.first.startedAt)}` : "";
            if (fixes) {
                const median = `median of ${fixes} ${fixes === 1 ? "fix" : "fixes"}, from a failure to the next success`;
                return { value: formatDuration(d.timeToFix.p50), sub: d.failing ? `${median}; still failing ${since}` : median };
            }
            if (d.failing) {
                return { value: "Still failing", sub: since };
            }
            return { value: "—", sub: "No failures in these builds" };
        },
        series() {
            const series = {};
            (this.data?.tasks || []).forEach((task, i) => {
                series[task.name] = i < TASK_SERIES ? `series-${i + 1}` : "series-other";
            });
            return series;
        },
        taskLegend() {
            const items = this.data.tasks.slice(0, TASK_SERIES).map((task) => ({ name: task.name, cls: this.series[task.name] }));
            if (this.data.tasks.length > TASK_SERIES) {
                items.push({ name: "other tasks", cls: "series-other" });
            }
            if (this.data.builds.some((b) => b.tasks.some((t) => t.kind !== "main" && t.duration > 0))) {
                items.push({ name: "on_* and finally tasks", cls: "series-hooks" });
            }
            return items;
        },
        failedBuilds() {
            return this.data.totals.failed + this.data.totals.timedOut;
        },
        stoppedItems() {
            return this.data.stoppedAt.map((item) => ({
                key: item.task,
                label: item.task,
                value: item.builds,
                text: `${item.builds} of ${this.failedBuilds}`,
            }));
        },
        shownParamData() {
            return this.data.params.find((p) => p.name === this.paramName) || this.data.params[0];
        },
        // The select shows the parameter the table shows, the first until
        // the user picks one
        shownParam: {
            get() {
                return this.shownParamData?.name || "";
            },
            set(name) {
                this.paramName = name === this.data.params[0]?.name ? "" : name;
            },
        },
    },
    watch: {
        name() {
            this.data = null;
            this.setPage();
            this.fetch();
        },
        "ws.reconnects"() {
            this.fetch();
        },
    },
    created() {
        this.refresh = debounce(() => this.fetch(), 3000, { maxWait: 15000 });
    },
    mounted() {
        this.setPage();
        this.fetch();
        // After the first fetch, which already has the address's count
        this.$watch("builds", () => this.fetch());
        // Counted, since the notifications and the feed use the same topic; a
        // new connection subscribes again by itself
        this.$store.commit("SUBSCRIBE_TOPIC", this.subscription);
        this.emitter.on(this.subscription, this.onBuildUpdate);
    },
    unmounted() {
        this.refresh.cancel();
        this.emitter.off(this.subscription, this.onBuildUpdate);
        this.$store.commit("UNSUBSCRIBE_TOPIC", this.subscription);
    },
    methods: {
        ago,
        formatDuration,
        formatRate,
        setPage() {
            this.$store.commit("SET_CURRENT_PAGE", `Insights: ${this.name}`);
        },
        fetch() {
            this.loading = true;
            const asked = `${this.name}/${this.builds}`;
            this.asked = asked;
            axios
                .get(`/api/job/${encodeURIComponent(this.name)}/insights`, { params: { builds: this.builds } })
                .then((response) => {
                    if (this.asked === asked) {
                        this.data = response.data;
                    }
                })
                .catch(() => {})
                .finally(() => {
                    if (this.asked === asked) {
                        this.loading = false;
                    }
                });
        },
        onBuildUpdate(build) {
            if (build.name === this.name && FINAL.has(build.status) && build.duration > 0) {
                this.refresh();
            }
        },
        seriesOf(name) {
            return this.series[name] || "series-other";
        },
    },
};
</script>

<style scoped>
.failing {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border: 1px solid color-mix(in srgb, var(--error) 35%, transparent);
    border-radius: var(--radius-container);
    background: color-mix(in srgb, var(--error) 8%, var(--surface-container-low));
}

.task-name {
    white-space: nowrap;
}

.legend-swatch {
    display: inline-block;
    inline-size: 0.7rem;
    block-size: 0.7rem;
    border-radius: 0.2rem;
    margin-inline-end: 0.5rem;
    vertical-align: -0.05rem;
}

.failed {
    color: var(--error);
    font-weight: 600;
}

.param-value {
    max-inline-size: 16rem;
    overflow-wrap: anywhere;
}

.param-pick {
    flex: 0 1 14rem;
}

.param-pick .select {
    inline-size: 100%;
}
</style>
