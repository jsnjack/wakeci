<template>
    <div
        class="ui feed-page"
        :class="{ split }"
    >
        <div class="feed-column stack gap-3">
            <FeedSearch
                v-model="filter"
                :jobs="jobs"
                :builds="builds"
                :fetching="isFetching"
                @clear="clearFilter"
            />

            <div
                v-if="filteredUpdates !== 0"
                class="panel cluster between text-sm"
                data-cy="filtered-updates"
            >
                <span>{{ filteredUpdates }} new {{ filteredUpdates === 1 ? "build" : "builds" }} hidden by your search</span>
                <button
                    type="button"
                    class="btn btn-sm"
                    @click="clearFilter"
                >
                    Clear the search
                </button>
            </div>

            <div
                ref="list"
                class="feed-list stack gap-4"
                data-cy="feed-container"
            >
                <section
                    v-for="group in days"
                    :key="group.day"
                    data-cy="feed-day"
                >
                    <h2 class="rows-title">{{ group.title }}</h2>
                    <div class="rows">
                        <FeedItem
                            v-for="item in group.builds"
                            :key="item.id"
                            :build="item"
                            :job="jobs.get(item.name) || null"
                            :now="now"
                            :selectable="wide"
                            :selected="item.id === selected"
                            :compact="split"
                            :max-tags="maxTags"
                            :short-times="phone"
                            @set-filter="handleSetFilter"
                            @select="selectBuild"
                            @run-again="openRun"
                        />
                    </div>
                </section>
            </div>

            <div
                v-if="sortedBuilds.length === 0 && !isFetching && !filterIsDirty"
                class="feed-empty stack muted"
                data-cy="no-builds-found"
            >
                <i class="icon large">water</i>
                <span v-if="filter.trim()">No builds match "{{ filter.trim() }}"</span>
                <span v-else>No builds yet. <router-link to="/jobs">Run a job</router-link> to see it here.</span>
            </div>

            <div
                v-if="split"
                class="cluster between nowrap"
            >
                <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="first === 0"
                    data-cy="list-newer"
                    @click="showNewer"
                >
                    <i class="icon small">keyboard_arrow_up</i> Newer
                </button>
                <button
                    type="button"
                    class="btn btn-sm"
                    :disabled="first + fit >= sortedBuilds.length"
                    data-cy="list-older"
                    @click="showOlder"
                >
                    <i class="icon small">keyboard_arrow_down</i> Older
                </button>
            </div>
            <div
                v-else
                v-show="moreEnabled && !isFetching && !filterIsDirty"
                class="cluster end"
            >
                <button
                    type="button"
                    class="btn"
                    data-cy="more"
                    @click="fetchNow(true)"
                >
                    Load older builds
                </button>
            </div>
        </div>
        <aside
            v-if="split"
            class="feed-pane stack gap-2"
            data-cy="build-pane"
            :aria-label="`Build ${selected}`"
        >
            <div class="cluster end gap-1">
                <router-link
                    :to="`/build/${selected}`"
                    class="btn btn-ghost btn-sm"
                    data-cy="pane-open-page"
                >
                    <i class="icon small">open_in_full</i> Open as a page
                </router-link>
                <button
                    type="button"
                    class="btn btn-ghost btn-icon btn-sm"
                    aria-label="Close"
                    data-tip="Close (Esc)"
                    data-cy="pane-close"
                    @click="closeBuild"
                >
                    <i class="icon small">close</i>
                </button>
            </div>
            <BuildView
                :id="selected"
                :key="selected"
                embedded
            />
        </aside>

        <RunDialog
            v-if="runBuild"
            v-model:open="runOpen"
            :job-name="runBuild.name"
            :params="runBuild.params || []"
            :defaults="jobs.get(runBuild.name)?.defaults || {}"
            :labels="jobs.get(runBuild.name)?.labels || []"
            :param-info="jobs.get(runBuild.name)?.info || {}"
        />
    </div>
</template>

<script>
import FeedItem from "@/components/FeedItem.vue";
import FeedSearch from "@/components/FeedSearch.vue";
import RunDialog from "@/components/RunDialog.vue";
import { DONE_STATUSES, dayTitle, groupByDay } from "@/feed.js";
import { defineAsyncComponent } from "vue";
import { keepPlace, position, takePlace } from "@/places.js";
import { createFilterObj, findInContainer, isFilteredUpdate } from "@/store/utils.js";
import axios from "axios";
import debounce from "lodash/debounce";
import vuex from "vuex";

const FetchItemsSize = 10;

// From this width a click on a row shows the build beside the feed (F9);
// below, it opens the build's page
const WIDE = "(min-width: 1440px)";
const TABLET = "(max-width: 900px)";
// App.vue's header, which stays over the page
const HEADER_HEIGHT = 64;
// Lower than any row of the list beside a build (fitList)
const MIN_ROW_HEIGHT = 36;
const PHONE = "(max-width: 600px)";

export default {
    components: {
        FeedItem,
        FeedSearch,
        RunDialog,
        // Loaded with the first build shown beside the feed
        BuildView: defineAsyncComponent(() => import("@/views/BuildView.vue")),
    },
    data: function () {
        return {
            builds: [],
            subscription: "build:update:",
            isFetching: false, // request to the server is in progress
            filterIsDirty: false, // when user is still typing
            filter: "", // sent to the server, to filter builds out
            moreEnabled: true, // if makes sense to load more builds from the server
            filteredUpdates: 0, // When `filter` is active, updates which do not much are counted here
            filterObj: null,
            // Each job's { defaults: { NAME: value }, labels: [NAME],
            // interval, info }, so a row can show the labels first and leave
            // defaults out, the search can suggest and filter, and the run
            // form can explain the params
            jobs: new Map(),
            // The time the rows show durations against, moved on every second
            now: Date.now(),
            // The build shown beside the feed (F9), from the address's build
            selected: null,
            // Beside a build the list doesn't scroll: it shows as many
            // builds as fit, from the one with this ID, or the newest
            topId: null,
            fit: 1,
            // The build to run again, whose params the run form starts from
            runBuild: null,
            runOpen: false,
            // Whether the window is wide enough for it, or a tablet's or a
            // phone's, which is one of a tablet's too
            wide: false,
            tablet: false,
            phone: false,
            // With the builds it had, the page has its height at once, and
            // the router scrolls it to where the user was. Here, as the
            // filter's watcher would drop the builds
            ...takePlace(),
        };
    },
    computed: {
        ...vuex.mapState(["ws"]),
        split() {
            return this.wide && this.selected !== null;
        },
        // As many tags as a row has room for, with their names
        maxTags() {
            return this.split || this.phone ? 1 : this.tablet ? 2 : 3;
        },
        sortedBuilds: function () {
            return [...this.builds].sort((a, b) => {
                if (a.id < b.id) {
                    return 1;
                }
                if (a.id > b.id) {
                    return -1;
                }
                return 0;
            });
        },
        // The index of the first build the list shows beside a build
        first() {
            return Math.max(
                0,
                this.sortedBuilds.findIndex((build) => build.id === this.topId),
            );
        },
        shownBuilds() {
            return this.split ? this.sortedBuilds.slice(this.first, this.first + this.fit) : this.sortedBuilds;
        },
        // What decides how many builds fit, other than the window
        listKey() {
            return this.split ? `${this.first} ${this.sortedBuilds.map((build) => build.id).join(" ")}` : "";
        },
        // now to the quarter of an hour, where every time zone's midnight
        // falls: the days are worked out again when it changes, not on every
        // tick
        quarter() {
            return Math.floor(this.now / 900e3) * 900e3;
        },
        days() {
            return groupByDay(this.shownBuilds, this.quarter).map((group) => ({ ...group, title: dayTitle(group.day, this.quarter) }));
        },
    },
    watch: {
        filter: function (value) {
            this.filterIsDirty = true;
            this.filterObj = createFilterObj(value);
            // Reset builds if user starts to change filter
            this.builds = [];
            this.showFilterInURL();
            this.fetch();
        },
        "ws.connected": "onWSChange",
        "$route.query.build": "readSelected",
        // Closed, the whole feed is back where it was, or at the build shown
        // last
        split: {
            handler(split) {
                if (!split) {
                    this.returnToFeed();
                }
            },
            flush: "post",
        },
        listKey: { handler: "fitList", flush: "post" },
        // Builds of jobs the user may now read, and those sent while
        // disconnected. Not fetchNow itself: it would take the count for
        // `more` and load older builds instead.
        "ws.reconnects"() {
            this.fetchNow();
            this.fetchJobs();
        },
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", "Builds");

        // Restore filter from URL in address bar. Links written before
        // wakeci encoded it once carry it in `filter`, encoded twice
        // (status%253Afailed), so that one is decoded once more; showFilterInURL
        // then moves it to `q`
        const url = new URL(window.location.href);
        if (url.searchParams.has("q")) {
            this.filter = url.searchParams.get("q");
        } else if (url.searchParams.has("filter")) {
            const filterValue = url.searchParams.get("filter");
            try {
                this.filter = decodeURIComponent(filterValue);
            } catch {
                this.filter = filterValue;
            }
        }

        if (this.builds.length === 0) {
            this.fetchNow();
        } else {
            this.refresh();
        }
        this.fetchJobs();
        this.subscribe();
        this.emitter.on(this.subscription, this.applyUpdate);
        this.clock = setInterval(() => (this.now = Date.now()), 1000);

        this.widths = [WIDE, TABLET, PHONE].map((query) => window.matchMedia(query));
        this.widths.forEach((query) => query.addEventListener("change", this.readWidth));
        this.readWidth();
        document.addEventListener("keydown", this.onKeyDown);
        this.listSize = new ResizeObserver(() => this.fitList());
        this.listSize.observe(this.$refs.list);
        this.readSelected();
        // A shared address with a build opens its page where the window is
        // too narrow to show it beside the feed
        if (this.selected !== null && !this.wide) {
            this.$router.replace(`/build/${this.selected}`);
        }
    },
    beforeUnmount() {
        keepPlace(this.position, {
            filter: this.filter,
            filterObj: this.filterObj,
            builds: this.builds,
            moreEnabled: this.moreEnabled,
            filteredUpdates: this.filteredUpdates,
            jobs: this.jobs,
            topId: this.topId,
        });
    },
    unmounted() {
        this.unsubscribe();
        this.emitter.off(this.subscription, this.applyUpdate);
        clearInterval(this.clock);
        this.widths.forEach((query) => query.removeEventListener("change", this.readWidth));
        document.removeEventListener("keydown", this.onKeyDown);
        this.listSize.disconnect();
    },
    created() {
        this.fetch = debounce((more = false) => {
            this.isFetching = true;
            // More builds are those older than the oldest one shown. Unlike
            // skipping as many builds as are shown, that can't repeat or miss
            // builds when the page and the server filter one differently
            let before = "";
            if (more && this.builds.length > 0) {
                before = `before=${Math.min(...this.builds.map((build) => build.id))}&`;
            }
            axios
                .get(`/api/feed?${before}q=${encodeURIComponent(this.filter)}`)
                .then((response) => {
                    this.isFetching = false;

                    const data = response.data || [];
                    data.forEach((element) => {
                        this.applyUpdate(element, true);
                    });
                    if (data.length < FetchItemsSize) {
                        // Server returned less than pageSize, so no more builds
                        // available
                        this.moreEnabled = false;
                    } else {
                        this.moreEnabled = true;
                    }
                })
                .catch(() => {});
            this.filterIsDirty = false;
        }, 500);
    },
    methods: {
        // Puts the filter in the address bar to allow copying and link
        // sharing. As the user types, not when the feed answers: by then the
        // user may be opening another page, and vue-router takes a replace
        // for a navigation that cancels one still loading its page
        showFilterInURL() {
            const url = new URL(window.location.href);
            // searchParams encodes the value itself. `q`, not `filter`, so
            // that a link tells which encoding it has (mounted)
            url.searchParams.delete("filter");
            if (this.filter === "") {
                url.searchParams.delete("q");
            } else {
                url.searchParams.set("q", this.filter);
            }
            // Not for the filter restored from the URL: a replace by the same
            // URL would count as the user's newer navigation (router.js)
            const target = url.pathname + url.search;
            if (this.$router.resolve(target).fullPath !== this.$route.fullPath) {
                this.$router.replace(target);
            }
        },
        subscribe() {
            this.$store.commit("WS_SEND", {
                type: "in:subscribe",
                data: {
                    to: [this.subscription],
                },
            });
        },
        unsubscribe() {
            this.$store.commit("WS_SEND", {
                type: "in:unsubscribe",
                data: {
                    to: [this.subscription],
                },
            });
        },
        fetch() {},
        // Without them, rows show every non-empty param
        fetchJobs() {
            axios
                .get("/api/jobs/")
                .then((response) => {
                    const jobs = new Map();
                    for (const job of response.data || []) {
                        jobs.set(job.name, {
                            defaults: Object.assign({}, ...(job.defaultParams || [])),
                            labels: job.labels || [],
                            interval: job.interval || "",
                            info: job.paramInfo || {},
                        });
                    }
                    this.jobs = jobs;
                })
                .catch(() => {});
        },
        fetchNow(more = false) {
            this.fetch(more);
            this.fetch.flush();
        },
        // refresh brings the builds the user returned to up to date: the newest
        // page, and those that had not ended, which may have since
        refresh() {
            const unfinished = this.builds.filter((build) => !DONE_STATUSES.includes(build.status));
            axios
                .get(`/api/feed?q=${encodeURIComponent(this.filter)}`)
                .then((response) => {
                    const newest = response.data || [];
                    const last = Math.max(...this.builds.map((build) => build.id));
                    if (newest.length && newest.every((build) => build.id > last)) {
                        // More arrived than one page, so some are missing between
                        this.builds = [];
                        this.moreEnabled = true;
                    }
                    newest.forEach((build) => this.applyUpdate(build, true));
                    const fresh = new Set(newest.map((build) => build.id));
                    for (const { id } of unfinished.filter((build) => !fresh.has(build.id))) {
                        axios.get(`/api/build/${id}`).then(
                            (answer) => this.applyUpdate(answer.data.status_update, true),
                            () => {},
                        );
                    }
                })
                .catch(() => {});
        },
        applyUpdate(ev, fromFetch = false) {
            const index = findInContainer(this.builds, "id", ev.id)[1];
            if (index !== undefined) {
                this.builds[index] = ev;
            } else {
                if (!fromFetch) {
                    if (isFilteredUpdate(ev, this.filterObj)) {
                        this.filteredUpdates++;
                        return;
                    }
                }
                this.builds.push(ev);
                this.$forceUpdate();
            }
        },
        clearFilter() {
            if (!this.isFetching && !this.filterIsDirty) {
                this.filter = "";
                this.filteredUpdates = 0;
                this.fetchNow();
            }
        },
        onWSChange(value) {
            if (value) {
                this.subscribe();
            } else {
                this.unsubscribe();
            }
        },
        readSelected() {
            // Another page is opening, whose address has no build
            if (this.$route.name !== "feed") {
                return;
            }
            const id = Number(this.$route.query.build);
            if (Number.isInteger(id) && id > 0) {
                this.shownLast = id;
                this.selected = id;
            } else if (this.selected !== null) {
                this.selected = null;
                // Back returns to the address from before, whose search the
                // user may have changed beside the build
                this.showFilterInURL();
            }
            this.position = position();
        },
        readWidth() {
            [this.wide, this.tablet, this.phone] = this.widths.map((query) => query.matches);
        },
        // fitList finds how many builds fit beside a build: it renders more
        // than can, then keeps those that end inside the list, before the
        // browser paints
        async fitList() {
            const { list } = this.$refs;
            if (!this.split || !list) {
                return;
            }
            this.fit = Math.ceil(list.clientHeight / MIN_ROW_HEIGHT) + 1;
            await this.$nextTick();
            if (!this.split || !this.$refs.list) {
                return;
            }
            const end = list.getBoundingClientRect().bottom + 1;
            const rows = [...list.querySelectorAll("[data-cy-build]")];
            this.fit = Math.max(1, rows.filter((row) => row.getBoundingClientRect().bottom <= end).length);
            if (this.keepSelected) {
                this.showSelected();
            }
            // The next page is here before the user asks for it
            if (this.first + 2 * this.fit > this.sortedBuilds.length && this.moreEnabled && !this.isFetching && !this.filterIsDirty) {
                this.fetchNow(true);
            }
        },
        showFrom(index) {
            this.topId = index > 0 ? this.sortedBuilds[index].id : null;
        },
        showNewer() {
            this.showFrom(Math.max(0, this.first - this.fit));
        },
        showOlder() {
            this.showFrom(Math.min(this.first + this.fit, this.sortedBuilds.length - 1));
        },
        // showSelected moves the list to the selected build if it is outside.
        // fitList calls it again, as fewer builds may fit from there
        showSelected() {
            const i = this.sortedBuilds.findIndex((build) => build.id === this.selected);
            this.keepSelected = i >= 0 && (i < this.first || i >= this.first + this.fit);
            if (this.keepSelected) {
                this.showFrom(i < this.first ? i : i - this.fit + 1);
            }
        },
        // selectBuild shows a build beside the feed, from its start; the
        // address names it, so a reload or a shared link shows it again. It
        // shows once the address has changed (readSelected): before, it would
        // open the tasks that the address has for the previous build
        selectBuild(id) {
            if (!this.split) {
                // The list stays where the user had scrolled it
                const rows = [...this.$refs.list.querySelectorAll("[data-cy-build]")];
                this.showFrom(rows.findIndex((row) => row.getBoundingClientRect().top >= HEADER_HEIGHT));
                this.keepSelected = true;
                this.feedScroll = { id, top: window.scrollY };
            }
            window.scrollTo(0, 0);
            // Only opening it is a step for Back, which closes it, however many
            // builds the user looked at
            const location = { query: { ...this.$route.query, build: String(id) } };
            return this.split ? this.$router.replace(location) : this.$router.push(location);
        },
        openRun(build) {
            this.runBuild = build;
            this.runOpen = true;
        },
        // closeBuild goes back to the feed, or, from an address opened
        // directly, on to it
        closeBuild() {
            const query = { ...this.$route.query };
            delete query.build;
            if (window.history.state?.back === this.$router.resolve({ query }).fullPath) {
                this.$router.back();
            } else {
                this.$router.replace({ query });
            }
        },
        returnToFeed() {
            const { id, top } = this.feedScroll || {};
            this.feedScroll = null;
            window.scrollTo(0, top || 0);
            const row = this.$refs.list?.querySelector(`[data-cy-build="${this.shownLast}"]`);
            const box = row?.getBoundingClientRect();
            if (box && id !== this.shownLast && (box.top < HEADER_HEIGHT || box.bottom > window.innerHeight)) {
                row.scrollIntoView({ block: "center" });
            }
        },
        // Up and down move to the next build, Esc closes, while a build
        // shows beside the feed and the user isn't typing or in a dialog
        async onKeyDown(event) {
            if (!this.split || event.target.closest?.("input, textarea, select, [contenteditable], .cm-editor") || document.querySelector("dialog[open]")) {
                return;
            }
            if (event.key === "Escape") {
                this.closeBuild();
                return;
            }
            if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                return;
            }
            const i = this.sortedBuilds.findIndex((build) => build.id === this.selected);
            const next = this.sortedBuilds[i + (event.key === "ArrowDown" ? 1 : -1)];
            if (next) {
                event.preventDefault();
                await this.selectBuild(next.id);
                await this.$nextTick();
                this.showSelected();
            }
        },
        // handleSetFilter searches for a term, e.g. branch=main, required
        // with +: alone, or added to the search with Ctrl/Cmd+click, since
        // plain terms mean "any of"
        handleSetFilter({ term, append }) {
            if (append && this.filter) {
                // Avoid adding duplicates by comparing unquoted values
                const clean = (t) => t.replace(/^[+-]/, "").replace(/^["']/, "").replace(/["']$/, "");
                const existingTerms = this.filter.split(/\s+/).map(clean);
                if (!existingTerms.includes(clean(term))) {
                    this.filter += " +" + term;
                }
            } else {
                this.filter = "+" + term;
            }
        },
    },
};
</script>

<style scoped>
/* The list beside the build, which takes the rest. Only the page scrolls, and
   with it the build: the list stays in the window and shows the builds that
   fit (fitList) */
.feed-page.split {
    display: grid;
    grid-template-columns: minmax(16rem, 22rem) minmax(0, 1fr);
    gap: var(--space-4);
    align-items: start;
}

.split .feed-column {
    position: sticky;
    inset-block-start: calc(4rem + var(--space-4));
    block-size: calc(100dvh - 4rem - 2 * var(--space-4));
}

.split .feed-list {
    flex: 1 1 0;
    min-block-size: 0;
    /* clip, not hidden, which would still scroll to what has the focus */
    overflow: clip;
    overflow-clip-margin: 4px;
}

.feed-pane {
    align-self: stretch;
    padding-inline-start: var(--space-4);
    border-inline-start: 1px solid var(--outline-variant);
}

.feed-empty {
    align-items: center;
    padding: var(--space-8) 0;
}
</style>
