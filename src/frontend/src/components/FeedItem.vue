<template>
    <div
        class="card-row feed-row"
        :class="{ compact }"
        :data-cy-build="build.id"
        :aria-current="selected ? 'true' : null"
        @click="openFromRow"
    >
        <StatusIcon
            :status="build.status"
            :small="compact"
            tip
        />
        <div class="feed-main">
            <router-link
                :to="buildPath"
                class="feed-name"
                data-cy="open-build-button"
                @click="onNameClick"
            >
                <span class="feed-job ellipsis">{{ build.name }}</span>
                <span class="feed-id muted text-sm nums">#{{ build.id }}</span>
            </router-link>
            <div
                v-if="values.length"
                class="feed-tags"
                :class="{ open: allTags }"
            >
                <ParamTag
                    v-for="item in shownValues"
                    :key="item.name"
                    :item="item"
                    searchable
                    @search="search"
                />
                <button
                    v-if="values.length > maxTags"
                    type="button"
                    class="tag-more"
                    data-cy="more-tags"
                    :aria-expanded="allTags ? 'true' : 'false'"
                    :aria-label="
                        allTags ? 'Show fewer parameters' : `Show ${values.length - maxTags} more ${values.length - maxTags === 1 ? 'parameter' : 'parameters'}`
                    "
                    @click.stop="allTags = !allTags"
                >
                    {{ allTags ? "less" : `+${values.length - maxTags}` }}
                </button>
            </div>
        </div>
        <div
            v-if="!compact"
            class="feed-actions"
        >
            <button
                v-if="canAbort"
                type="button"
                class="btn btn-ghost btn-icon"
                data-cy="abort-build-button"
                aria-label="Abort"
                data-tip="Abort"
                @click.stop="abort"
            >
                <i class="icon">stop</i>
            </button>
            <button
                v-if="canStartNow"
                type="button"
                class="btn btn-ghost btn-icon"
                data-cy="start-build-button"
                aria-label="Start now"
                data-tip="Start now, past the limit of concurrent builds"
                @click.stop="startNow"
            >
                <i class="icon">play_arrow</i>
            </button>
            <button
                v-if="canRunAgain"
                type="button"
                class="btn btn-ghost btn-icon"
                data-cy="run-again-button"
                aria-label="Run again"
                data-tip="Run again with these parameters"
                @click.stop="runAgain"
            >
                <i class="icon">replay</i>
            </button>
            <a
                :href="buildPath"
                target="_blank"
                rel="noopener"
                class="btn btn-ghost btn-icon"
                aria-label="Open in a new tab"
                data-tip="Open in a new tab"
                @click.stop
            >
                <i class="icon">open_in_new</i>
            </a>
        </div>
        <div
            v-if="!compact"
            class="feed-meta muted text-sm nums"
        >
            <template v-if="build.status === 'pending'">
                <span
                    class="feed-duration"
                    data-cy="queue-place"
                    >{{ queuePlace }}</span
                >
                <span data-cy="started-ago">{{ waited }}</span>
            </template>
            <template v-else>
                <span
                    class="feed-duration"
                    data-cy="duration"
                    >{{ durationText }}</span
                >
                <span
                    data-cy="started-ago"
                    :data-tip="startedAtText"
                    >{{ startedAgo }}</span
                >
            </template>
        </div>
        <UiMenu
            v-if="!compact"
            class="feed-menu"
            label="Build actions"
        >
            <button
                v-if="canAbort"
                type="button"
                role="menuitem"
                @click.stop="abort"
            >
                <i class="icon">stop</i> Abort
            </button>
            <button
                v-if="canStartNow"
                type="button"
                role="menuitem"
                @click.stop="startNow"
            >
                <i class="icon">play_arrow</i> Start now
            </button>
            <button
                v-if="canRunAgain"
                type="button"
                role="menuitem"
                @click.stop="runAgain"
            >
                <i class="icon">replay</i> Run again
            </button>
            <a
                :href="buildPath"
                target="_blank"
                rel="noopener"
                role="menuitem"
                @click.stop
            >
                <i class="icon">open_in_new</i> Open in a new tab
            </a>
        </UiMenu>
        <div
            v-if="build.status === 'running'"
            class="feed-progress-track"
            aria-hidden="true"
        >
            <div
                class="feed-progress"
                :class="{ unknown: progress === null }"
                :style="progress === null ? null : { inlineSize: `${progress}%` }"
            ></div>
        </div>
    </div>
</template>

<script>
import { ago, dateTime, formatDuration, isZeroTime } from "@/analytics.js";
import ParamTag from "@/components/ParamTag.vue";
import StatusIcon from "@/components/StatusIcon.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { ordinal, rowValues, runValues } from "@/feed.js";
import { escapeHtml, searchTerm } from "@/store/utils.js";
import axios from "axios";
import vuex from "vuex";

const NS = 1e9;

// A build in the feed: its job and number on the first line, its labels and
// changed params as tags on the second; duration and time on the right. The
// row opens the build; its actions show on hover and focus, and in a menu on
// phones, only when they can act.
export default {
    components: { ParamTag, StatusIcon, UiMenu },
    props: {
        build: {
            type: Object,
            required: true,
        },
        // The job's { defaults, labels }, null while unknown
        job: {
            type: Object,
            default: null,
        },
        // The time, which the feed moves on every second
        now: {
            type: Number,
            required: true,
        },
        // A click selects the build, to show it beside the feed (F9),
        // instead of opening its page
        selectable: {
            type: Boolean,
            default: false,
        },
        selected: {
            type: Boolean,
            default: false,
        },
        // Two short lines, for the list beside a build
        compact: {
            type: Boolean,
            default: false,
        },
        // How many tags show before "+n"; a click shows the rest
        maxTags: {
            type: Number,
            default: 3,
        },
        // Times in fewer letters, on a phone
        shortTimes: {
            type: Boolean,
            default: false,
        },
    },
    emits: ["setFilter", "select"],
    data() {
        // Whether the user asked for every tag
        return { allTags: false };
    },
    computed: {
        ...vuex.mapGetters(["can"]),
        ...vuex.mapState(["queue"]),
        buildPath() {
            return `/build/${this.build.id}`;
        },
        values() {
            return rowValues(this.build.params, this.job);
        },
        shownValues() {
            return this.allTags ? this.values : this.values.slice(0, this.maxTags);
        },
        isDone() {
            return ["failed", "finished", "aborted", "skipped", "timed out"].includes(this.build.status);
        },
        canRun() {
            return this.can("run", this.build.name);
        },
        canAbort() {
            return this.canRun && !this.isDone;
        },
        canStartNow() {
            return this.canRun && this.build.status === "pending" && this.queue.queuedIDs.includes(this.build.id);
        },
        // Once the job's defaults are known, which runAgain leaves out
        canRunAgain() {
            return this.canRun && this.isDone && this.job !== null;
        },
        started() {
            return !isZeroTime(this.build.startedAt);
        },
        // How long it took, or runs so far
        durationText() {
            if (this.build.status === "running" && this.started) {
                return formatDuration(this.elapsed * NS);
            }
            if (this.isDone && !this.started) {
                return "not started";
            }
            return this.build.duration ? formatDuration(this.build.duration) : "";
        },
        elapsed() {
            return Math.max(0, (this.now - new Date(this.build.startedAt).getTime()) / 1000);
        },
        // Running time against the usual duration, null without one
        progress() {
            if (!this.build.eta || !this.started) {
                return null;
            }
            return Math.min(100, (this.elapsed / (this.build.eta / NS)) * 100);
        },
        // When it started, or was created if it never did
        since() {
            return this.started ? this.build.startedAt : this.build.queuedAt;
        },
        startedAgo() {
            // `now` makes it move on
            return this.now && ago(this.since, this.shortTimes);
        },
        startedAtText() {
            return dateTime(this.since) || null;
        },
        queuePlace() {
            const i = this.queue.queuedIDs.indexOf(this.build.id);
            return i < 0 ? "queued" : `${ordinal(i + 1)} in queue`;
        },
        waited() {
            if (isZeroTime(this.build.queuedAt)) {
                return "";
            }
            const seconds = Math.max(0, (this.now - new Date(this.build.queuedAt).getTime()) / 1000);
            return `${this.shortTimes ? "" : "waiting "}${formatDuration(seconds * NS)}`;
        },
    },
    methods: {
        // A click anywhere on the row opens the build, unless it was on a
        // control or selected text
        openFromRow(event) {
            if (event.target.closest("a, button, .menu") || window.getSelection()?.toString()) {
                return;
            }
            if (event.ctrlKey || event.metaKey) {
                window.open(this.buildPath, "_blank", "noopener");
                return;
            }
            if (this.selectable) {
                this.$emit("select", this.build.id);
                return;
            }
            this.$router.push(this.buildPath);
        },
        // The name is a link, so it opens in a new tab as links do; a plain
        // click selects the build where the feed shows builds beside it
        onNameClick(event) {
            if (this.selectable && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.button === 0) {
                event.preventDefault();
                this.$emit("select", this.build.id);
            }
        },
        search(item, event) {
            this.$emit("setFilter", { term: searchTerm(item.name, item.value), append: event.ctrlKey || event.metaKey });
        },
        abort() {
            axios
                .post(`/api/build/${this.build.id}/abort`)
                .then(() => this.$notify({ text: `#${this.build.id} has been aborted`, type: "primary" }))
                .catch(() => {});
        },
        startNow() {
            axios
                .post(`/api/build/${this.build.id}/start`)
                .then(() => this.$notify({ text: `#${this.build.id} has been started`, type: "primary" }))
                .catch(() => {});
        },
        runAgain() {
            const params = new URLSearchParams(runValues(this.build.params, this.job?.defaults || null));
            axios
                .post(`/api/job/${encodeURIComponent(this.build.name)}/run?${params}`)
                .then((response) => {
                    const id = escapeHtml(response.data);
                    this.$notify({
                        text: `${escapeHtml(this.build.name)} has been scheduled (<a href="/build/${id}/">#${id}</a>)`,
                        type: "primary",
                        duration: 10000,
                    });
                })
                .catch(() => {});
        },
    },
};
</script>

<style scoped>
.feed-row {
    position: relative;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 14px;
    min-block-size: 58px;
    padding: 6px 14px;
    cursor: pointer;
}

.feed-row[aria-current="true"] {
    background-color: var(--secondary-container);
}

.feed-row.compact {
    grid-template-columns: auto minmax(0, 1fr);
    gap: 10px;
    min-block-size: 48px;
    padding-inline: 10px;
}

.feed-main {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-inline-size: 0;
}

/* The link is as wide as its text, so a click beside it is on the row */
.feed-name {
    display: flex;
    align-items: baseline;
    align-self: flex-start;
    gap: 7px;
    max-inline-size: 100%;
    color: var(--on-surface);
}

.feed-job {
    font-weight: 600;
}

.feed-id {
    flex: none;
}

/* One line, where long tags give way; every tag once the user asks */
.feed-tags {
    display: flex;
    gap: 5px;
    min-inline-size: 0;
}

.feed-tags.open {
    flex-wrap: wrap;
}

.feed-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    min-inline-size: 8rem;
    text-align: end;
    white-space: nowrap;
}

.feed-duration {
    color: var(--on-surface);
    font-weight: 500;
}

.feed-actions {
    display: flex;
    gap: 2px;
    opacity: 0;
}

.feed-row:hover .feed-actions,
.feed-row:focus-within .feed-actions {
    opacity: 1;
}

.feed-menu {
    display: none;
}

/* Along the bottom edge, between the round corners: the running time
   against the usual duration, or a moving stripe without one */
.feed-progress-track {
    position: absolute;
    inset-inline: 18px;
    inset-block-end: 0;
    block-size: 2px;
    border-radius: 2px;
    overflow: hidden;
}

.feed-progress {
    position: absolute;
    inset-inline-start: 0;
    block-size: 100%;
    background-color: var(--primary);
    transition: inline-size 1s linear;
}

.feed-progress.unknown {
    inline-size: 30%;
    animation: feed-progress 1.6s ease-in-out infinite;
}

@keyframes feed-progress {
    from {
        inset-inline-start: -30%;
    }
    to {
        inset-inline-start: 100%;
    }
}

@media (prefers-reduced-motion: reduce) {
    .feed-progress.unknown {
        animation: none;
        inline-size: 100%;
        opacity: 0.5;
    }
}

@media (max-width: 600px) {
    .feed-row {
        gap: 10px;
        padding-inline: 12px 6px;
    }
    .feed-meta {
        min-inline-size: 0;
    }
    .feed-actions {
        display: none;
    }
    .feed-menu {
        display: inline-flex;
    }
}
</style>
