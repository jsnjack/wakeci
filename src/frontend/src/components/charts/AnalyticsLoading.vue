<template>
    <!-- The page's shape while its first answer loads, so it doesn't sit
         blank; and what to do when that answer failed -->
    <article
        v-if="failed"
        class="border no-elevate medium-height middle-align center-align"
        data-cy="analytics-failed"
    >
        <div class="center-align">
            <i class="extra">cloud_off</i>
            <h5>Couldn't load {{ what }}</h5>
            <p class="muted">The server didn't answer. It may be restarting.</p>
            <button
                type="button"
                data-cy="analytics-retry"
                @click="$emit('retry')"
            >
                <i>refresh</i>
                <span>Try again</span>
            </button>
        </div>
    </article>
    <section
        v-else
        class="section no-margin skeleton"
        role="status"
        aria-live="polite"
        data-cy="analytics-loading"
    >
        <p class="skeleton-label no-margin">
            <progress class="circle small"></progress>
            <span>Loading {{ what }}…</span>
        </p>
        <div class="tiles">
            <div
                v-for="i in tiles"
                :key="i"
                class="skeleton-block skeleton-tile"
            ></div>
        </div>
        <div class="skeleton-block skeleton-chart"></div>
        <div class="pair">
            <div class="skeleton-block skeleton-chart small"></div>
            <div class="skeleton-block skeleton-chart small"></div>
        </div>
    </section>
</template>

<script>
// AnalyticsLoading stands in for an analytics page until its first answer
// comes: blocks where the tiles and charts will be, or, if the answer
// failed, a way to ask again
export default {
    props: {
        // What is loading, e.g. "analytics"
        what: {
            type: String,
            required: true,
        },
        tiles: {
            type: Number,
            default: 4,
        },
        failed: {
            type: Boolean,
            default: false,
        },
    },
    emits: ["retry"],
};
</script>

<style scoped>
.skeleton-label {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    font-size: var(--text-md);
    color: var(--on-surface-variant);
}
.skeleton-block {
    border-radius: var(--radius-container);
    background: linear-gradient(90deg, var(--surface-container) 25%, var(--surface-container-highest) 50%, var(--surface-container) 75%);
    background-size: 200% 100%;
    animation: shimmer 1.4s ease-in-out infinite;
}
.skeleton-tile {
    block-size: 5.5rem;
}
.skeleton-chart {
    block-size: 14rem;
}
.skeleton-chart.small {
    block-size: 10rem;
}
@keyframes shimmer {
    from {
        background-position: 100% 0;
    }
    to {
        background-position: -100% 0;
    }
}
@media (prefers-reduced-motion: reduce) {
    .skeleton-block {
        animation: none;
    }
}
</style>
