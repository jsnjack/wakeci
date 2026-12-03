// queryState keeps a page's choices in its address, so a reload or a shared
// link shows the same view, and the page follows the address when only its
// query changes, as when the top bar's Analytics is clicked on a filtered
// page. fields maps each data property to its query key, its default and how
// to read it; a value equal to its default stays out of the address.
//
// The page calls readQuery(to.query) in its own beforeRouteUpdate, since Vue
// Router reads that guard from the component itself, not from its mixins.
// The mixin reads the address in created, before the page's first request:
// register the watchers that fetch again in mounted (this.$watch), or the
// values read from the address make them fetch twice.
export function queryState(fields) {
    const entries = Object.entries(fields);
    return {
        created() {
            this.readQuery(this.$route.query);
        },
        watch: Object.fromEntries(entries.map(([prop]) => [prop, "writeQuery"])),
        methods: {
            readQuery(query) {
                for (const [prop, field] of entries) {
                    const raw = query[field.key];
                    const value = typeof raw === "string" ? field.parse(raw) : undefined;
                    this[prop] = value === undefined ? field.default : value;
                }
            },
            writeQuery() {
                const query = {};
                for (const [prop, field] of entries) {
                    if (this[prop] !== field.default) {
                        query[field.key] = field.format ? field.format(this[prop]) : String(this[prop]);
                    }
                }
                if (this.$router.resolve({ query }).fullPath !== this.$route.fullPath) {
                    this.$router.replace({ query });
                }
            },
        },
    };
}

// The readers of fields: each returns undefined for a value it doesn't take,
// which leaves the default

// oneOf takes one of values, numbers included
export function oneOf(values) {
    return (raw) => values.find((value) => String(value) === raw);
}

// text takes any text
export function text(raw) {
    return raw;
}

// flag takes "1" as true; write it with format: flagFormat
export function flag(raw) {
    return raw === "1" ? true : undefined;
}

export function flagFormat() {
    return "1";
}

// sortField takes a table's order, a column key with "-" before it for
// descending, among keys
export function sortField(keys) {
    return (raw) => (keys.includes(raw.replace(/^-/, "")) ? raw : undefined);
}
