<template>
    <div
        class="analytics-page"
        :class="{ stale: loading && data }"
    >
        <AnalyticsTabs />

        <nav
            class="wrap analytics-filters"
            data-cy="usage-filters"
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
                v-model="via"
                :options="viaOptions"
                label="Interface"
                class="filter-select"
                data-cy="via-filter"
            />
            <SearchSelect
                v-model="who"
                :options="whoOptions"
                label="Person or key"
                class="filter-select"
                data-cy="who-filter"
            />
            <div class="max"></div>
            <small
                v-if="data"
                class="muted"
                data-cy="usage-range"
            >
                {{ rangeText }} · server time
            </small>
            <div
                v-if="loading && data"
                class="reload-bar"
                role="progressbar"
                aria-label="Loading API usage"
                data-cy="usage-reloading"
            ></div>
        </nav>

        <AnalyticsLoading
            v-if="!data"
            what="API usage"
            :failed="failed"
            @retry="fetch"
        />

        <article
            v-if="data && startsLate"
            class="border no-elevate small-padding no-margin muted"
            data-cy="usage-since"
        >
            <i>info</i> Counting started on {{ dayLabel(data.since, true) }}.
        </article>

        <template v-if="data && (data.totals.requests > 0 || data.totals.toolCalls > 0)">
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
                        <h6 class="small no-margin">Requests per day, by outcome</h6>
                        <StatusLegend :series="outcomes" />
                    </div>
                    <StatusBarsChart
                        :days="data.byDay"
                        :series="outcomes"
                        noun="requests"
                    />
                    <p class="chart-note no-margin">
                        Refused: not signed in, not allowed, or too many requests (401, 403, 429). Client error: other 4xx. Server error: 5xx.
                    </p>
                </article>
            </section>

            <section class="section no-margin">
                <h2 class="section-title">Who uses wakeci, and how</h2>
                <div class="pair">
                    <article
                        class="border no-elevate padding no-margin card"
                        data-cy="interfaces"
                    >
                        <h6 class="small no-margin">Requests by interface</h6>
                        <BarList
                            :items="interfaceItems"
                            :max="interfacesTotal"
                        >
                            <template #bar="{ item, width }">
                                <OutcomeBar
                                    :counts="item.counts"
                                    :width="width"
                                />
                            </template>
                        </BarList>
                        <StatusLegend
                            :series="outcomesOf(data.interfaces)"
                            data-cy="interfaces-legend"
                        />
                    </article>
                    <article
                        class="border no-elevate padding no-margin card"
                        data-cy="people"
                    >
                        <h6 class="small no-margin">People and API keys</h6>
                        <BarList :items="peopleItems">
                            <template #bar="{ item, width }">
                                <OutcomeBar
                                    :counts="item.counts"
                                    :width="width"
                                />
                            </template>
                        </BarList>
                        <StatusLegend
                            :series="outcomesOf(shownPeople)"
                            data-cy="people-legend"
                        />
                        <p
                            v-if="data.people.length > shownPeople.length"
                            class="chart-note no-margin"
                        >
                            {{ data.people.length - shownPeople.length }} more in the "Person or key" filter.
                        </p>
                    </article>
                </div>
            </section>

            <section class="section no-margin">
                <h2 class="section-title">Routes and tools</h2>
                <article
                    class="border no-elevate padding no-margin card"
                    data-cy="routes"
                >
                    <UsageTable
                        v-model:sort="routesSort"
                        v-model:search="routesSearch"
                        title="Routes"
                        search-label="Filter routes"
                        :rows="data.routes"
                        :name-columns="routeColumns"
                        count-key="requests"
                        count-label="Requests"
                        cy="routes"
                    />
                    <p class="chart-note no-margin">Median and p95 are estimates. Times leave out live updates (/ws) and requests that wait for a build.</p>
                </article>

                <article
                    v-if="data.tools.length"
                    class="border no-elevate padding no-margin card"
                    data-cy="tools"
                >
                    <UsageTable
                        v-model:sort="toolsSort"
                        v-model:search="toolsSearch"
                        title="MCP tools"
                        search-label="Filter MCP tools"
                        :rows="data.tools"
                        :name-columns="toolColumns"
                        count-key="calls"
                        count-label="Calls"
                        cy="tools"
                    />
                    <p class="chart-note no-margin">Calls with invalid arguments aren't counted here.</p>
                </article>
            </section>
        </template>

        <article
            v-else-if="data"
            class="border no-elevate medium-height middle-align center-align"
            data-cy="usage-empty"
        >
            <div class="center-align">
                <i class="extra">api</i>
                <h5>No requests in these days</h5>
                <p class="muted">Choose a longer range, or another way in or person.</p>
            </div>
        </article>
    </div>
</template>

<script>
import "@/assets/charts.css";
import { OUTCOMES, VIAS, barWidth, dayLabel, formatRate, formatShare, perDay, plural } from "@/analytics";
import AnalyticsTabs from "@/components/AnalyticsTabs.vue";
import AnalyticsLoading from "@/components/charts/AnalyticsLoading.vue";
import BarList from "@/components/charts/BarList.vue";
import OutcomeBar from "@/components/charts/OutcomeBar.vue";
import SearchSelect from "@/components/SearchSelect.vue";
import StatTile from "@/components/charts/StatTile.vue";
import StatusBarsChart from "@/components/charts/StatusBarsChart.vue";
import StatusLegend from "@/components/charts/StatusLegend.vue";
import UsageTable, { USAGE_COLUMN_KEYS } from "@/components/UsageTable.vue";
import { oneOf, queryState, sortField, text } from "@/queryState";
import axios from "axios";
import vuex from "vuex";

const RANGES = [7, 30, 90, 365];
// How many people and keys the card lists
const PEOPLE_SHOWN = 10;
// The icon of who made requests, by kind
const PERSON_ICONS = { apikey: "key", sso: "person", password: "person" };

export default {
    components: { AnalyticsLoading, AnalyticsTabs, BarList, OutcomeBar, SearchSelect, StatTile, StatusBarsChart, StatusLegend, UsageTable },
    // Everything the page shows is in its address: a reload or a link shows
    // the same view
    mixins: [
        queryState({
            days: { key: "days", default: 30, parse: oneOf(RANGES) },
            via: { key: "via", default: "", parse: oneOf(Object.keys(VIAS)) },
            who: { key: "who", default: "", parse: text },
            routesSort: { key: "routesSort", default: "", parse: sortField(["via", "route", ...USAGE_COLUMN_KEYS]) },
            routesSearch: { key: "routesSearch", default: "", parse: text },
            toolsSort: { key: "toolsSort", default: "", parse: sortField(["tool", ...USAGE_COLUMN_KEYS]) },
            toolsSearch: { key: "toolsSearch", default: "", parse: text },
        }),
    ],
    beforeRouteUpdate(to) {
        this.readQuery(to.query);
    },
    data() {
        return {
            ranges: RANGES,
            outcomes: OUTCOMES,
            days: 30,
            via: "",
            who: "",
            routesSort: "",
            routesSearch: "",
            toolsSort: "",
            toolsSearch: "",
            data: null,
            loading: false,
            // Whether the last answer failed, shown while there is no data
            failed: false,
            routeColumns: [
                { key: "via", label: "Interface", nowrap: true, format: (row) => VIAS[row.via] || row.via },
                { key: "route", label: "Route", code: true, format: (row) => row.route || "No matching route" },
            ],
            toolColumns: [{ key: "tool", label: "Tool", code: true, format: (row) => row.tool }],
        };
    },
    computed: {
        ...vuex.mapState(["ws"]),
        params() {
            const params = { days: this.days };
            if (this.via) {
                params.via = this.via;
            }
            if (this.who) {
                params.who = this.who;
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
            return this.data.since && this.data.since > this.data.from;
        },
        // countedDays are the days of the range that wakeci counted requests
        // on, so the average a day isn't diluted by days before it started
        countedDays() {
            if (!this.startsLate) {
                return this.days;
            }
            return this.data.byDay.filter((d) => d.day >= this.data.since).length || 1;
        },
        viaOptions() {
            return [{ value: "", label: "All" }, ...Object.entries(VIAS).map(([value, label]) => ({ value, label }))];
        },
        whoOptions() {
            const people = this.data ? this.data.people : [];
            const options = people.map((person) => ({ value: person.id, label: this.personLabel(person) }));
            // The one in the address, until the answer names it
            if (this.who && !options.some((option) => option.value === this.who)) {
                options.push({ value: this.who, label: this.who });
            }
            return [{ value: "", label: "Anyone" }, ...options];
        },
        interfacesTotal() {
            return this.data.interfaces.reduce((sum, item) => sum + item.requests, 0);
        },
        interfaceItems() {
            return this.data.interfaces.map((item) => ({
                key: item.via,
                label: VIAS[item.via] || item.via,
                value: item.requests,
                text: item.requests.toLocaleString(),
                share: formatShare(item.requests, this.interfacesTotal),
                counts: item,
                tip: this.outcomeText(item, item.requests),
                cy: "interface",
            }));
        },
        shownPeople() {
            return this.data.people.slice(0, PEOPLE_SHOWN);
        },
        // A key shows its whole name, and its ID and creator under it: names
        // often share a long start, so cutting them to one line hid the part
        // that told them apart
        peopleItems() {
            return this.shownPeople.map((person) => ({
                key: person.id,
                icon: PERSON_ICONS[person.kind] || "person",
                label: this.personLabel(person),
                meta: this.personMeta(person),
                value: person.requests,
                text: person.requests.toLocaleString(),
                counts: person,
                tip: this.personTip(person),
                cy: "person",
            }));
        },
        tiles() {
            const t = this.data.totals;
            const days = this.data.byDay;
            const failedCalls = t.toolCalls - t.toolOutcomes.success;
            return [
                {
                    key: "requests",
                    label: "Requests",
                    value: t.requests.toLocaleString(),
                    sub: perDay(t.requests, this.countedDays),
                    spark: days.map((d) => d.requests),
                },
                {
                    key: "success",
                    label: "Success rate",
                    value: formatRate(t.requests ? t.success / t.requests : null, 1),
                    sub: `${t.refused.toLocaleString()} refused · ${plural(t.clientError, "client error")}`,
                    spark: days.map((d) => (d.requests ? d.success / d.requests : null)),
                    sparkMax: 1,
                },
                {
                    key: "serverErrors",
                    label: "Server errors",
                    value: t.serverError.toLocaleString(),
                    sub: t.serverError ? `${formatRate(t.serverError / t.requests, 2)} of requests (5xx)` : "no 5xx answers",
                    spark: days.map((d) => d.serverError),
                },
                {
                    key: "toolCalls",
                    label: "MCP tool calls",
                    value: t.toolCalls.toLocaleString(),
                    sub: t.toolCalls ? `${failedCalls.toLocaleString()} failed` : "none in these days",
                    spark: days.map((d) => d.toolCalls),
                },
            ];
        },
    },
    watch: {
        // Requests made while disconnected
        "ws.reconnects"() {
            this.fetch(true);
        },
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", "Analytics");
        this.fetch();
        // After the first fetch, which already has the address's filters
        this.$watch("paramsKey", () => this.fetch());
    },
    methods: {
        barWidth,
        dayLabel,
        formatShare,
        // fetch asks for the usage of the filters. quiet, for reconnections,
        // doesn't dim the page while it waits
        fetch(quiet = false) {
            if (!quiet) {
                this.loading = true;
            }
            this.failed = false;
            const asked = this.paramsKey;
            this.asked = asked;
            axios
                .get("/api/analytics/requests", { params: this.params })
                .then((response) => {
                    // An answer to an older choice of filters is dropped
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
        // outcomesOf are the outcomes that rows of bars have, for their legend
        outcomesOf(rows) {
            return OUTCOMES.filter((outcome) => rows.some((row) => row[outcome.key] > 0));
        },
        outcomeText(counts, total) {
            const parts = [`${counts.success.toLocaleString()} succeeded`];
            for (const outcome of OUTCOMES) {
                if (outcome.key !== "success" && counts[outcome.key]) {
                    parts.push(`${counts[outcome.key].toLocaleString()} ${outcome.label}`);
                }
            }
            return `${plural(total, "request")}: ${parts.join(", ")}`;
        },
        personLabel(person) {
            if (person.kind === "password") {
                return "Admin password";
            }
            if (person.kind === "apikey") {
                return person.keyName || "Revoked key";
            }
            return person.user;
        },
        personMeta(person) {
            if (person.kind !== "apikey") {
                return "";
            }
            return [`key ${person.apiKey}`, person.user && `created by ${person.user}`].filter(Boolean).join(" · ");
        },
        personTip(person) {
            const ways = Object.entries(person.byVia)
                .sort((a, b) => b[1] - a[1])
                .map(([via, n]) => `${VIAS[via] || via} ${n.toLocaleString()}`);
            const calls = person.toolCalls ? `; ${person.toolCalls.toLocaleString()} MCP tool calls` : "";
            return `${this.outcomeText(person, person.requests)}. ${ways.join(" · ")}${calls}`;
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
.filter-select {
    width: 14rem;
    max-width: 100%;
}
.muted {
    color: var(--on-surface-variant);
}
</style>
