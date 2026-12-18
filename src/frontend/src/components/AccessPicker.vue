<template>
    <div class="access-picker stack gap-4">
        <fieldset class="stack gap-1">
            <legend class="label-text">Scopes</legend>
            <ul class="choices">
                <li
                    v-for="scope in offeredScopes"
                    :key="scope.name"
                >
                    <label class="choice">
                        <input
                            v-model="selectedScopes"
                            type="checkbox"
                            :value="scope.name"
                            :data-cy="'scope-' + scope.name"
                            @change="scopeError = false"
                        />
                        <span class="option-text">
                            <b>{{ scope.name }}</b>
                            <small class="muted">{{ scope.description }}</small>
                        </span>
                    </label>
                </li>
            </ul>
            <p
                v-if="scopeError"
                class="error-text"
                role="alert"
            >
                Select at least one scope
            </p>
        </fieldset>

        <fieldset class="stack gap-1">
            <legend class="label-text">Jobs</legend>
            <ul class="choices">
                <li>
                    <label class="choice">
                        <input
                            v-model="jobAccess"
                            type="radio"
                            value="all"
                            data-cy="jobs-all"
                        />
                        <span class="option-text">
                            All jobs
                            <small class="muted">{{ allJobsHint }}</small>
                        </span>
                    </label>
                </li>
                <li>
                    <label class="choice">
                        <input
                            v-model="jobAccess"
                            type="radio"
                            value="selected"
                            data-cy="jobs-selected"
                            :disabled="writeSelected"
                        />
                        <span class="option-text">
                            Only selected jobs
                            <small
                                v-if="writeSelected"
                                class="muted"
                            >
                                Write can run any command on the server, so it covers all jobs
                            </small>
                            <small
                                v-else
                                class="muted"
                            >
                                Pick jobs below, or match them by name
                            </small>
                        </span>
                    </label>
                </li>
            </ul>
        </fieldset>

        <template v-if="jobAccess === 'selected'">
            <div class="form-field">
                <label
                    class="label-text"
                    :for="cyPrefix + '-patterns'"
                    >Name patterns</label
                >
                <span class="input-icon">
                    <i class="icon">filter_alt</i>
                    <input
                        :id="cyPrefix + '-patterns'"
                        v-model="patternText"
                        type="text"
                        class="input"
                        :class="{ invalid: patternError !== '' }"
                        :data-cy="cyPrefix + '-patterns'"
                        @input="jobsError = false"
                        @keydown.enter.prevent
                    />
                </span>
                <span
                    v-if="patternError"
                    class="hint error-text"
                    >{{ patternError }}</span
                >
                <span
                    v-else
                    class="hint"
                    >For example test_*, deploy_*. Includes matching jobs added later</span
                >
            </div>
            <div class="cluster between gap-2">
                <SearchField
                    v-model="search"
                    class="job-search"
                    label="Search jobs"
                    :cy="cyPrefix + '-job-search'"
                    @keydown.enter.prevent
                />
                <small
                    :class="{ 'error-text': jobsError }"
                    aria-live="polite"
                    :data-cy="cyPrefix + '-jobs-count'"
                >
                    <template v-if="jobsError">Select a job or enter a pattern</template>
                    <template v-else>{{ selectedCount }} of {{ jobs.length }} selected</template>
                </small>
            </div>
            <ul
                class="choices"
                :data-cy="cyPrefix + '-jobs'"
            >
                <li
                    v-for="job in shownJobs"
                    :key="job.name"
                    :data-cy="cyPrefix + '-job-' + job.name"
                >
                    <label class="choice grow">
                        <input
                            type="checkbox"
                            :checked="isSelected(job.name)"
                            :disabled="matchedBy(job.name) !== ''"
                            @change="toggleJob(job.name, $event.target.checked)"
                        />
                        <span class="option-text">
                            {{ job.name }}
                            <small
                                v-if="job.desc"
                                class="muted"
                            >
                                {{ job.desc }}
                            </small>
                        </span>
                    </label>
                    <span
                        v-if="matchedBy(job.name)"
                        class="matched text-sm"
                        :data-tip="'Matches ' + matchedBy(job.name)"
                    >
                        {{ matchedBy(job.name) }}
                    </span>
                </li>
                <li
                    v-if="jobsLoaded && jobs.length === 0"
                    class="muted"
                >
                    No jobs yet. Patterns also cover jobs added later.
                </li>
                <li
                    v-else-if="jobsLoaded && shownJobs.length === 0"
                    class="muted"
                >
                    No jobs match "{{ search.trim() }}"
                </li>
                <li v-else-if="hiddenJobs > 0">
                    <button
                        type="button"
                        class="btn btn-sm btn-ghost"
                        :data-cy="cyPrefix + '-jobs-all'"
                        @click="showAll = true"
                    >
                        Show all {{ jobs.length }}
                    </button>
                </li>
            </ul>
        </template>
    </div>
</template>

<script>
import SearchField from "@/components/ui/SearchField.vue";
import { matchJobPattern } from "@/store/utils";
import axios from "axios";

// How many jobs show before the user asks for all
const FEW_JOBS = 10;

// AccessPicker chooses scopes and the jobs they apply to. v-model is
// { scopes, allJobs, jobs, patterns }, as the API takes them.
export default {
    components: { SearchField },
    props: {
        modelValue: {
            type: Object,
            required: true,
        },
        // Prefix of the data-cy attributes and ids
        cyPrefix: {
            type: String,
            default: "key",
        },
        // The scopes offered; the others can't be picked
        scopeNames: {
            type: Array,
            default: () => ["read", "run", "write"],
        },
        allJobsHint: {
            type: String,
            default: "Including jobs added later",
        },
    },
    emits: ["update:modelValue"],
    data: function () {
        return {
            selectedScopes: [...this.modelValue.scopes],
            jobAccess: this.modelValue.allJobs ? "all" : "selected",
            patternText: this.modelValue.patterns.join(", "),
            // Only narrows the list shown, never what is selected
            search: "",
            // Jobs picked one by one
            pickedJobs: [...this.modelValue.jobs],
            // Those picked already, which come first; a job ticked now stays
            // in its place
            firstJobs: [...this.modelValue.jobs],
            showAll: false,
            jobs: [],
            jobsLoaded: false,
            scopeError: false,
            jobsError: false,
            // Where the job choice goes back to when write is unticked
            jobAccessBeforeWrite: this.modelValue.allJobs ? "all" : "selected",
            scopes: [
                { name: "read", description: "View jobs, builds, logs and artifacts" },
                { name: "run", description: "Run jobs, start and abort builds" },
                {
                    name: "write",
                    description: "Create and edit jobs. Runs commands on the server, so it covers all jobs",
                },
            ],
        };
    },
    computed: {
        offeredScopes() {
            return this.scopes.filter((scope) => this.scopeNames.includes(scope.name));
        },
        writeSelected() {
            return this.selectedScopes.includes("write");
        },
        patterns() {
            return [...new Set(this.patternText.split(/[\s,]+/).filter((p) => p !== ""))];
        },
        patternError() {
            const bad = this.patterns.find((p) => p.includes("/") || p.includes("\\"));
            return bad ? `Patterns can't contain / or \\: ${bad}` : "";
        },
        // The jobs picked, then the first few others, until the user asks for
        // all of them or searches
        shownJobs() {
            const search = this.search.trim().toLowerCase();
            if (search !== "") {
                return this.jobs.filter((job) => job.name.toLowerCase().includes(search));
            }
            const first = this.jobs.filter((job) => this.firstJobs.includes(job.name));
            const others = this.jobs.filter((job) => !this.firstJobs.includes(job.name));
            return [...first, ...others.filter((job, i) => this.showAll || i < FEW_JOBS || this.pickedJobs.includes(job.name))];
        },
        hiddenJobs() {
            return this.search.trim() === "" ? this.jobs.length - this.shownJobs.length : 0;
        },
        selectedCount() {
            return this.jobs.filter((job) => this.isSelected(job.name)).length;
        },
        // What the API takes: the job fields only count while they are shown.
        // Copies, so that ticking a job, which changes pickedJobs in place,
        // makes a new grant for v-model.
        grant() {
            const selected = this.jobAccess === "selected";
            return {
                scopes: [...this.selectedScopes],
                allJobs: !selected,
                jobs: selected ? [...this.pickedJobs] : [],
                patterns: selected ? [...this.patterns] : [],
            };
        },
    },
    watch: {
        writeSelected(selected) {
            if (selected) {
                this.jobAccessBeforeWrite = this.jobAccess;
                this.jobAccess = "all";
            } else {
                this.jobAccess = this.jobAccessBeforeWrite;
            }
        },
        grant(grant) {
            this.$emit("update:modelValue", grant);
        },
    },
    mounted() {
        axios
            .get("/api/jobs/")
            .then((response) => {
                this.jobs = response.data || [];
                this.jobsLoaded = true;
            })
            .catch(() => {
                this.jobsLoaded = true;
            });
    },
    methods: {
        matchedBy(name) {
            return this.patterns.find((p) => matchJobPattern(p, name)) || "";
        },
        isSelected(name) {
            return this.pickedJobs.includes(name) || this.matchedBy(name) !== "";
        },
        toggleJob(name, checked) {
            this.jobsError = false;
            if (checked) {
                this.pickedJobs.push(name);
            } else {
                this.pickedJobs = this.pickedJobs.filter((n) => n !== name);
            }
        },
        // validate shows what is missing and reports whether the choice is
        // complete
        validate() {
            this.scopeError = this.selectedScopes.length === 0;
            const selected = this.jobAccess === "selected";
            this.jobsError = selected && this.pickedJobs.length === 0 && this.patterns.length === 0;
            return !this.scopeError && !this.jobsError && !(selected && this.patternError);
        },
    },
};
</script>

<style scoped>
fieldset {
    margin: 0;
    padding: 0;
    border: none;
}

legend {
    padding: 0;
    margin-block-end: var(--space-1);
}

.choices {
    margin: 0;
    padding: 0;
    list-style: none;
    border: 1px solid var(--outline-variant);
    border-radius: var(--radius-control);
}

.choices > li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
}

.choices > li + li {
    border-block-start: 1px solid var(--outline-variant);
}

.choice {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    cursor: pointer;
}

.choice input {
    flex: none;
    margin-block-start: 3px;
}

.option-text {
    min-inline-size: 0;
    overflow-wrap: anywhere;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
}

.matched {
    padding: 0 6px;
    border-radius: 4px;
    background-color: var(--secondary-container);
    color: var(--on-secondary-container);
}

.job-search {
    flex: 0 1 20rem;
}

.input.invalid {
    border-color: var(--error);
}

.error-text {
    color: var(--error);
}
</style>
