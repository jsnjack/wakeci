<template>
    <div
        class="analytics-page"
        :class="{ stale: loading && data }"
    >
        <AnalyticsTabs />

        <nav
            class="wrap analytics-filters"
            data-cy="analytics-filters"
        >
            <nav class="group connected">
                <button
                    v-for="(range, i) in ranges"
                    :key="range"
                    :class="{
                        active: days === range,
                        'left-round': i === 0,
                        'right-round': i === ranges.length - 1,
                        'no-round': i > 0 && i < ranges.length - 1,
                    }"
                    :data-cy="`range-${range}`"
                    @click.prevent="days = range"
                >
                    {{ range }} days
                </button>
            </nav>
            <SearchSelect
                v-model="job"
                :options="jobOptions"
                label="Job"
                class="filter-select"
                data-cy="job-filter"
            />
            <SearchSelect
                v-model="trigger"
                :options="triggerOptions"
                label="Started by"
                class="filter-select"
                data-cy="trigger-filter"
            />
            <label
                class="switch"
                title="Also count the builds of jobs whose file is gone. Their stats stay for 400 days."
            >
                <input
                    v-model="deleted"
                    type="checkbox"
                    data-cy="deleted-jobs"
                />
                <span>Deleted jobs</span>
            </label>
            <div class="max"></div>
            <small
                v-if="data"
                class="muted"
                data-cy="analytics-range"
            >
                {{ rangeText }}
            </small>
            <div
                v-if="loading && data"
                class="reload-bar"
                role="progressbar"
                aria-label="Loading analytics"
                data-cy="analytics-reloading"
            ></div>
        </nav>

        <AnalyticsLoading
            v-if="!data"
            what="analytics"
            :failed="failed"
            @retry="fetch"
        />

        <article
            v-if="data && startsLate"
            class="border no-elevate small-padding muted"
            data-cy="analytics-since"
        >
            <i>info</i> wakeci keeps analytics since {{ sinceText }}, so the days before have no builds.
        </article>

        <template v-if="data && data.totals.builds > 0">
            <section class="section no-margin">
                <div class="tiles">
                    <StatTile
                        v-for="tile in tiles"
                        :key="tile.key"
                        v-bind="tile"
                        class="no-margin"
                        :data-cy="`tile-${tile.key}`"
                    />
                </div>
                <article class="border no-elevate padding no-margin card">
                    <div class="card-head">
                        <h6 class="small no-margin">Builds per day, by result</h6>
                        <StatusLegend />
                    </div>
                    <StatusBarsChart :days="data.byDay" />
                </article>
            </section>

            <section class="section no-margin">
                <h2 class="section-title">Reliability</h2>
                <article class="border no-elevate padding no-margin card">
                    <h6 class="small no-margin">Success rate, 7-day rolling</h6>
                    <LineChart
                        :points="ratePoints"
                        :min="rateMin"
                        :max="1"
                        :format="(v) => formatRate(v)"
                        label="Success rate per day, over the 7 days up to it"
                    />
                    <p class="chart-note no-margin">Share of builds that succeeded. Aborted builds don't count.</p>
                </article>
            </section>

            <section
                ref="speed"
                class="section no-margin"
            >
                <h2 class="section-title">Speed</h2>
                <article
                    class="border no-elevate padding no-margin card"
                    data-cy="duration-card"
                >
                    <div class="card-head title-pick">
                        <h6 class="small no-margin">
                            Duration and queue wait of
                            <span
                                v-if="job || data.jobs.length < 2"
                                class="chart-job"
                                >{{ chartTarget }}</span
                            >
                        </h6>
                        <SearchSelect
                            v-if="!job && data.jobs.length > 1"
                            :model-value="chartTarget"
                            :options="chartOptions"
                            aria-label="Job the charts show"
                            class="chart-select"
                            data-cy="duration-job"
                            @update:model-value="chartJob = $event"
                        />
                    </div>
                    <div class="pair">
                        <div class="chart-column">
                            <div class="chart-title">Duration, 7-day rolling</div>
                            <!-- The days of the job picked here come in a request of their own -->
                            <LineChart
                                v-if="chartDays"
                                :points="durationPoints"
                                :max="durationMax"
                                :format="axisDuration"
                                label="Median and 95th percentile of build duration"
                            />
                            <div
                                v-else
                                class="chart-loading middle-align center-align"
                            >
                                <progress class="circle small"></progress>
                            </div>
                            <p class="chart-note no-margin">Successful builds only.</p>
                        </div>
                        <div
                            class="chart-column"
                            data-cy="wait-chart"
                        >
                            <div class="chart-title">
                                Queue wait, 7-day rolling
                                <span
                                    v-if="chartConcurrency"
                                    class="muted"
                                    title="At most this many builds of the job run at once (concurrency in the job file)"
                                    data-cy="chart-concurrency"
                                    >· concurrency: {{ chartConcurrency }}</span
                                >
                            </div>
                            <template v-if="chartDays && chartHasWaits">
                                <LineChart
                                    :points="waitPoints"
                                    :max="waitMax"
                                    :format="axisDuration"
                                    label="Median and 95th percentile of the time builds waited for a slot"
                                />
                                <p class="chart-note no-margin">From queued until a slot was free. A rising 95th percentile means builds wait for a slot.</p>
                            </template>
                            <div
                                v-else-if="!chartDays"
                                class="chart-loading middle-align center-align"
                            >
                                <progress class="circle small"></progress>
                            </div>
                            <p
                                v-else
                                class="chart-note no-margin"
                            >
                                No queue times for these builds: wakeci started recording them in mid-November 2026.
                            </p>
                        </div>
                    </div>
                    <BandLegend />
                </article>
            </section>

            <section class="section no-margin">
                <div class="section-head">
                    <h2 class="section-title">Jobs</h2>
                    <div
                        v-if="data.jobs.length > 1"
                        class="field small prefix border round no-margin jobs-search"
                    >
                        <i>search</i>
                        <input
                            v-model="jobSearch"
                            type="search"
                            aria-label="Filter jobs"
                            placeholder="Filter jobs"
                            data-cy="jobs-table-search"
                        />
                    </div>
                </div>
                <article
                    class="border no-elevate padding no-margin card"
                    data-cy="jobs-table"
                >
                    <div class="table-scroll">
                        <table class="small-text jobs-table">
                            <thead>
                                <tr>
                                    <th
                                        v-for="column in columns"
                                        :key="column.key"
                                        :class="{ 'right-align': column.numeric, sortable: column.sort, pinned: column.key === 'name' }"
                                        :title="column.tip || null"
                                        :aria-sort="sortKey === column.key ? (sortAsc ? 'ascending' : 'descending') : null"
                                        :tabindex="column.sort ? 0 : null"
                                        @click="column.sort && sortBy(column.key)"
                                        @keydown.enter="column.sort && sortBy(column.key)"
                                    >
                                        {{ column.label }}
                                        <i
                                            v-if="sortKey === column.key"
                                            class="tiny"
                                            aria-hidden="true"
                                            >{{ sortAsc ? "arrow_upward" : "arrow_downward" }}</i
                                        >
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr
                                    v-for="row in visibleJobs"
                                    :key="row.name"
                                    :data-cy="`job-row-${row.name}`"
                                >
                                    <td class="pinned name-cell">
                                        <router-link
                                            :to="insightsLink(row.name)"
                                            class="link"
                                            >{{ row.name }}</router-link
                                        >
                                        <span
                                            v-if="row.exists === false"
                                            class="badge"
                                            title="The job file is gone; its stats stay for 400 days"
                                            data-cy="job-deleted"
                                            >deleted</span
                                        >
                                    </td>
                                    <td><OutcomeStrip :builds="row.recent" /></td>
                                    <td
                                        class="right-align nowrap"
                                        data-cy="job-success"
                                    >
                                        <span
                                            class="rate"
                                            :class="rateTone(row.successRate)"
                                            :data-cy-tone="rateTone(row.successRate) || null"
                                            >{{ formatRate(row.successRate) }}</span
                                        >
                                    </td>
                                    <td class="right-align nowrap">{{ row.builds.toLocaleString() }}</td>
                                    <td
                                        class="right-align nowrap"
                                        data-cy="job-duration"
                                    >
                                        <div>{{ row.duration.count ? formatDuration(row.duration.p50) : "—" }}</div>
                                        <div
                                            v-if="row.duration.count"
                                            class="cell-meta"
                                        >
                                            p95 {{ formatDuration(row.duration.p95) }}
                                        </div>
                                    </td>
                                    <td>
                                        <button
                                            v-if="hasTrend(row)"
                                            type="button"
                                            class="trend"
                                            :title="trendTip(row)"
                                            :aria-label="`Show ${row.name} in the duration and queue wait charts`"
                                            data-cy="job-trend"
                                            @click="showInCharts(row.name)"
                                        >
                                            <SparkLine
                                                :values="trendValues(row)"
                                                :upper="trendUpper(row)"
                                                :width="88"
                                                :height="26"
                                            />
                                        </button>
                                        <span
                                            v-else
                                            class="muted"
                                            >—</span
                                        >
                                    </td>
                                    <td
                                        class="right-align nowrap"
                                        data-cy="job-change"
                                    >
                                        <DeltaChip
                                            v-if="durationChange(row) !== null"
                                            :change="durationChange(row)"
                                            :tip="changeTip(row)"
                                        />
                                        <span
                                            v-else
                                            class="muted"
                                            :title="`Needs ${MIN_COMPARED} successful builds in these days and in the ${days} before`"
                                            >—</span
                                        >
                                    </td>
                                    <td
                                        class="right-align nowrap"
                                        data-cy="job-wait"
                                    >
                                        <button
                                            v-if="row.wait.count"
                                            type="button"
                                            class="cell-link no-wave"
                                            :title="`Show ${row.name}'s queue wait and concurrency in the charts above`"
                                            data-cy="job-wait-open"
                                            @click="showInCharts(row.name)"
                                        >
                                            {{ formatDuration(row.wait.p95) }}
                                        </button>
                                        <span
                                            v-else
                                            class="muted"
                                            >—</span
                                        >
                                    </td>
                                    <td
                                        class="right-align nowrap"
                                        :title="`${formatShare(row.buildTime, totalBuildTime, true)} of all jobs' ${formatDuration(totalBuildTime)}`"
                                        data-cy="job-build-time"
                                    >
                                        {{ formatDuration(row.buildTime) }}
                                        <span class="share-bar"><span :style="{ width: barWidth(row.buildTime, totalBuildTime) }"></span></span>
                                    </td>
                                    <td class="nowrap muted">{{ ago(lastStarted(row)) }}</td>
                                </tr>
                                <tr v-if="shownJobs.length === 0">
                                    <td
                                        :colspan="columns.length"
                                        class="muted"
                                        data-cy="jobs-table-none"
                                    >
                                        No job matches "{{ jobSearch.trim() }}"
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <nav
                        v-if="visibleJobs.length < shownJobs.length"
                        class="no-margin"
                    >
                        <button
                            type="button"
                            class="border small-round"
                            data-cy="jobs-show-all"
                            @click="allJobs = true"
                        >
                            <i>expand_more</i>
                            <span>Show all {{ shownJobs.length }} jobs</span>
                        </button>
                    </nav>
                    <StatusLegend />
                    <p class="chart-note no-margin">
                        Last builds: a short bar finished, a full one failed or timed out; click one to open it. Trend: the median duration over these days,
                        with the 95th percentile as a band; click it to see the job in the charts above. Change: the median against the {{ days }} days before.
                        Wait: the 95th percentile of the queue wait; click it to see the job's wait and concurrency in the charts above. Build time: the job's
                        share of all jobs.
                    </p>
                </article>
            </section>

            <section class="section no-margin">
                <h2 class="section-title">Activity</h2>
                <div
                    class="activity"
                    :class="{ 'with-people': hasPeople }"
                >
                    <article class="border no-elevate padding no-margin card">
                        <h6 class="small no-margin">When builds start (server time)</h6>
                        <StartsHeatmap :starts="data.starts" />
                    </article>
                    <article
                        class="border no-elevate padding no-margin card"
                        data-cy="triggers"
                    >
                        <h6 class="small no-margin">Who starts builds</h6>
                        <BarList
                            :items="triggerItems"
                            :max="data.totals.builds"
                        />
                        <p
                            v-if="!data.showsPeople"
                            class="chart-note no-margin"
                        >
                            Only those who can edit jobs see which people and API keys start builds.
                        </p>
                    </article>
                    <article
                        v-if="hasPeople"
                        class="border no-elevate padding no-margin card people"
                        data-cy="people"
                    >
                        <h6 class="small no-margin">People and API keys</h6>
                        <BarList
                            :items="peopleItems"
                            :limit="PEOPLE_SHOWN"
                        />
                    </article>
                </div>
            </section>
        </template>

        <article
            v-else-if="data"
            class="border no-elevate medium-height middle-align center-align"
            data-cy="analytics-empty"
        >
            <div class="center-align">
                <i class="extra">monitoring</i>
                <h5>No builds in these days</h5>
                <p class="muted">Choose a longer range, or another job or trigger.</p>
            </div>
        </article>
    </div>
</template>

<script>
import "@/assets/charts.css";
import {
    STATUSES,
    TRIGGERS,
    ago,
    axisDuration,
    barWidth,
    dayLabel,
    formatDuration,
    formatRate,
    formatShare,
    isZeroTime,
    niceDurationMax,
    perDay,
    plural,
} from "@/analytics";
import AnalyticsTabs from "@/components/AnalyticsTabs.vue";
import AnalyticsLoading from "@/components/charts/AnalyticsLoading.vue";
import BandLegend from "@/components/charts/BandLegend.vue";
import BarList from "@/components/charts/BarList.vue";
import DeltaChip from "@/components/charts/DeltaChip.vue";
import LineChart from "@/components/charts/LineChart.vue";
import OutcomeStrip from "@/components/charts/OutcomeStrip.vue";
import SearchSelect from "@/components/SearchSelect.vue";
import SparkLine from "@/components/charts/SparkLine.vue";
import StartsHeatmap from "@/components/charts/StartsHeatmap.vue";
import StatTile from "@/components/charts/StatTile.vue";
import StatusBarsChart from "@/components/charts/StatusBarsChart.vue";
import StatusLegend from "@/components/charts/StatusLegend.vue";
import { flag, flagFormat, oneOf, queryState, sortField, text } from "@/queryState";
import axios from "axios";
import debounce from "lodash/debounce";
import vuex from "vuex";

const RANGES = [7, 30, 90, 365];
const FINAL = new Set(STATUSES.map((s) => s.status));
const PEOPLE_SHOWN = 5;
// How many rows the jobs table shows before "Show all": each row draws a
// hundred elements, so all of a large server's jobs made the page slow to
// appear; the least reliable come first, and a filter shows all it matches
const JOBS_SHOWN = 25;
// How many answers the page keeps, to show at once when the filters go
// back to them while it asks again
const CACHED_ANSWERS = 8;
// How many measures a period needs before the page compares it with the
// period before, so a change isn't that of two builds
const MIN_COMPARED = 5;
// Success rates under these, in whole percents as shown, get an amber or a
// red pill, so the jobs that need attention stand out and the rest stay plain
const RATE_WARN = 90;
const RATE_BAD = 75;
// The icon of who started builds, by the kind of trigger
const PERSON_ICONS = { apikey: "key", sso: "person", password: "person", build: "account_circle" };

const COLUMNS = [
    { key: "name", label: "Job", sort: true },
    { key: "recent", label: "Last builds" },
    {
        key: "successRate",
        label: "Success",
        numeric: true,
        sort: true,
        tip: "Finished builds among finished, failed and timed out ones; amber under 90%, red under 75%",
    },
    { key: "builds", label: "Builds", numeric: true, sort: true },
    { key: "p50", label: "Duration", numeric: true, sort: true, tip: "Median of successful builds, and their 95th percentile" },
    { key: "trend", label: "Trend", tip: "Median duration over these days; click to see the job in the charts" },
    { key: "change", label: "Change", numeric: true, sort: true, tip: "Median duration against the period before" },
    {
        key: "wait",
        label: "Wait",
        numeric: true,
        sort: true,
        tip: "95th percentile of the queue wait; click it to see the job's wait and concurrency in the charts above",
    },
    { key: "buildTime", label: "Build time", numeric: true, sort: true, tip: "Total time the job's builds ran, failed ones included" },
    { key: "last", label: "Last build", sort: true },
];

export default {
    components: {
        AnalyticsLoading,
        AnalyticsTabs,
        BandLegend,
        BarList,
        DeltaChip,
        LineChart,
        OutcomeStrip,
        SearchSelect,
        SparkLine,
        StartsHeatmap,
        StatTile,
        StatusBarsChart,
        StatusLegend,
    },
    // Everything the page shows is in its address: a reload or a link shows
    // the same view
    mixins: [
        queryState({
            days: { key: "days", default: 30, parse: oneOf(RANGES) },
            job: { key: "job", default: "", parse: text },
            trigger: { key: "trigger", default: "", parse: oneOf(Object.keys(TRIGGERS)) },
            deleted: { key: "deleted", default: false, parse: flag, format: flagFormat },
            chartJob: { key: "chart", default: "", parse: text },
            sort: { key: "sort", default: "", parse: sortField(COLUMNS.filter((c) => c.sort).map((c) => c.key)) },
            jobSearch: { key: "search", default: "", parse: text },
        }),
    ],
    beforeRouteUpdate(to) {
        this.readQuery(to.query);
    },
    data() {
        return {
            ranges: RANGES,
            columns: COLUMNS,
            PEOPLE_SHOWN,
            MIN_COMPARED,
            days: 30,
            job: "",
            trigger: "",
            // Whether builds of deleted jobs count
            deleted: false,
            // The job the Speed charts show, if picked, and its days
            chartJob: "",
            chartData: null,
            // The jobs table's order: a column key, "-" before it for
            // descending; empty keeps the API's, least reliable first
            sort: "",
            // Words the jobs table's names must all contain
            jobSearch: "",
            jobNames: [],
            // Whether the jobs table shows more than JOBS_SHOWN rows
            allJobs: false,
            data: null,
            loading: false,
            // Whether the last answer failed, shown while there is no data
            failed: false,
            subscription: "build:update:",
        };
    },
    computed: {
        ...vuex.mapState(["ws"]),
        // What the page asks the API for
        params() {
            const params = { days: this.days };
            if (this.job) {
                params.job = this.job;
            }
            if (this.trigger) {
                params.trigger = this.trigger;
            }
            if (!this.deleted) {
                params.existing = true;
            }
            return params;
        },
        paramsKey() {
            return JSON.stringify(this.params);
        },
        rangeText() {
            return `${dayLabel(this.data.from, true)} – ${dayLabel(this.data.today, true)}`;
        },
        startsLate() {
            return this.data.since && new Date(this.data.since) > new Date(`${this.data.from}T00:00:00`);
        },
        // countedDays are the days of the range that wakeci has build stats
        // of, so the average a day isn't diluted by days before them
        countedDays() {
            if (!this.startsLate) {
                return this.days;
            }
            const since = new Date(this.data.since);
            return this.data.byDay.filter((d) => new Date(`${d.day}T23:59:59.999`) >= since).length || 1;
        },
        sinceText() {
            return new Date(this.data.since).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
        },
        vsPrevious() {
            return `vs the previous ${this.days} days`;
        },
        tiles() {
            const d = this.data;
            const t = d.totals;
            const days = d.byDay;
            let rateDelta = null;
            if (t.successRate !== null && d.previousSuccessRate !== null) {
                rateDelta = {
                    change: t.successRate - d.previousSuccessRate,
                    points: true,
                    higherIsBetter: true,
                    tip: `${formatRate(d.previousSuccessRate, 1)} ${this.vsPrevious}`,
                };
            }
            return [
                {
                    key: "builds",
                    label: "Builds",
                    value: t.builds.toLocaleString(),
                    sub: perDay(t.builds, this.countedDays),
                    spark: days.map((day) => day.finished + day.failed + day.timedOut + day.aborted),
                },
                {
                    key: "success",
                    label: "Success rate",
                    value: formatRate(t.successRate, 1),
                    delta: rateDelta,
                    sub: `of ${plural(t.finished + t.failed + t.timedOut, "build")}, not counting aborted`,
                    spark: days.map((day) => day.successRate),
                    sparkMax: 1,
                },
                {
                    key: "duration",
                    label: "Median duration",
                    value: t.duration.count ? formatDuration(t.duration.p50) : "—",
                    delta: this.percentileDelta(t.duration, d.previousDuration, "p50"),
                    sub: t.duration.count ? `p95 ${formatDuration(t.duration.p95)} · successful builds` : "no successful builds",
                    spark: days.map((day) => (day.duration.count ? day.duration.p50 : null)),
                },
                {
                    key: "wait",
                    label: "Queue wait, p95",
                    value: t.wait.count ? formatDuration(t.wait.p95) : "—",
                    delta: this.percentileDelta(t.wait, d.previousWait, "p95"),
                    sub: t.wait.count ? `95% started within it · median ${formatDuration(t.wait.p50)}` : "not recorded for these builds",
                    spark: days.map((day) => (day.wait.count ? day.wait.p95 : null)),
                },
            ];
        },
        ratePoints() {
            return this.data.byDay.map((d) => ({
                label: dayLabel(d.day),
                value: d.successRate,
                title: `7 days to ${dayLabel(d.day, true)}: ${formatRate(d.successRate, 1)}`,
            }));
        },
        rateMin() {
            const rates = this.data.byDay.map((d) => d.successRate).filter((r) => r !== null);
            if (!rates.length) {
                return 0;
            }
            return Math.max(0, Math.min(0.9, Math.floor((Math.min(...rates) - 0.05) * 10) / 10));
        },
        jobOptions() {
            return [{ value: "", label: "All jobs" }, ...this.jobNames.map((name) => ({ value: name, label: name }))];
        },
        triggerOptions() {
            return [{ value: "", label: "Anyone" }, ...Object.entries(TRIGGERS).map(([value, label]) => ({ value, label }))];
        },
        chartOptions() {
            return this.jobsByBuildTime.map((row) => ({ value: row.name, label: row.name }));
        },
        // The Speed charts show one job, since jobs of seconds and of hours
        // make a median of all of them say little: the job filtered to, the
        // one picked, or the one that runs longest
        jobsByBuildTime() {
            return [...this.data.jobs].sort((a, b) => b.buildTime - a.buildTime);
        },
        // The concurrency of the job the charts show, 0 if it has none
        chartConcurrency() {
            return this.data.jobs.find((j) => j.name === this.chartTarget)?.concurrency || 0;
        },
        chartTarget() {
            if (this.job) {
                return this.job;
            }
            if (this.data.jobs.some((j) => j.name === this.chartJob)) {
                return this.chartJob;
            }
            return this.jobsByBuildTime.length ? this.jobsByBuildTime[0].name : "";
        },
        chartDays() {
            if (this.job) {
                return this.data.byDay;
            }
            // Null until the days of this job and these filters came
            if (!this.chartData || this.chartData.key !== this.chartKey) {
                return null;
            }
            return this.chartData.byDay;
        },
        chartParams() {
            return { ...this.params, job: this.chartTarget };
        },
        chartKey() {
            return JSON.stringify(this.chartParams);
        },
        chartHasWaits() {
            return this.chartDays.some((d) => d.wait.count > 0);
        },
        durationPoints() {
            return this.bandPoints("duration", this.chartDays);
        },
        durationMax() {
            return niceDurationMax(Math.max(1, ...this.chartDays.map((d) => d.duration.p95)));
        },
        waitPoints() {
            return this.bandPoints("wait", this.chartDays);
        },
        waitMax() {
            return niceDurationMax(Math.max(1, ...this.chartDays.map((d) => d.wait.p95)));
        },
        totalBuildTime() {
            return this.data.jobs.reduce((sum, job) => sum + job.buildTime, 0);
        },
        sortKey() {
            return this.sort.replace(/^-/, "");
        },
        sortAsc() {
            return !this.sort.startsWith("-");
        },
        sortedJobs() {
            if (!this.sortKey) {
                return this.data.jobs;
            }
            const value = (job) => {
                switch (this.sortKey) {
                    case "p50":
                        return job.duration.count ? job.duration.p50 : -1;
                    case "change": {
                        const change = this.durationChange(job);
                        return change === null ? -Infinity : change;
                    }
                    case "wait":
                        return job.wait.count ? job.wait.p95 : -1;
                    case "last":
                        return this.lastStarted(job);
                    case "successRate":
                        return job.successRate === null ? 2 : job.successRate;
                    default:
                        return job[this.sortKey];
                }
            };
            const sorted = [...this.data.jobs].sort((a, b) => {
                const x = value(a);
                const y = value(b);
                return typeof x === "string" ? x.localeCompare(y) : x - y;
            });
            return this.sortAsc ? sorted : sorted.reverse();
        },
        // The build time shares stay those of all jobs
        shownJobs() {
            const words = this.jobSearch.toLowerCase().split(/\s+/).filter(Boolean);
            return this.sortedJobs.filter((job) => words.every((word) => job.name.toLowerCase().includes(word)));
        },
        visibleJobs() {
            return this.allJobs || this.jobSearch.trim() !== "" ? this.shownJobs : this.shownJobs.slice(0, JOBS_SHOWN);
        },
        triggerItems() {
            return this.data.triggers.map((item) => ({
                key: item.kind,
                label: TRIGGERS[item.kind] || item.kind,
                value: item.builds,
                text: item.builds.toLocaleString(),
                share: formatShare(item.builds, this.data.totals.builds),
            }));
        },
        // The ten who start most builds, the rest on request. A key shows
        // its whole name, and its ID and creator under it: names often
        // share a long start, such as CI_WAKE_KEY_, so cutting them to one
        // line hid the part that told them apart
        hasPeople() {
            return this.data.showsPeople && this.data.people.length > 0;
        },
        peopleItems() {
            return this.data.people.map((person) => {
                const isKey = person.kind === "apikey";
                const label = isKey ? person.keyName || "Revoked key" : person.user;
                const meta = isKey ? [`key ${person.apiKey}`, person.user && `created by ${person.user}`].filter(Boolean).join(" · ") : "";
                return {
                    key: `${person.kind}\n${person.user}\n${person.apiKey}`,
                    icon: PERSON_ICONS[person.kind] || "person",
                    label,
                    meta,
                    value: person.builds,
                    text: person.builds.toLocaleString(),
                    tip: `${label}${meta ? ` (${meta})` : ""}: ${plural(person.builds, "build")}`,
                    cy: "trigger-person",
                };
            });
        },
    },
    watch: {
        "ws.connected"(connected) {
            if (connected) {
                this.subscribe();
            }
        },
        // Jobs the user may now read, and builds that ended while
        // disconnected; earlier answers may show jobs they no longer may
        "ws.reconnects"() {
            this.answers.clear();
            this.fetch(true);
        },
    },
    created() {
        // Builds end in bursts; one fetch covers them
        this.refresh = debounce(() => this.fetch(true), 3000, { maxWait: 15000 });
        // Answers by paramsKey, oldest first; not reactive, and gone with
        // the page, so another login never sees them
        this.answers = new Map();
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", "Analytics");
        this.fetch();
        this.fetchJobs();
        // After the first fetch, which already has the address's filters
        this.$watch("paramsKey", () => this.fetch());
        this.$watch("chartJob", () => this.fetchChart());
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
        barWidth,
        formatShare,
        axisDuration,
        formatDuration,
        formatRate,
        // fetch asks for the analytics of the filters. quiet, for builds that
        // ended and reconnections, doesn't dim the page while it waits
        fetch(quiet = false) {
            if (!quiet) {
                this.loading = true;
            }
            this.failed = false;
            const asked = this.paramsKey;
            this.asked = asked;
            // Filters the page had before show at once, dimmed until the
            // new answer comes
            const earlier = this.answers.get(asked);
            if (earlier && this.data !== earlier) {
                this.data = earlier;
                this.fetchChart();
            }
            axios
                .get("/api/analytics/", { params: this.params })
                .then((response) => {
                    this.answers.delete(asked);
                    this.answers.set(asked, response.data);
                    if (this.answers.size > CACHED_ANSWERS) {
                        this.answers.delete(this.answers.keys().next().value);
                    }
                    // An answer to an older choice of filters is dropped
                    if (this.asked === asked) {
                        this.data = response.data;
                        this.fetchChart();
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
        // fetchChart reads the days of the job the Speed charts show, unless
        // the page is filtered to a job already
        fetchChart() {
            if (this.job || !this.data || !this.chartTarget) {
                return;
            }
            const key = this.chartKey;
            axios
                .get("/api/analytics/", { params: this.chartParams })
                .then((response) => {
                    // An answer for other choices is dropped
                    if (key === this.chartKey) {
                        this.chartData = { key, byDay: response.data.byDay };
                    }
                })
                .catch(() => {});
        },
        subscribe() {
            this.$store.commit("WS_SEND", { type: "in:subscribe", data: { to: [this.subscription] } });
        },
        fetchJobs() {
            axios
                .get("/api/jobs/")
                .then((response) => {
                    this.jobNames = (response.data || []).map((job) => job.name).sort();
                })
                .catch(() => {});
        },
        onBuildUpdate(build) {
            // A build counts once it ended; its duration is set then
            if (FINAL.has(build.status) && build.duration > 0) {
                this.refresh();
            }
        },
        bandPoints(key, days) {
            return days.map((d) => {
                const p = d[key];
                return {
                    label: dayLabel(d.day),
                    value: p.count ? p.p50 : null,
                    upper: p.count ? p.p95 : null,
                    title: p.count
                        ? `7 days to ${dayLabel(d.day, true)}: median ${formatDuration(p.p50)}, p95 ${formatDuration(p.p95)} (${plural(p.count, "build")})`
                        : `7 days to ${dayLabel(d.day, true)}: no builds`,
                };
            });
        },
        // relativeChange compares a percentile with the period before's, if
        // both have enough measures
        relativeChange(now, before, key) {
            if (!now?.count || !before?.count || now.count < MIN_COMPARED || before.count < MIN_COMPARED || !before[key]) {
                return null;
            }
            return (now[key] - before[key]) / before[key];
        },
        percentileDelta(now, before, key) {
            const change = this.relativeChange(now, before, key);
            if (change === null) {
                return null;
            }
            return { change, tip: `${formatDuration(before[key])} ${this.vsPrevious}` };
        },
        durationChange(job) {
            return this.relativeChange(job.duration, job.previousDuration, "p50");
        },
        changeTip(job) {
            return `Median ${formatDuration(job.duration.p50)}, ${formatDuration(job.previousDuration.p50)} in the ${this.days} days before`;
        },
        hasTrend(job) {
            return (job.trend || []).filter((p) => p.duration.count).length > 1;
        },
        trendValues(job) {
            return job.trend.map((p) => (p.duration.count ? p.duration.p50 : null));
        },
        trendUpper(job) {
            return job.trend.map((p) => (p.duration.count ? p.duration.p95 : null));
        },
        trendTip(job) {
            const points = job.trend.filter((p) => p.duration.count);
            const first = points[0];
            const last = points[points.length - 1];
            return `Median ${formatDuration(first.duration.p50)} on ${dayLabel(first.day)}, ${formatDuration(last.duration.p50)} on ${dayLabel(last.day)}. Click to see it in the charts.`;
        },
        showInCharts(name) {
            if (!this.job) {
                this.chartJob = name;
            }
            this.$refs.speed?.scrollIntoView({ behavior: "smooth", block: "start" });
        },
        rateTone(rate) {
            if (rate === null || rate === undefined) {
                return "";
            }
            const percent = Math.round(rate * 100);
            if (percent < RATE_BAD) {
                return "bad";
            }
            return percent < RATE_WARN ? "warn" : "";
        },
        lastStarted(job) {
            for (let i = job.recent.length - 1; i >= 0; i--) {
                if (!isZeroTime(job.recent[i].startedAt)) {
                    return job.recent[i].startedAt;
                }
            }
            return "";
        },
        sortBy(key) {
            if (this.sortKey === key) {
                this.sort = this.sortAsc ? `-${key}` : key;
            } else {
                this.sort = key === "name" || key === "successRate" ? key : `-${key}`;
            }
        },
        insightsLink(name) {
            return { name: "jobInsights", params: { name } };
        },
    },
};
</script>
<style scoped>
.analytics-filters {
    gap: 0.75rem;
    align-items: center;
    margin: 0;
}
/* BeerCSS draws the switch to the left of its text, touching it */
.switch > span {
    padding-left: 0.5rem;
}
/* A fixed width, since BeerCSS doesn't let a nav's children shrink; the
   picker cuts a long job name with an ellipsis */
.filter-select {
    width: 14rem;
    max-width: 100%;
}
.chart-job {
    font-weight: 600;
    overflow-wrap: anywhere;
}
.chart-select {
    flex: 0 1 18rem;
    min-width: 10rem;
    max-width: 100%;
}
.chart-column {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
}
.chart-title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--on-surface-variant);
}
.chart-loading {
    block-size: 160px;
}
.jobs-search {
    flex: 0 1 18rem;
    min-width: 10rem;
}
.table-scroll {
    overflow-x: auto;
}
th.sortable {
    cursor: pointer;
    user-select: none;
}
/* The job's name stays in sight while the table scrolls sideways on a
   phone, over the card's own background */
.pinned {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--surface-container-low);
}
/* A name breaks inside a word only if the word alone is wider than the
   cell can be */
.name-cell {
    min-width: 10rem;
    max-width: 18rem;
    overflow-wrap: break-word;
}
.badge {
    display: inline-block;
    margin-left: 0.5rem;
    padding: 0 0.4em;
    border: 1px solid var(--outline-variant);
    border-radius: var(--radius-control);
    color: var(--on-surface-variant);
    font-size: 0.7rem;
    line-height: 1.5;
    vertical-align: 1px;
}
.cell-meta {
    color: var(--on-surface-variant);
    font-size: 0.75rem;
}
/* A plain button around the sparkline, not BeerCSS's filled one */
.trend {
    display: inline-flex;
    block-size: auto;
    min-inline-size: 0;
    margin: 0;
    padding: 2px 4px;
    border: 1px solid transparent;
    border-radius: var(--radius-control);
    background: none;
    box-shadow: none;
    cursor: pointer;
}
/* The wait opens its job in the charts: plain text, underlined to show
   it can be clicked */
.cell-link {
    display: inline;
    block-size: auto;
    min-inline-size: 0;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    box-shadow: none;
    color: inherit;
    font: inherit;
    text-decoration: underline dotted var(--outline);
    text-underline-offset: 3px;
    cursor: pointer;
}
.cell-link:hover {
    color: var(--primary);
    text-decoration-color: currentColor;
}
.trend:hover {
    border-color: var(--outline-variant);
    background: var(--surface-container);
}
/* Under the time, as wide as the cell, so every row's bar starts and ends
   in the same place, under the column's name */
.share-bar {
    display: block;
    width: 100%;
    min-width: 4.5rem;
    height: 4px;
    margin-top: 3px;
    border-radius: 2px;
    background: var(--surface-container-highest);
    overflow: hidden;
}
.share-bar > span {
    display: block;
    height: 100%;
    background: var(--chart-1);
}
.nowrap {
    white-space: nowrap;
}
/* Every rate has the pill's padding, so the plain ones line up with those
   in a pill */
.rate {
    display: inline-block;
    padding: 0 0.45em;
    border-radius: var(--radius-control);
    line-height: 1.6;
    font-variant-numeric: tabular-nums;
}
.rate.warn {
    color: color-mix(in srgb, var(--chart-4) 55%, var(--on-surface));
    background: color-mix(in srgb, var(--chart-4) 18%, transparent);
    font-weight: 500;
}
.rate.bad {
    color: var(--error);
    background: color-mix(in srgb, var(--error) 12%, transparent);
    font-weight: 500;
}
.muted {
    color: var(--on-surface-variant);
}
/* The heatmap and who starts builds on the left, the people and API keys
   beside both, so neither column ends far above the other */
.activity {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(26rem, 100%), 1fr));
    gap: 1rem;
    align-items: start;
}
@media (min-width: 60rem) {
    .activity.with-people {
        grid-template-columns: 1fr 1fr;
    }
    .activity.with-people .people {
        grid-column: 2;
        grid-row: 1 / span 2;
    }
}
/* The picker follows the title instead of the card's far end */
.title-pick > h6 {
    flex: 0 1 auto;
}
</style>
