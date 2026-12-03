<template>
    <span class="track">
        <span
            class="parts"
            :style="{ width }"
        >
            <span
                v-for="part in parts"
                :key="part.key"
                :class="part.cls"
                :style="{ flexGrow: part.count }"
                :data-cy-outcome="part.key"
            ></span>
        </span>
    </span>
</template>

<script>
import { OUTCOMES } from "@/analytics";

// OutcomeBar shows a count of requests as a bar split by outcome: the
// successful ones first, then the refused and failed ones as its end, so the
// bar reads as one length with its failures at the tip. A part with any
// requests stays visible, however few. The tooltip of its row names the
// counts
export default {
    props: {
        // The counts by outcome, as RequestOutcomes of the API
        counts: {
            type: Object,
            required: true,
        },
        // The CSS width of the bar in its track, from barWidth
        width: {
            type: String,
            required: true,
        },
    },
    computed: {
        parts() {
            // OUTCOMES lists failures first, as StatusBarsChart stacks them
            return [...OUTCOMES]
                .reverse()
                .filter((outcome) => this.counts[outcome.key] > 0)
                .map((outcome) => ({ key: outcome.key, cls: outcome.cls, count: this.counts[outcome.key] }));
        },
    },
};
</script>

<style scoped>
.track {
    display: block;
    block-size: 6px;
    border-radius: 4px;
    background: var(--surface-container-highest);
    overflow: hidden;
}
/* Not "stack", which is a layout class of the .ui scope (a column) */
.parts {
    display: flex;
    block-size: 100%;
    border-radius: 4px;
    overflow: hidden;
}
/* flex-basis 0 makes the parts as wide as their counts */
.parts > span {
    flex: 1 1 0;
    min-inline-size: 3px;
}
</style>
