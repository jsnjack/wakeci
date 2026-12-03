<template>
    <div class="bar-list">
        <ul :class="{ 'with-share': hasShare }">
            <li
                v-for="item in shownItems"
                :key="item.key"
                class="bar-row"
                :title="item.tip || null"
                :data-cy="item.cy || null"
            >
                <span class="label">
                    <i
                        v-if="item.icon"
                        class="tiny"
                        aria-hidden="true"
                        >{{ item.icon }}</i
                    >
                    <router-link
                        v-if="item.to"
                        :to="item.to"
                        class="link"
                        >{{ item.label }}</router-link
                    >
                    <span v-else>{{ item.label }}</span>
                </span>
                <span
                    class="count"
                    data-cy="bar-count"
                    >{{ item.text }}</span
                >
                <span
                    v-if="hasShare"
                    class="share"
                    >{{ item.share }}</span
                >
                <span
                    v-if="item.meta"
                    class="meta"
                    data-cy="bar-meta"
                    >{{ item.meta }}</span
                >
                <span class="bar">
                    <slot
                        name="bar"
                        :item="item"
                        :width="widthOf(item)"
                    >
                        <span class="track"
                            ><span
                                class="bar-fill"
                                :class="barClass"
                                :style="{ width: widthOf(item) }"
                            ></span
                        ></span>
                    </slot>
                </span>
            </li>
        </ul>
        <button
            v-if="limit && items.length > limit"
            type="button"
            class="chip small more"
            data-cy="bar-more"
            :aria-expanded="all ? 'true' : 'false'"
            @click="all = !all"
        >
            {{ all ? `Show the first ${limit}` : `Show all ${items.length}` }}
        </button>
    </div>
</template>

<script>
import { barWidth } from "@/analytics";

// BarList shows counts as rows: the name and the count on one line, a line
// naming what the name alone doesn't (such as an API key's ID and creator),
// and the bar across the whole row under them. The names get the row's
// width, so a long API key name stays whole: beside the bar it had a third
// of a card and broke inside words. The rows share one grid, so the counts
// end at the same place in every row and never wrap under their share. The
// bar slot replaces the bar, as with OutcomeBar. limit shows that many rows
// and a button for the rest
export default {
    props: {
        // { key, label, value, text, share, meta, icon, tip, to, cy }: value
        // sizes the bar, text and share are shown
        items: {
            type: Array,
            required: true,
        },
        // The value of a full bar; the largest value if not set
        max: {
            type: Number,
            default: null,
        },
        // A class for the bar, such as s-failed; the first chart colour if
        // not set
        barClass: {
            type: String,
            default: "",
        },
        // How many rows to show before "Show all"; 0 shows every row
        limit: {
            type: Number,
            default: 0,
        },
    },
    data() {
        return { all: false };
    },
    computed: {
        shownItems() {
            return this.limit && !this.all ? this.items.slice(0, this.limit) : this.items;
        },
        hasShare() {
            return this.items.some((item) => item.share);
        },
        full() {
            return this.max ?? Math.max(0, ...this.items.map((item) => item.value));
        },
    },
    methods: {
        widthOf(item) {
            return barWidth(item.value, this.full);
        },
    },
};
</script>

<style scoped>
.bar-list {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-2);
    min-inline-size: 0;
}
ul {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content;
    column-gap: var(--space-3);
    row-gap: var(--space-3);
    align-self: stretch;
    margin: 0;
    padding: 0;
    list-style: none;
}
ul.with-share {
    grid-template-columns: minmax(0, 1fr) max-content max-content;
}
/* Not "row" or "fill", which BeerCSS styles everywhere */
.bar-row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: baseline;
    row-gap: 2px;
}
.label {
    grid-row: 1;
    grid-column: 1;
    display: flex;
    align-items: baseline;
    gap: var(--space-1);
    min-inline-size: 0;
    overflow-wrap: break-word;
}
.label i {
    align-self: center;
    color: var(--on-surface-variant);
}
.count {
    grid-row: 1;
    grid-column: 2;
}
.share {
    grid-row: 1;
    grid-column: 3;
    color: var(--on-surface-variant);
    min-inline-size: 4ch;
}
.count,
.share {
    text-align: end;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
}
.meta {
    grid-row: 2;
    grid-column: 1 / -1;
    color: var(--on-surface-variant);
    font-size: var(--text-sm);
    overflow-wrap: break-word;
}
.bar {
    grid-column: 1 / -1;
    margin-block-start: var(--space-1);
}
.track {
    display: block;
    block-size: 6px;
    border-radius: 3px;
    background: var(--surface-container-highest);
    overflow: hidden;
}
.bar-fill {
    display: block;
    block-size: 100%;
    min-inline-size: 2px;
    border-radius: 3px;
}
.bar-fill:not([class*="s-"]):not([class*="series-"]) {
    background: var(--chart-1);
}
.more {
    margin: 0;
}
</style>
