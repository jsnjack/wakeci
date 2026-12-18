<template>
    <div class="ui jobs-page stack gap-3">
        <div class="cluster gap-2">
            <SearchField
                :model-value="filter"
                class="grow"
                label="Search jobs"
                main
                cy="filter"
                @update:model-value="setFilter"
            />
            <div
                class="segmented"
                role="group"
                aria-label="Sort"
            >
                <button
                    type="button"
                    :aria-pressed="sort === 'name' ? 'true' : 'false'"
                    data-cy="sort-name"
                    @click="sort = 'name'"
                >
                    Name
                </button>
                <button
                    type="button"
                    :aria-pressed="sort === 'failed' ? 'true' : 'false'"
                    data-cy="sort-failed"
                    @click="sort = 'failed'"
                >
                    Recently failed
                </button>
            </div>
            <button
                type="button"
                class="btn btn-filter"
                :aria-pressed="grouped ? 'true' : 'false'"
                data-cy="group-jobs"
                @click="toggleGrouped"
            >
                <i class="icon small">folder</i> Group
            </button>
            <button
                v-if="canAny('write')"
                type="button"
                class="btn btn-primary"
                data-cy="create-job"
                @click="openCreate"
            >
                <i class="icon small">add</i> New job
            </button>
        </div>

        <div
            class="stack gap-4"
            data-cy="jobs-container"
        >
            <section
                v-for="(group, i) in groups"
                :key="group.name"
            >
                <div
                    class="job-head"
                    :class="{ columns: i === 0 && group.jobs.length }"
                >
                    <h2
                        v-if="group.name"
                        class="rows-title"
                        data-cy="job-group"
                    >
                        {{ group.name }}
                    </h2>
                    <template v-if="i === 0 && group.jobs.length">
                        <span class="job-state">Last build</span>
                        <span class="job-strip">Recent builds</span>
                        <span class="job-schedule">Schedule</span>
                        <span class="job-active">On</span>
                    </template>
                </div>
                <div class="rows">
                    <div
                        v-for="job in group.jobs"
                        :key="job.name"
                        class="card-row job-row opens"
                        :class="{ inactive: job.active !== 'true' }"
                        :data-cy="job.name"
                        @click="openRow($event, $router, insightsOf(job))"
                        @auxclick="openRow($event, $router, insightsOf(job))"
                    >
                        <button
                            type="button"
                            class="btn btn-ghost btn-icon btn-sm job-pin"
                            :aria-pressed="pinned.includes(job.name) ? 'true' : 'false'"
                            :aria-label="pinned.includes(job.name) ? `Unpin ${job.name}` : `Pin ${job.name}`"
                            :data-tip="pinned.includes(job.name) ? 'Unpin' : 'Pin to the top'"
                            data-cy="pin-job"
                            @click="togglePin(job.name)"
                        >
                            <i
                                class="icon small pin"
                                :class="{ on: pinned.includes(job.name) }"
                                >keep</i
                            >
                        </button>
                        <div class="job-main">
                            <router-link
                                :to="insightsOf(job)"
                                class="job-name row-name ellipsis"
                                >{{ job.name }}</router-link
                            >
                            <span
                                v-if="job.desc"
                                class="muted text-sm ellipsis"
                                >{{ job.desc }}</span
                            >
                        </div>
                        <div
                            class="job-state text-sm"
                            :class="{ failing: job.failing }"
                            :data-tip="job.failing ? `Failed ${job.failing.builds} ${job.failing.builds === 1 ? 'time' : 'times'} in a row` : null"
                            :data-cy="job.failing ? 'job-failing' : 'job-last-run'"
                        >
                            <StatusIcon
                                v-if="stateOf(job).status"
                                :status="stateOf(job).status"
                                small
                            />
                            <span class="job-lines">
                                <span class="job-result">{{ stateOf(job).text }}</span>
                                <TimeAgo
                                    :at="stateOf(job).at || ''"
                                    class="muted nums"
                                />
                            </span>
                        </div>
                        <div class="job-strip">
                            <OutcomeStrip :builds="job.recent || []" />
                        </div>
                        <div class="job-schedule job-lines text-sm">
                            <TimeAgo
                                v-if="job.nextRun && job.active === 'true'"
                                :at="job.nextRun"
                                before="next"
                                class="nums"
                                data-cy="job-next-run"
                            />
                            <span
                                v-if="job.interval"
                                class="mono muted ellipsis job-interval"
                                :data-tip="job.interval"
                                >{{ job.interval }}</span
                            >
                        </div>
                        <label
                            class="job-active"
                            :data-tip="job.active === 'true' ? 'On: runs and its interval starts it' : 'Off: doesn\'t run'"
                        >
                            <input
                                type="checkbox"
                                role="switch"
                                :checked="job.active === 'true'"
                                :disabled="!canAny('write')"
                                :aria-label="`${job.name} active`"
                                data-cy="job-active"
                                @click.prevent="toggleActive(job)"
                            />
                        </label>
                        <div class="row-actions job-actions">
                            <button
                                v-if="can('run', job.name)"
                                type="button"
                                class="btn btn-sm btn-outline btn-ghost"
                                :disabled="job.active !== 'true'"
                                :aria-label="`Run ${job.name}`"
                                data-cy="run-job-button"
                                @click="openRun(job)"
                            >
                                <i class="icon small">play_arrow</i>
                                <span>Run</span>
                            </button>
                            <UiMenu
                                :label="`More for ${job.name}`"
                                cy="job-menu"
                            >
                                <router-link
                                    :to="insightsOf(job)"
                                    role="menuitem"
                                    data-cy="job-insights-button"
                                >
                                    <i class="icon">insights</i> Insights
                                </router-link>
                                <router-link
                                    :to="{ name: 'jobEdit', params: { name: job.name } }"
                                    role="menuitem"
                                    data-cy="edit-job-button"
                                >
                                    <i class="icon">{{ canAny("write") ? "edit" : "visibility" }}</i> {{ canAny("write") ? "Edit" : "View" }}
                                </router-link>
                                <button
                                    v-if="canAny('write')"
                                    type="button"
                                    role="menuitem"
                                    class="danger"
                                    data-cy="delete-job-button"
                                    @click="deleteJob(job.name)"
                                >
                                    <i class="icon">delete</i> Delete
                                </button>
                            </UiMenu>
                        </div>
                    </div>
                </div>
            </section>
            <div
                v-if="shownJobs.length === 0 && fetchingDone"
                class="jobs-empty stack muted"
            >
                <i class="icon large">water</i>
                <span v-if="filter">No jobs match "{{ filter }}"</span>
                <span v-else>{{ canAny("write") ? "No jobs yet. Create your first one." : "No jobs yet" }}</span>
            </div>
            <div
                v-if="!fetchingDone"
                class="jobs-empty"
            >
                <span class="status-ring jobs-spinner"></span>
            </div>
        </div>

        <RunDialog
            v-if="runJob"
            v-model:open="runOpen"
            :job-name="runJob.name"
            :params="runJob.defaultParams || []"
            :defaults="Object.assign({}, ...(runJob.defaultParams || []))"
            :labels="runJob.labels || []"
            :param-info="runJob.paramInfo || {}"
        />

        <UiDialog
            v-model:open="createOpen"
            title="New job"
        >
            <form
                id="create-job-form"
                class="stack gap-2"
                @submit.prevent="create"
            >
                <div class="form-field">
                    <label
                        class="label-text"
                        for="new-job-name"
                        >Name</label
                    >
                    <input
                        id="new-job-name"
                        ref="newJobInput"
                        v-model="newJobName"
                        class="input"
                        name="new-job-name"
                        required
                    />
                    <span class="hint">Also names the job file</span>
                </div>
            </form>
            <template #actions>
                <button
                    type="button"
                    class="btn btn-ghost"
                    @click="createOpen = false"
                >
                    Cancel
                </button>
                <button
                    type="submit"
                    form="create-job-form"
                    class="btn btn-primary"
                    data-cy="create-job-button"
                >
                    Create
                </button>
            </template>
        </UiDialog>
    </div>
</template>

<script>
import "@/assets/charts.css";
import { statusOf } from "@/analytics.js";
import { ask } from "@/ask.js";
import OutcomeStrip from "@/components/charts/OutcomeStrip.vue";
import RunDialog from "@/components/RunDialog.vue";
import StatusIcon from "@/components/StatusIcon.vue";
import TimeAgo from "@/components/TimeAgo.vue";
import SearchField from "@/components/ui/SearchField.vue";
import UiDialog from "@/components/ui/UiDialog.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { keepPlace, position, takePlace } from "@/places.js";
import { openRow } from "@/rows.js";
import { escapeHtml } from "@/store/utils.js";
import axios from "axios";
import vuex from "vuex";

const PINNED_KEY = "pinnedJobs";
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const GROUPED_KEY = "jobsGrouped";

// Grouped unless the user turned it off
function loadGrouped() {
    try {
        return window.localStorage.getItem(GROUPED_KEY) !== "false";
    } catch {
        return true;
    }
}

function loadPinned() {
    try {
        const pinned = JSON.parse(window.localStorage.getItem(PINNED_KEY) || "[]");
        return Array.isArray(pinned) ? pinned.filter((name) => typeof name === "string") : [];
    } catch {
        return [];
    }
}

// groupOf is a job's heading: its file's group, or the start of its name up
// to the first - _ . or /
function groupOf(job) {
    if (job.group) {
        return job.group;
    }
    const m = /^(.+?)[-_./]/.exec(job.name);
    return m ? m[1] : job.name;
}

// The jobs page as a status board (J1): each job's last 20 builds, when it
// ran and runs next, and since when it fails; pinned jobs first, sorted by
// name as people expect or by recent failure, and grouped by the jobs' group
// or the start of their names, unless the user turns that off
export default {
    components: { OutcomeStrip, RunDialog, SearchField, StatusIcon, TimeAgo, UiDialog, UiMenu },
    data() {
        return {
            jobs: [],
            filter: this.$route.query.q || "",
            sort: "name",
            grouped: loadGrouped(),
            pinned: loadPinned(),
            fetchingDone: false,
            runJob: null,
            runOpen: false,
            createOpen: false,
            newJobName: "new_job",
            ...takePlace(),
        };
    },
    computed: {
        ...vuex.mapGetters(["can", "canAny"]),
        shownJobs() {
            const filter = this.filter.toLowerCase();
            const jobs = this.jobs.filter((job) => job.name.toLowerCase().includes(filter));
            const failedAt = (job) => (job.failing ? new Date(job.failing.last.startedAt).getTime() || job.failing.last.id : -Infinity);
            return jobs.sort((a, b) => {
                const pin = Number(this.pinned.includes(b.name)) - Number(this.pinned.includes(a.name));
                if (pin !== 0) {
                    return pin;
                }
                if (this.sort === "failed") {
                    const failed = failedAt(b) - failedAt(a);
                    if (failed !== 0) {
                        return failed;
                    }
                }
                return collator.compare(a.name, b.name);
            });
        },
        // The headings that jobs' files name, or that the names of several
        // jobs start with. Of all jobs, so a search or a pin doesn't move a
        // job to another heading
        headings() {
            const headings = new Set();
            const seen = new Set();
            for (const job of this.jobs) {
                const name = groupOf(job);
                if (job.group || seen.has(name)) {
                    headings.add(name);
                }
                seen.add(name);
            }
            return headings;
        },
        // Pinned jobs stay above the groups
        groups() {
            if (!this.grouped) {
                return [{ name: "", jobs: this.shownJobs }];
            }
            const pinned = [];
            const other = { name: "Other", jobs: [] };
            const byName = new Map();
            for (const job of this.shownJobs) {
                const name = groupOf(job);
                if (this.pinned.includes(job.name)) {
                    pinned.push(job);
                    continue;
                }
                const group = this.headings.has(name) ? byName.get(name) || { name, jobs: [] } : other;
                byName.set(group === other ? other : name, group);
                group.jobs.push(job);
            }
            // By recent failure, the groups stay in the order of their first
            // jobs, so the last failure is at the top
            const groups = [...byName.values()];
            if (this.sort === "name") {
                groups.sort((a, b) => Number(a === other) - Number(b === other) || collator.compare(a.name, b.name));
            }
            if (pinned.length) {
                return [{ name: "Pinned", jobs: pinned }, ...groups];
            }
            // "Other" says nothing with no group next to it
            return groups.length === 1 && groups[0] === other ? [{ name: "", jobs: other.jobs }] : groups;
        },
    },
    watch: {
        // Jobs the user may now read; the filter is in the address, so it
        // stays through a reconnect
        "$store.state.ws.reconnects": "fetch",
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", "Jobs");
        this.position = position();
        this.fetch();
    },
    beforeUnmount() {
        keepPlace(this.position, { jobs: this.jobs, sort: this.sort, fetchingDone: this.fetchingDone });
    },
    methods: {
        openRow,
        insightsOf(job) {
            return { name: "jobInsights", params: { name: job.name } };
        },
        toggleGrouped() {
            this.grouped = !this.grouped;
            try {
                window.localStorage.setItem(GROUPED_KEY, String(this.grouped));
            } catch {
                // A browser that keeps nothing asks again on the next visit
            }
        },
        // stateOf is how the job is doing: since when it fails, or how its
        // last build went
        stateOf(job) {
            if (job.failing) {
                const { first, last } = job.failing;
                return { status: last.status, text: `Failing since #${first.id}`, at: first.startedAt };
            }
            const last = job.recent?.[job.recent.length - 1];
            if (!last) {
                return { status: "", text: "No builds", at: null };
            }
            const { label } = statusOf(last.status);
            return { status: last.status, text: label[0].toUpperCase() + label.slice(1), at: last.startedAt };
        },
        fetch() {
            axios
                .get("/api/jobs/?board=1")
                .then((response) => {
                    this.jobs = response.data || [];
                    this.fetchingDone = true;
                })
                .catch(() => {
                    this.fetchingDone = true;
                });
        },
        setFilter(value) {
            this.filter = value;
            const query = { ...this.$route.query };
            if (value) {
                query.q = value;
            } else {
                delete query.q;
            }
            this.$router.replace({ query });
        },
        togglePin(name) {
            this.pinned = this.pinned.includes(name) ? this.pinned.filter((n) => n !== name) : [...this.pinned, name];
            try {
                window.localStorage.setItem(PINNED_KEY, JSON.stringify(this.pinned));
            } catch {
                // A browser that keeps nothing forgets them on reload
            }
        },
        openRun(job) {
            this.runJob = job;
            this.runOpen = true;
        },
        toggleActive(job) {
            const data = new FormData();
            data.append("active", String(job.active !== "true"));
            axios
                .post(`/api/job/${encodeURIComponent(job.name)}/set_active`, data)
                .then(() => {
                    job.active = job.active === "true" ? "false" : "true";
                    this.$notify({ text: `${escapeHtml(job.name)} is ${job.active === "true" ? "on" : "off"}`, type: "primary" });
                })
                .catch(() => {});
        },
        openCreate() {
            this.createOpen = true;
            this.$nextTick(() => this.$refs.newJobInput?.select());
        },
        create() {
            const data = new FormData();
            data.append("name", this.newJobName);
            axios
                .post("/api/jobs/create", data)
                .then(() => {
                    this.createOpen = false;
                    this.$notify({ text: `${escapeHtml(this.newJobName)} created`, type: "primary" });
                    this.fetch();
                })
                .catch(() => {});
        },
        async deleteJob(name) {
            const yes = await ask({
                title: `Delete ${name}?`,
                text: "This deletes the job file. Past builds stay.",
                action: "Delete",
                cy: "delete-job-confirm",
            });
            if (!yes) {
                return;
            }
            axios
                .delete(`/api/job/${encodeURIComponent(name)}`)
                .then(() => {
                    this.$notify({ text: `${escapeHtml(name)} deleted`, type: "primary" });
                    this.fetch();
                })
                .catch(() => {});
        },
    },
};
</script>

<style scoped>
.pin {
    opacity: 0.65;
}

.pin.on {
    opacity: 1;
    color: var(--primary);
    font-variation-settings: "FILL" 1;
}

/* Every column but the name has a fixed width, so the jobs line up in all
   groups, under the headings above the first one */
.job-row,
.job-head.columns {
    --_strip: 140px;
    display: grid;
    grid-template-columns:
        28px minmax(0, 1fr) 11.5rem var(--_strip) 8.5rem 48px
        7rem;
    grid-template-areas: "pin main state strip schedule active actions";
    align-items: center;
    column-gap: var(--space-3);
}

.job-row {
    min-block-size: 58px;
    padding: 6px 14px 6px 10px;
}

.job-head {
    margin-block-end: var(--space-2);
    color: var(--on-surface-variant);
    font-size: var(--text-sm);
}

.job-head.columns {
    padding-inline-end: 14px;
}

.job-head .rows-title {
    grid-column: pin-start / main-end;
    grid-row: 1;
    margin: 0;
}

.job-row.inactive .job-main,
.job-row.inactive .job-state,
.job-row.inactive .job-strip {
    opacity: 0.55;
}

.job-main {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
}

.job-state {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-inline-size: 0;
    white-space: nowrap;
}

/* Two lines, level with the job's name and description */
.job-lines {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
}

.job-result {
    font-weight: 500;
}

.failing .job-result {
    color: var(--status-failed);
}

.job-interval {
    font-size: var(--text-xs);
}

.jobs-empty {
    align-items: center;
    padding: var(--space-8) 0;
    display: flex;
    justify-content: center;
}

.jobs-spinner {
    inline-size: 28px;
    block-size: 28px;
    --_c: var(--primary);
}

.job-pin {
    grid-area: pin;
}

.job-main {
    grid-area: main;
}

.job-state {
    grid-area: state;
}

/* The newest builds are on the right, so those stay where it is narrower */
.job-strip {
    grid-area: strip;
    display: flex;
    justify-content: flex-end;
    overflow: hidden;
}

.job-head .job-strip {
    justify-content: flex-start;
    white-space: nowrap;
}

.job-strip > * {
    flex: none;
}

.job-schedule {
    grid-area: schedule;
}

.job-active {
    grid-area: active;
    display: flex;
    align-items: center;
    justify-content: center;
}

.job-actions {
    grid-area: actions;
}

/* Touch: room for a finger on the switch and the name */
@media (pointer: coarse), (max-width: 600px) {
    .job-active {
        min-block-size: 32px;
    }
    .job-name {
        padding-block: 4px;
    }
}

@media (max-width: 1200px) {
    .job-row,
    .job-head.columns {
        --_strip: 98px;
    }
}

/* Narrow: the state and the next run under the name, and no room for the
   strip */
@media (max-width: 1000px) {
    .job-row {
        grid-template-columns: 28px minmax(0, 1fr) auto auto auto;
        grid-template-areas:
            "pin main main active actions"
            ". state schedule schedule schedule";
        row-gap: 2px;
    }
    .job-head.columns {
        display: block;
    }
    .job-head > span,
    .job-strip {
        display: none;
    }
    .job-state {
        gap: 6px;
    }
    .job-state .status-icon.small {
        --_size: 20px;
    }
    .job-state .job-lines {
        flex-direction: row;
        gap: 6px;
    }
    .job-schedule {
        text-align: end;
    }
    .job-lines > .job-interval:not(:only-child) {
        display: none;
    }
}

@media (max-width: 600px) {
    .job-row {
        grid-template-areas:
            "pin main main active actions"
            ". state state state state"
            ". schedule schedule schedule schedule";
        gap: 2px var(--space-2);
        padding-inline: 6px;
    }
    .job-schedule {
        text-align: start;
    }
}
</style>
