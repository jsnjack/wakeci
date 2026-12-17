<template>
    <div class="ui keys-page stack gap-3">
        <div class="cluster between gap-2">
            <SearchField
                v-if="admin && (people.length > 4 || search)"
                v-model="search"
                class="key-search"
                label="Search people and keys"
                main
                cy="key-search"
            />
            <span v-else></span>
            <router-link
                to="/keys/new"
                class="btn btn-primary"
                data-cy="create-key-open"
            >
                <i class="icon small">add</i>
                <span>Create API key</span>
            </router-link>
        </div>

        <div
            class="stack gap-4"
            data-cy="keys-list"
        >
            <!-- The admin password sees every key, by who made it; anyone else sees their own -->
            <section
                v-for="section in sections"
                :key="section.id"
                :data-cy="'key-group-' + section.id"
            >
                <div
                    v-if="admin"
                    class="cluster between gap-2 section-head"
                >
                    <div>
                        <b>{{ section.title }}</b>
                        <small
                            v-if="section.signedIn"
                            class="muted"
                            data-cy="key-group-status"
                        >
                            · {{ section.keys.length === 0 ? "signed in, no keys" : "signed in" }}
                        </small>
                    </div>
                    <button
                        v-if="section.person"
                        type="button"
                        class="btn btn-sm btn-filter"
                        data-cy="revoke-person"
                        @click="revokePerson(section)"
                    >
                        <i class="icon small">person_remove</i>
                        <span>Revoke access</span>
                    </button>
                </div>
                <div class="rows">
                    <div
                        v-for="key in section.keys"
                        :key="key.id"
                        class="card-row key opens"
                        :data-cy="'key-' + key.name"
                        @click="openRow($event, $router, editPath(key))"
                        @auxclick="openRow($event, $router, editPath(key))"
                    >
                        <div class="details stack gap-1">
                            <div class="cluster gap-2">
                                <router-link
                                    :to="editPath(key)"
                                    class="row-name"
                                    >{{ key.name }}</router-link
                                >
                                <span
                                    v-for="scope in key.scopes"
                                    :key="scope"
                                    class="scope text-sm"
                                    data-cy="key-scope"
                                >
                                    {{ scope }}
                                </span>
                                <!-- Logs, the audit log and build pages name a key by its ID -->
                                <code
                                    class="muted key-id row-text"
                                    title="Key ID, as logs name the key"
                                    data-cy="key-id"
                                >
                                    {{ key.id }}
                                </code>
                            </div>
                            <small class="muted">
                                <span
                                    :title="jobsSummary(key)"
                                    data-cy="key-jobs"
                                >
                                    {{ jobsSummary(key) }}
                                </span>
                                ·
                                <span :title="formatDate(key.createdAt)">Created {{ ago(key.createdAt) }}</span>
                                <template v-if="key.updatedAt">
                                    ·
                                    <span
                                        :title="formatDate(key.updatedAt)"
                                        data-cy="key-updated"
                                    >
                                        Changed {{ ago(key.updatedAt) }} {{ key.updatedBy ? "by " + key.updatedBy : "with the admin password" }}
                                    </span>
                                </template>
                                ·
                                <span
                                    :title="formatDate(key.expiresAt)"
                                    data-cy="key-expiry"
                                >
                                    {{ expiryText(key) }}
                                </span>
                            </small>
                            <small class="muted stats">
                                <span
                                    :title="formatDate(key.lastUsedAt)"
                                    data-cy="key-last-used"
                                >
                                    {{ key.lastUsedAt ? "Used " + ago(key.lastUsedAt) : "Never used" }}
                                </span>
                                ·
                                <span data-cy="key-uses">{{ (key.uses || 0).toLocaleString() }} {{ key.uses === 1 ? "request" : "requests" }}</span>
                                <KeyUsageChart
                                    v-if="today && key.uses > 0"
                                    :uses-by-day="key.usesByDay || []"
                                    :today="today"
                                    :created="key.createdAt"
                                />
                            </small>
                        </div>
                        <span
                            v-if="isExpired(key)"
                            class="error-text"
                        >
                            Expired
                        </span>
                        <div class="row-actions">
                            <UiMenu
                                :label="`More for ${key.name}`"
                                cy="key-menu"
                            >
                                <router-link
                                    :to="editPath(key)"
                                    role="menuitem"
                                    data-cy="edit-key"
                                >
                                    <i class="icon">edit</i> Edit
                                </router-link>
                                <button
                                    type="button"
                                    role="menuitem"
                                    class="danger"
                                    data-cy="revoke-key"
                                    @click="revoke(key)"
                                >
                                    <i class="icon">key_off</i> Revoke key
                                </button>
                            </UiMenu>
                        </div>
                    </div>
                </div>
            </section>

            <div
                v-if="sections.length === 0 && fetchingDone"
                class="keys-empty stack gap-2 muted"
            >
                <i class="icon large">key</i>
                <h2 v-if="search.trim() === ''">No API keys yet</h2>
                <h2 v-else>Nothing matches "{{ search.trim() }}"</h2>
                <p>Keys let scripts and other tools call the wakeci API.</p>
            </div>
            <div
                v-if="!fetchingDone"
                class="keys-empty"
            >
                <span class="status-ring keys-spinner"></span>
            </div>
        </div>
    </div>
</template>

<script>
import { ask } from "@/ask.js";
import KeyUsageChart from "@/components/KeyUsageChart.vue";
import SearchField from "@/components/ui/SearchField.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { keepPlace, position, takePlace } from "@/places.js";
import { queryState, text } from "@/queryState.js";
import { openRow } from "@/rows.js";
import { escapeHtml } from "@/store/utils";
import axios from "axios";
import TimeAgo from "javascript-time-ago";
import en from "javascript-time-ago/locale/en.json";

TimeAgo.addLocale(en);
const timeAgo = new TimeAgo("en-US");

export default {
    components: { KeyUsageChart, SearchField, UiMenu },
    mixins: [queryState({ search: { key: "q", default: "", parse: text } })],
    beforeRouteUpdate(to) {
        this.readQuery(to.query);
    },
    data: function () {
        return {
            keys: [],
            // The server's date, where the usage charts end
            today: "",
            // The admin password sees and revokes every key, an SSO user only their own
            admin: false,
            fetchingDone: false,
            // Everyone with a key or signed in with SSO, from the server
            people: [],
            // Lowercased emails of the people signed in with SSO
            signedIn: [],
            // Narrows the admin's list by person, key name or key ID
            search: "",
            ...takePlace(),
        };
    },
    computed: {
        // The keys by who made them for the admin password: those made with
        // the admin password, then each person, also people signed in
        // without keys, so they can be signed out. Anyone else gets their own
        // keys in one section without a heading.
        sections() {
            if (!this.admin) {
                return this.keys.length > 0 ? [{ id: "mine", person: "", title: "", keys: this.keys }] : [];
            }
            const sections = [];
            const byPassword = this.keys.filter((key) => key.createdBy === "");
            if (byPassword.length > 0) {
                sections.push({ id: "admin-password", person: "", title: "Made with the admin password", keys: byPassword });
            }
            for (const person of this.people) {
                const lower = person.toLowerCase();
                sections.push({
                    id: person,
                    person,
                    title: person,
                    keys: this.keys.filter((key) => key.createdBy.toLowerCase() === lower),
                    signedIn: this.signedIn.includes(lower),
                });
            }
            const search = this.search.trim().toLowerCase();
            if (search === "") {
                return sections;
            }
            // A person who matches keeps all their keys; otherwise only the
            // keys that match are shown, and sections without one go
            const keyMatches = (key) => key.name.toLowerCase().includes(search) || key.id.includes(search);
            return sections
                .map((section) => (section.person.toLowerCase().includes(search) ? section : { ...section, keys: section.keys.filter(keyMatches) }))
                .filter((section) => section.person.toLowerCase().includes(search) || section.keys.length > 0);
        },
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", "API keys");
        this.position = position();
        this.fetch();
    },
    beforeUnmount() {
        const { keys, today, admin, people, signedIn, fetchingDone } = this;
        keepPlace(this.position, { keys, today, admin, people, signedIn, fetchingDone });
    },
    methods: {
        openRow,
        editPath(key) {
            return `/keys/${encodeURIComponent(key.id)}/edit`;
        },
        fetch() {
            axios
                .get("/api/keys/")
                .then((response) => {
                    this.keys = response.data.keys || [];
                    this.today = response.data.today || "";
                    this.admin = response.data.admin;
                    this.people = response.data.people || [];
                    this.signedIn = response.data.signedIn || [];
                    this.fetchingDone = true;
                })
                .catch(() => {
                    this.fetchingDone = true;
                });
        },
        async revoke(key) {
            const yes = await ask({
                title: `Revoke ${key.name}?`,
                text: "Anything using it stops working at once.",
                action: "Revoke",
                cy: "revoke-key-confirm",
            });
            if (!yes) {
                return;
            }
            axios
                .delete("/api/keys/" + encodeURIComponent(key.id))
                .then(() => {
                    this.$notify({
                        text: `${escapeHtml(key.name)} revoked`,
                        type: "primary",
                    });
                    this.fetch();
                })
                .catch(() => {});
        },
        async revokePerson({ person, keys }) {
            const yes = await ask({
                title: `Revoke access for ${person}?`,
                text:
                    keys.length === 0
                        ? "This signs them out."
                        : `This signs them out and revokes their ${keys.length === 1 ? "key" : `${keys.length} keys`}. Anything using ${keys.length === 1 ? "it" : "them"} stops working at once.`,
                action: "Revoke access",
                cy: "revoke-person-confirm",
            });
            if (!yes) {
                return;
            }
            axios
                .delete("/api/keys/", { params: { createdBy: person } })
                .then((response) => {
                    this.$notify({
                        text: `Signed out ${escapeHtml(person)} and revoked ${response.data.keys} keys`,
                        type: "primary",
                    });
                    this.fetch();
                })
                .catch(() => {});
        },
        jobsSummary(key) {
            if (key.allJobs) {
                return "All jobs";
            }
            return [...key.jobs, ...key.patterns].join(", ");
        },
        isExpired(key) {
            return Boolean(key.expiresAt) && new Date(key.expiresAt) <= new Date();
        },
        expiryText(key) {
            if (!key.expiresAt) {
                return "Never expires";
            }
            return (this.isExpired(key) ? "Expired " : "Expires ") + this.ago(key.expiresAt);
        },
        ago(date) {
            return timeAgo.format(new Date(date));
        },
        formatDate(date) {
            return date ? new Date(date).toLocaleString() : "";
        },
    },
};
</script>

<style scoped>
.key-search {
    flex: 0 1 22rem;
}

.section-head {
    padding: 0 var(--space-1);
    margin-block-end: var(--space-2);
}

.key {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
}

/* So long names and several scopes wrap instead of pushing the button off a
   narrow screen */
.details {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}

.scope {
    padding: 0 var(--space-2);
    border-radius: 6px;
    background-color: var(--chip);
}

.stats {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0 var(--space-2);
}

/* One click selects the whole ID, to copy it */
.key-id {
    font-size: 0.85em;
    user-select: all;
}

.error-text {
    color: var(--error);
}

.keys-empty {
    align-items: center;
    padding: var(--space-8) 0;
    display: flex;
    flex-direction: column;
    text-align: center;
}

.keys-spinner {
    inline-size: 28px;
    block-size: 28px;
    --_c: var(--primary);
}
</style>
