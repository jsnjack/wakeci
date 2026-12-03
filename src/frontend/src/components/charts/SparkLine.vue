<template>
    <span
        class="spark"
        :class="{ fluid }"
    >
        <svg
            v-if="drawWidth"
            :width="drawWidth"
            :height="height"
            aria-hidden="true"
        >
            <line
                v-if="baseline !== null"
                class="base"
                x1="0"
                :x2="drawWidth"
                :y1="baseline"
                :y2="baseline"
            />
            <path
                v-for="(d, i) in bands"
                :key="'band' + i"
                class="band"
                :d="d"
            />
            <path
                v-for="(d, i) in areas"
                :key="'area' + i"
                class="area"
                :d="d"
            />
            <path
                class="line"
                :d="line"
            />
            <circle
                v-if="last"
                class="dot"
                :cx="last.x"
                :cy="last.y"
                r="2.5"
            />
        </svg>
    </span>
</template>

<script>
// SparkLine shows how a measure went over the days, with no axis; what it
// sits in names the measure and its value. It scales from zero unless given
// min, so a small change looks small: scaling from the lowest value drew a
// change of two seconds as a cliff. upper adds a band up to it, such as the
// 95th percentile above the median. fluid takes the width of its element
export default {
    props: {
        // Numbers, null for days without a value
        values: {
            type: Array,
            required: true,
        },
        // The band's top for each value, null where there is none
        upper: {
            type: Array,
            default: null,
        },
        // The bottom of the scale; null scales from zero
        min: {
            type: Number,
            default: null,
        },
        // The top of the scale; null takes the highest value
        max: {
            type: Number,
            default: null,
        },
        // Fills the area under the line
        area: {
            type: Boolean,
            default: false,
        },
        fluid: {
            type: Boolean,
            default: false,
        },
        width: {
            type: Number,
            default: 96,
        },
        height: {
            type: Number,
            default: 24,
        },
    },
    data() {
        return { measured: 0 };
    },
    computed: {
        drawWidth() {
            return this.fluid ? this.measured : this.width;
        },
        known() {
            return this.values.filter((v) => this.has(v));
        },
        lo() {
            return this.min === null ? 0 : this.min;
        },
        hi() {
            if (this.max !== null) {
                return this.max;
            }
            const tops = (this.upper || []).filter((v) => this.has(v));
            return Math.max(this.lo, ...this.known, ...tops);
        },
        // The parts of the line between days without a value, as indexes
        runs() {
            const runs = [];
            let run = [];
            this.values.forEach((v, i) => {
                if (this.has(v)) {
                    run.push(i);
                } else if (run.length) {
                    runs.push(run);
                    run = [];
                }
            });
            if (run.length) {
                runs.push(run);
            }
            return runs;
        },
        line() {
            return this.runs.map((run) => `M${run.map((i) => this.point(i, this.values[i])).join("L")}`).join("");
        },
        areas() {
            if (!this.area) {
                return [];
            }
            const bottom = this.y(this.lo).toFixed(1);
            return this.runs
                .filter((run) => run.length > 1)
                .map(
                    (run) =>
                        `M${this.x(run[0]).toFixed(1)} ${bottom}L${run.map((i) => this.point(i, this.values[i])).join("L")}L${this.x(run[run.length - 1]).toFixed(1)} ${bottom}Z`,
                );
        },
        bands() {
            if (!this.upper) {
                return [];
            }
            return this.runs
                .map((run) => run.filter((i) => this.has(this.upper[i])))
                .filter((run) => run.length > 1)
                .map((run) => {
                    const top = run.map((i) => this.point(i, this.upper[i]));
                    const bottom = [...run].reverse().map((i) => this.point(i, this.values[i]));
                    return `M${top.join("L")}L${bottom.join("L")}Z`;
                });
        },
        last() {
            for (let i = this.values.length - 1; i >= 0; i--) {
                if (this.has(this.values[i])) {
                    return { x: this.x(i), y: this.y(this.values[i]) };
                }
            }
            return null;
        },
        baseline() {
            return this.lo === 0 ? this.y(0) : null;
        },
    },
    mounted() {
        if (!this.fluid) {
            return;
        }
        this.measured = Math.round(this.$el.getBoundingClientRect().width);
        this.resizeObserver = new ResizeObserver((entries) => {
            const width = Math.round(entries[0].contentRect.width);
            if (width > 0 && width !== this.measured) {
                this.measured = width;
            }
        });
        this.resizeObserver.observe(this.$el);
    },
    beforeUnmount() {
        this.resizeObserver?.disconnect();
    },
    methods: {
        has(v) {
            return v !== null && v !== undefined;
        },
        x(i) {
            return 3 + (i * (this.drawWidth - 6)) / Math.max(1, this.values.length - 1);
        },
        y(v) {
            const span = this.hi - this.lo || 1;
            const clamped = Math.min(this.hi, Math.max(this.lo, v));
            return this.height - 2 - ((clamped - this.lo) / span) * (this.height - 5);
        },
        point(i, v) {
            return `${this.x(i).toFixed(1)} ${this.y(v).toFixed(1)}`;
        },
    },
};
</script>

<style scoped>
.spark {
    display: inline-block;
    vertical-align: middle;
    line-height: 0;
}
.spark.fluid {
    display: block;
    inline-size: 100%;
}
svg {
    display: block;
    overflow: visible;
}
.line {
    fill: none;
    stroke: var(--chart-1);
    stroke-width: 1.5;
    stroke-linejoin: round;
    stroke-linecap: round;
}
.area {
    fill: color-mix(in srgb, var(--chart-1) 14%, transparent);
}
.band {
    fill: color-mix(in srgb, var(--chart-1) 20%, transparent);
}
.base {
    stroke: var(--outline-variant);
    stroke-width: 1;
}
.dot {
    fill: var(--chart-1);
}
</style>
