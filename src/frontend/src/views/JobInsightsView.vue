<template>
    <div
        class="analytics-page insights-page"
        :class="{ stale: loading && data }"
    >
        <div class="tabs left-align">
            <router-link
                :to="{ name: 'jobEdit', params: { name } }"
                data-cy="job-file-tab"
            >
                <i>description</i>
                <span>{{ canAny("write") ? "Edit" : "View" }}</span>
            </router-link>
            <a
                class="active"
                data-cy="job-insights-tab"
            >
                <i>insights</i>
                <span>Insights</span>
            </a>
        </div>

        <nav class="wrap insight-filters">
            <nav class="group connected">
                <button
                    v-for="(count, i) in counts"
                    :key="count"
                    :class="{
                        active: builds === count,
                        'left-round': i === 0,
                        'right-round': i === counts.length - 1,
                        'no-round': i > 0 && i < counts.length - 1,
                    }"
                    :data-cy="`builds-${count}`"
                    @click.prevent="builds = count"
                >
                    Last {{ count }}
                </button>
            </nav>
            <small
                v-if="data"
                class="muted"
                data-cy="in-history"
            >
                {{ data.inHistory }} {{ data.inHistory === 1 ? "build" : "builds" }} of {{ name }} in the history, which keeps the last builds of all jobs
                (Settings)
            </small>
            <div
                v-if="loading && data"
                class="reload-bar"
                role="progressbar"
                aria-label="Loading insights"
                data-cy="insights-reloading"
            ></div>
        </nav>

        <AnalyticsLoading
            v-if="!data"
            what="insights"
            :failed="failed"
            @retry="fetch"
        />

        <template v-if="data && data.builds.length">
            <article
                v-if="data.failing"
                class="border no-elevate padding row failing"
                data-cy="insights-failing"
            >
                <BuildStatus :status="data.failing.last.status" />
                <div class="max">
                    Failing since #{{ data.failing.first.id }}, {{ ago(data.failing.first.startedAt) }}: {{ data.failing.builds }}
                    {{ data.failing.builds === 1 ? "build" : "builds in a row"
                    }}<span v-if="data.failing.last.failedTask"
                        >, the last stopped at <b>{{ data.failing.last.failedTask }}</b></span
                    >.
                </div>
                <router-link
                    :to="{ name: 'build', params: { id: data.failing.last.id } }"
                    class="button border small"
                    >Open build</router-link
                >
            </article>

            <div class="tiles">
                <StatTile
                    v-for="tile in tiles"
                    :key="tile.key"
                    v-bind="tile"
                    class="no-margin"
                    :data-cy="`insight-${tile.key}`"
                />
            </div>

            <article class="border no-elevate padding chart-card">
                <h6 class="small no-margin">Duration of each build, by task</h6>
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
                <StatusLegend />
                <p class="chart-note">Oldest on the left. The mark under a bar is the build's result. Click a bar to open the build.</p>
            </article>

            <article
                class="border no-elevate padding"
                data-cy="tasks-table"
            >
                <h6 class="small no-margin">Tasks</h6>
                <div class="table-scroll">
                    <table class="small-text">
                        <thead>
                            <tr>
                                <th>Task</th>
                                <th class="right-align">Runs</th>
                                <th class="right-align">Failed</th>
                                <th class="right-align">Skipped</th>
                                <th class="right-align">Median</th>
                                <th class="right-align">p95</th>
                                <th
                                    class="right-align"
                                    title="Median of the last 10 finished runs against the runs before; needs 15"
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
                                <td class="nowrap">
                                    <span
                                        class="legend-swatch"
                                        :class="seriesOf(task.name)"
                                    ></span
                                    >{{ task.name }}
                                </td>
                                <td class="right-align">{{ task.runs }}</td>
                                <td
                                    class="right-align"
                                    :class="{ muted: task.failed === 0, failed: task.failed > 0 }"
                                    data-cy="task-failed"
                                >
                                    {{ task.failed }}
                                </td>
                                <td
                                    class="right-align"
                                    :class="{ muted: task.skipped === 0 }"
                                >
                                    {{ task.skipped }}
                                </td>
                                <td class="right-align">{{ task.duration.count ? formatDuration(task.duration.p50) : "—" }}</td>
                                <td class="right-align">{{ task.duration.count ? formatDuration(task.duration.p95) : "—" }}</td>
                                <td
                                    class="right-align"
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
                                        title="Needs 15 finished runs"
                                        >—</span
                                    >
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </article>

            <div class="grid">
                <article
                    class="border no-elevate padding s12 l6"
                    data-cy="stopped-at"
                >
                    <h6 class="small no-margin">Where failed builds stopped</h6>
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
                    class="border no-elevate padding s12 l6"
                    data-cy="params"
                >
                    <h6 class="small no-margin">Success by parameter</h6>
                    <template v-if="data.params.length">
                        <div
                            v-if="data.params.length > 1"
                            class="field label suffix border small round"
                        >
                            <select
                                v-model="shownParam"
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
                            <label>Parameter</label>
                            <i>arrow_drop_down</i>
                        </div>
                        <table class="small-text">
                            <thead>
                                <tr>
                                    <th>{{ shownParamData.name }}</th>
                                    <th class="right-align">Builds</th>
                                    <th class="right-align">Success</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                    v-for="value in shownParamData.values"
                                    :key="value.value"
                                >
                                    <td class="ellipsis param-value">
                                        <code>{{ value.value || "(empty)" }}</code>
                                    </td>
                                    <td class="right-align">{{ value.builds }}</td>
                                    <td class="right-align">{{ formatRate(value.successRate) }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </template>
                    <p
                        v-else
                        class="chart-note"
                    >
                        No parameter had more than one value in these builds.
                    </p>
                </article>
            </div>
        </template>

        <article
            v-else-if="data"
            class="border no-elevate medium-height middle-align center-align"
            data-cy="insights-empty"
        >
            <div class="center-align">
                <i class="extra">insights</i>
                <h5>No builds of {{ name }} in the history</h5>
                <p class="muted">Insights appear once a build of this job has ended.</p>
            </div>
        </article>
    </div>
</template>

<script>
import "@/assets/charts.css";
import { STATUSES, ago, formatDuration, formatRate } from "@/analytics";
import BuildStatus from "@/components/BuildStatus.vue";
import AnalyticsLoading from "@/components/charts/AnalyticsLoading.vue";
import BarList from "@/components/charts/BarList.vue";
import DeltaChip from "@/components/charts/DeltaChip.vue";
import StatTile from "@/components/charts/StatTile.vue";
import StatusLegend from "@/components/charts/StatusLegend.vue";
import TaskBarsChart from "@/components/charts/TaskBarsChart.vue";
import { oneOf, queryState, text } from "@/queryState";
import axios from "axios";
import debounce from "lodash/debounce";
import vuex from "vuex";

const COUNTS = [20, 40, 100];
// Main tasks with a colour of their own; the others share one
const TASK_SERIES = 5;
const FINAL = new Set(STATUSES.map((s) => s.status));

export default {
    components: { AnalyticsLoading, BarList, BuildStatus, DeltaChip, StatTile, StatusLegend, TaskBarsChart },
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
            // Whether the last answer failed, shown while there is no data
            failed: false,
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
                    // Each finished build's duration, oldest first
                    spark: d.duration.count > 1 ? d.builds.map((b) => (b.status === "finished" && b.duration > 0 ? b.duration : null)) : null,
                },
            ];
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
        "ws.connected"(connected) {
            if (connected) {
                this.subscribe();
            }
        },
        "ws.reconnects"() {
            this.fetch(true);
        },
    },
    created() {
        this.refresh = debounce(() => this.fetch(true), 3000, { maxWait: 15000 });
    },
    mounted() {
        this.setPage();
        this.fetch();
        // After the first fetch, which already has the address's count
        this.$watch("builds", () => this.fetch());
        this.subscribe();
        this.emitter.on(this.subscription, this.onBuildUpdate);
    },
    unmounted() {
        this.refresh.cancel();
        this.emitter.off(this.subscription, this.onBuildUpdate);
        this.$store.commit("WS_SEND", { type: "in:unsubscribe", data: { to: [this.subscription] } });
    },
    methods: {
        ago,
        formatDuration,
        formatRate,
        setPage() {
            this.$store.commit("SET_CURRENT_PAGE", `Insights: ${this.name}`);
        },
        // fetch asks for the job's insights. quiet, for builds that ended
        // and reconnections, doesn't dim the page while it waits
        fetch(quiet = false) {
            if (!quiet) {
                this.loading = true;
            }
            this.failed = false;
            const asked = `${this.name}/${this.builds}`;
            this.asked = asked;
            axios
                .get(`/api/job/${encodeURIComponent(this.name)}/insights`, { params: { builds: this.builds } })
                .then((response) => {
                    if (this.asked === asked) {
                        this.data = response.data;
                    }
                })
                .catch(() => {
                    if (this.asked === asked) {
                        this.failed = true;
                    }
                })
                .finally(() => {
                    if (this.asked === asked) {
                        this.loading = false;
                    }
                });
        },
        subscribe() {
            this.$store.commit("WS_SEND", { type: "in:subscribe", data: { to: [this.subscription] } });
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
.insight-filters {
    gap: 0.75rem;
    align-items: center;
    margin: 1rem 0 0;
}
.insight-filters small {
    flex: 1 1 14rem;
    min-width: 0;
    white-space: normal;
}
/* Tinted, since it is the first thing to act on */
.failing {
    gap: 0.75rem;
    align-items: center;
    border-color: color-mix(in srgb, var(--error) 45%, var(--outline-variant));
    background: color-mix(in srgb, var(--error) 8%, var(--surface-container-low));
}
.failed {
    color: var(--error);
    font-weight: 600;
}
.legend-swatch {
    display: inline-block;
    width: 0.7rem;
    height: 0.7rem;
    border-radius: 0.2rem;
    margin-right: 0.4rem;
    vertical-align: -0.05rem;
}
.table-scroll {
    overflow-x: auto;
}
.nowrap {
    white-space: nowrap;
}
.muted {
    color: var(--on-surface-variant);
}
.ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.param-value {
    max-width: 16rem;
}
.insights-page > .grid {
    margin: 1rem 0 0;
}
</style>
