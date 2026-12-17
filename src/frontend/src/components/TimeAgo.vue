<template>
    <time
        v-if="text"
        :datetime="at"
        :data-tip="exact"
        >{{ before ? `${before} ` : "" }}{{ text }}</time
    >
</template>

<script>
import { ago, dateTime } from "@/analytics.js";
import { ref } from "vue";

// One clock moves every time on the page on
const now = ref(Date.now());
setInterval(() => (now.value = Date.now()), 30000);

// TimeAgo is a time as "5 minutes ago", with the exact one under the
// pointer, and stays right while the page is open
export default {
    props: {
        // As the API writes it
        at: {
            type: String,
            default: "",
        },
        // A word before it, such as "Created"
        before: {
            type: String,
            default: "",
        },
        // "5m ago", for little room
        short: {
            type: Boolean,
            default: false,
        },
    },
    computed: {
        text() {
            return now.value && ago(this.at, this.short);
        },
        exact() {
            return dateTime(this.at) || null;
        },
    },
};
</script>
