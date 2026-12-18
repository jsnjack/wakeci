<template>
    <div
        v-if="queue.stopping"
        class="ui queue-banner cluster nowrap gap-3"
        role="status"
        data-cy="queue-stopping"
    >
        <i class="icon">restart_alt</i>
        <div
            v-if="queue.buildsAborted"
            class="grow"
        >
            wakeci aborted the running builds and {{ queue.restartVersion ? `restarts into version ${queue.restartVersion}` : "stops" }} once their on_aborted
            and finally tasks end. New builds wait in the queue and start when wakeci is back.
        </div>
        <div
            v-else
            class="grow"
        >
            <span v-if="queue.restartVersion"> wakeci restarts into version {{ queue.restartVersion }} once the running builds end. </span>
            <span v-else>wakeci stops once the running builds end.</span>
            Builds still running at {{ abortTime }} are aborted. New builds wait in the queue and start when wakeci is back.
        </div>
        <button
            v-if="!queue.buildsAborted && canAny('write')"
            type="button"
            class="btn btn-outline btn-ghost"
            data-cy="queue-abort"
            :disabled="aborting"
            @click="abortNow"
        >
            {{ queue.restartVersion ? "Restart now" : "Stop now" }}
        </button>
    </div>
</template>

<script>
import { ask } from "@/ask.js";
import { escapeHtml } from "@/store/utils";
import axios from "axios";
import vuex from "vuex";

export default {
    data: function () {
        return {
            aborting: false,
        };
    },
    computed: {
        ...vuex.mapState(["queue"]),
        ...vuex.mapGetters(["canAny"]),
        abortTime: function () {
            if (!this.queue.abortAt) {
                return "";
            }
            const abortAt = new Date(this.queue.abortAt);
            const options = { hour: "2-digit", minute: "2-digit" };
            if (abortAt.toDateString() !== new Date().toDateString()) {
                options.month = "short";
                options.day = "numeric";
            }
            return abortAt.toLocaleString([], options);
        },
    },
    methods: {
        async abortNow() {
            const then = this.queue.restartVersion ? "restart" : "stop";
            const yes = await ask({
                title: `Abort the running builds and ${then} now?`,
                text: "Their on_aborted and finally tasks still run. Queued builds start when wakeci is back.",
                action: `Abort builds and ${then}`,
                cy: "queue-abort-confirm",
            });
            if (!yes) {
                return;
            }
            this.aborting = true;
            axios
                .post("/api/queue/abort")
                .then((response) => {
                    this.$notify({ text: escapeHtml(response.data), type: "primary" });
                })
                .catch(() => {})
                .finally(() => {
                    this.aborting = false;
                });
        },
    },
};
</script>

<style scoped>
.queue-banner {
    margin-block-end: var(--space-4);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-container);
    background-color: var(--tertiary-container);
    color: var(--on-tertiary-container);
}
</style>
