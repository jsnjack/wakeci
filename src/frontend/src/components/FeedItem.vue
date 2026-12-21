<template>
    <div
        class="card-row feed-row opens"
        :class="{ compact }"
        :data-cy-build="build.id"
        :aria-current="selected ? 'true' : null"
        @click="openFromRow"
        @auxclick="openFromRow"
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
            class="feed-meta muted text-sm nums"
        >
            <span
                class="feed-meta-id"
                aria-hidden="true"
                >#{{ build.id }}</span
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
                    :data-tip="usualTip"
                    >{{ durationText }}</span
                >
                <!-- A running build's start repeats its running time, so the
                     line says when it should end instead -->
                <span
                    v-if="runningText"
                    :class="{ 'feed-over': guess.state === 'over' }"
                    :data-tip="guessTip"
                    data-cy="estimate"
                    >{{ runningText }}</span
                >
                <TimeAgo
                    v-else
                    :at="since"
                    :short="shortTimes"
                    data-cy="started-ago"
                />
            </template>
        </div>
        <div
            v-if="!compact"
            class="row-actions"
        >
            <button
                v-if="canAbort"
                type="button"
                class="btn btn-sm btn-danger btn-outline"
                data-cy="abort-build-button"
                :aria-label="`Abort #${build.id}`"
                @click="abort"
            >
                <i class="icon small">stop</i>
                <span>Abort</span>
            </button>
            <button
                v-if="canRunAgain"
                type="button"
                class="btn btn-sm btn-outline btn-ghost"
                data-cy="run-again-button"
                :aria-label="`Run ${build.name} again`"
                @click="$emit('runAgain', build)"
            >
                <i class="icon small">replay</i>
                <span>Run again</span>
            </button>
            <UiMenu
                :label="`More for #${build.id}`"
                cy="build-menu"
            >
                <button
                    v-if="canStartNow"
                    type="button"
                    role="menuitem"
                    data-cy="start-build-button"
                    @click="startNow"
                >
                    <i class="icon">play_arrow</i> Start now and skip the queue
                </button>
                <a
                    :href="buildPath"
                    target="_blank"
                    rel="noopener"
                    role="menuitem"
                >
                    <i class="icon">open_in_new</i> Open in a new tab
                </a>
            </UiMenu>
        </div>
        <div
            v-if="build.status === 'running'"
            class="feed-progress-track"
            aria-hidden="true"
        >
            <div
                class="feed-progress"
                :class="{ unknown: progress === null, over: guess.state === 'over' }"
                :style="progress === null ? null : { inlineSize: `${progress}%` }"
            ></div>
        </div>
    </div>
</template>

<script>
import { abortBuild, startBuild } from "@/buildActions.js";
import { formatDuration, isZeroTime } from "@/analytics.js";
import { clockTime, estimate, roughDuration, stepText, usualRange } from "@/estimate.js";
import ParamTag from "@/components/ParamTag.vue";
import StatusIcon from "@/components/StatusIcon.vue";
import TimeAgo from "@/components/TimeAgo.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { ordinal, rowValues } from "@/feed.js";
import { openRow } from "@/rows.js";
import { searchTerm } from "@/store/utils.js";
import vuex from "vuex";

const NS = 1e9;

// A build in the feed: its job and number on the first line, its labels and
// changed params as tags on the second; duration and time on the right, or
// for a running build, when it should end. The row opens the build, and what
// can be done to it is at its end
export default {
    components: { ParamTag, StatusIcon, TimeAgo, UiMenu },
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
    emits: ["setFilter", "select", "runAgain"],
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
        // Once the job's defaults are known, which the run form compares with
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
        // Where a running build stands against its usual duration
        guess() {
            return this.build.status === "running" ? estimate(this.build, this.now) : { state: "none" };
        },
        // "~3m left", "any moment", "16m over usual", or the step without an
        // estimate; "" unless the build runs
        runningText() {
            if (this.build.status !== "running" || !this.started) {
                return "";
            }
            const guess = this.guess;
            if (guess.state === "left") {
                return `~${roughDuration(guess.left)} left`;
            }
            if (guess.state === "soon") {
                return "any moment";
            }
            if (guess.state === "over") {
                return `${roughDuration(guess.over)} over usual`;
            }
            return stepText(this.build.tasks);
        },
        guessTip() {
            const guess = this.guess;
            if (guess.state === "none") {
                return "No estimate until the job has finished 3 times";
            }
            const usual = `Usually ${usualRange(guess)}`;
            return guess.state === "left" ? `${usual}, done about ${clockTime(guess.finishAt)}` : usual;
        },
        // How long the job's builds usually take, for a build that finished
        usualTip() {
            if (this.build.status !== "finished" || !this.build.eta) {
                return null;
            }
            return `Usually ${formatDuration(this.build.eta)}`;
        },
        // When it started, or was created if it never did
        since() {
            return this.started ? this.build.startedAt : this.build.queuedAt;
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
        // Beside the feed on a wide window, on its page otherwise
        openFromRow(event) {
            openRow(event, this.$router, this.buildPath, this.selectable ? () => this.$emit("select", this.build.id) : undefined);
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
            abortBuild(this.build.id);
        },
        startNow() {
            startBuild(this.build.id);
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

/* As wide for every action, so the times line up */
.row-actions {
    min-inline-size: 9.25rem;
}

/* The number in the times' line, on a phone */
.feed-meta-id {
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

/* Unusually slow: past the job's slow but usual builds */
.feed-progress.over {
    background-color: var(--error);
}

.feed-over {
    color: var(--error);
    font-weight: 500;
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

/* A phone: the number and the times on a line under the job, and the tag on
   one of its own, so more of a long job or branch name shows */
@media (max-width: 600px) {
    .feed-row {
        grid-template-areas:
            "icon name actions"
            "icon meta actions"
            ". tags tags";
        grid-template-columns: auto minmax(0, 1fr) auto;
        align-content: center;
        gap: 0 10px;
        padding-inline: 12px 6px;
    }
    .feed-row.compact {
        grid-template-columns: auto minmax(0, 1fr);
        grid-template-areas:
            "icon name"
            ". tags";
    }
    .status-icon {
        grid-area: icon;
    }
    .feed-main {
        display: contents;
    }
    .feed-name {
        grid-area: name;
        align-self: end;
        justify-self: start;
    }
    .feed-tags {
        grid-area: tags;
        margin-block-start: 4px;
    }
    .feed-meta {
        grid-area: meta;
        flex-direction: row;
        gap: 10px;
        min-inline-size: 0;
        text-align: start;
    }
    .feed-row:not(.compact) .feed-id {
        position: absolute;
        clip-path: inset(50%);
    }
    .feed-meta-id {
        display: inline;
    }
    .row-actions {
        grid-area: actions;
        min-inline-size: 0;
        gap: 0;
    }
}
</style>
