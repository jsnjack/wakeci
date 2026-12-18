<template>
    <span
        class="usage nums"
        data-cy="key-usage"
    >
        <svg
            :width="width"
            :height="height"
            :viewBox="`0 0 ${width} ${height}`"
            role="img"
            :aria-label="summary"
        >
            <line
                class="baseline"
                x1="0"
                :x2="width"
                :y1="height - 0.5"
                :y2="height - 0.5"
            />
            <g
                v-for="(bar, i) in bars"
                :key="bar.day"
                data-cy="key-usage-bar"
            >
                <title>{{ bar.label }}: {{ bar.before ? "no key yet" : requests(bar.uses) }}</title>
                <!-- The whole column shows the tooltip, also on a day without requests -->
                <rect
                    class="hover"
                    :x="i * STEP"
                    y="0"
                    :width="STEP"
                    :height="height"
                />
                <rect
                    v-if="bar.height > 0"
                    class="bar"
                    :x="i * STEP"
                    :y="height - bar.height"
                    :width="STEP - 1"
                    :height="bar.height"
                />
            </g>
        </svg>
        <span
            class="count"
            :data-tip="`${requests(uses)} since the key was created`"
            data-cy="key-uses"
            >{{ total.toLocaleString() }}</span
        >
    </span>
</template>

<script>
const DAYS = 30;
const STEP = 4;

// KeyUsageChart shows an API key's requests on each of the last 30 days,
// today last, as tiny bars over a baseline, and their sum; hovering a bar
// names its day and count. Every key has the same days, so they line up in a
// list; those before the key was created are empty. Days are the server's,
// so the chart ends on the day the server says is today.
export default {
    props: {
        // The days with requests, oldest first: [{ day: "2026-11-12", uses: 3 }]
        usesByDay: {
            type: Array,
            default: () => [],
        },
        // All requests since the key was created
        uses: {
            type: Number,
            default: 0,
        },
        // The server's date
        today: {
            type: String,
            required: true,
        },
        // When the key was created. The server sends it with its own offset,
        // so its date is the server's day, as in usesByDay.
        created: {
            type: String,
            default: "",
        },
    },
    data: function () {
        return { width: DAYS * STEP - 1, height: 24 };
    },
    computed: {
        bars() {
            const uses = new Map(this.usesByDay.map((d) => [d.day, d.uses]));
            const end = new Date(this.today + "T00:00:00Z");
            const days = [];
            for (let ago = DAYS - 1; ago >= 0; ago--) {
                const date = new Date(end);
                date.setUTCDate(end.getUTCDate() - ago);
                const day = date.toISOString().slice(0, 10);
                const count = uses.get(day) || 0;
                days.push({ day, uses: count, label: this.dayLabel(day), before: count === 0 && day < this.created.slice(0, 10) });
            }
            const max = Math.max(1, ...days.map((d) => d.uses));
            // 3 px at least, so a quiet day stands out from the 1 px baseline
            return days.map((d) => ({ ...d, height: d.uses > 0 ? Math.max(3, Math.round((d.uses / max) * this.height)) : 0 }));
        },
        total() {
            return this.bars.reduce((sum, bar) => sum + bar.uses, 0);
        },
        summary() {
            if (this.total === 0) {
                return `No requests in the last ${DAYS} days`;
            }
            const busiest = this.bars.reduce((a, b) => (b.uses > a.uses ? b : a));
            return `${this.requests(this.total)} in the last ${DAYS} days, most on ${busiest.label} (${busiest.uses})`;
        },
    },
    created() {
        this.STEP = STEP;
    },
    methods: {
        requests(n) {
            return `${n.toLocaleString()} ${n === 1 ? "request" : "requests"}`;
        },
        dayLabel(day) {
            return new Date(day + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
        },
    },
};
</script>

<style scoped>
.usage {
    display: inline-flex;
    align-items: flex-end;
    gap: var(--space-2);
    line-height: 1.2;
}
/* Right-aligned, so the numbers of a list compare at a glance */
.count {
    min-inline-size: 3.5rem;
    text-align: end;
}
.baseline {
    stroke: var(--outline-variant);
    stroke-width: 1;
}
.hover {
    fill: transparent;
}
.bar {
    fill: var(--primary);
}
</style>
