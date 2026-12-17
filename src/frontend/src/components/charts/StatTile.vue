<template>
    <article class="stat-tile">
        <div class="head">
            <span
                class="label"
                :data-tip="tip || null"
                >{{ label }}</span
            >
            <DeltaChip
                v-if="delta"
                v-bind="delta"
            />
        </div>
        <div
            class="value"
            data-cy="tile-value"
        >
            {{ value }}
        </div>
        <div
            v-if="sub"
            class="sub"
        >
            {{ sub }}
        </div>
        <SparkLine
            v-if="spark"
            class="tile-spark"
            :values="spark"
            :upper="sparkUpper"
            :min="sparkMin"
            :max="sparkMax"
            :height="36"
            area
            fluid
        />
    </article>
</template>

<script>
import DeltaChip from "./DeltaChip.vue";
import SparkLine from "./SparkLine.vue";

// StatTile shows one measure of a page: its name, its value, how it changed
// against the period before (DeltaChip's props), a line of detail, and how
// it went over the days
export default {
    components: { DeltaChip, SparkLine },
    props: {
        label: {
            type: String,
            required: true,
        },
        value: {
            type: String,
            required: true,
        },
        // Explains the name under the pointer
        tip: {
            type: String,
            default: "",
        },
        sub: {
            type: String,
            default: "",
        },
        delta: {
            type: Object,
            default: null,
        },
        spark: {
            type: Array,
            default: null,
        },
        sparkUpper: {
            type: Array,
            default: null,
        },
        sparkMin: {
            type: Number,
            default: null,
        },
        sparkMax: {
            type: Number,
            default: null,
        },
    },
};
</script>

<style scoped>
.stat-tile {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-inline-size: 0;
    padding: var(--space-4);
    background: var(--card);
    border-radius: var(--radius-container);
}
.head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-block-size: 1.5rem;
}
.label {
    color: var(--on-surface-variant);
    font-size: var(--text-sm);
    font-weight: 500;
}
.value {
    font-size: 1.75rem;
    font-weight: 600;
    line-height: 1.2;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
}
.sub {
    color: var(--on-surface-variant);
    font-size: var(--text-sm);
}
.tile-spark {
    margin-block-start: auto;
    padding-block-start: var(--space-2);
}
</style>
