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
                <span>New API key</span>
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
                    v-if="section.person"
                    class="cluster between gap-2 section-head"
                >
                    <div class="cluster gap-1">
                        <h2 class="section-title">{{ section.title }}</h2>
                        <small
                            v-if="section.signedIn"
                            class="muted"
                            data-cy="key-group-status"
                        >
                            · {{ section.keys.length === 0 ? "signed in, no keys" : "signed in" }}
                        </small>
                    </div>
                    <button
                        type="button"
                        class="btn btn-sm btn-filter"
                        data-cy="revoke-person"
                        @click="revokePerson(section)"
                    >
                        <i class="icon small">person_remove</i>
                        <span>Revoke access</span>
                    </button>
                </div>
                <!-- The columns' names, once, on the first keys' title line -->
                <div
                    v-if="(section.title && !section.person) || section === firstWithKeys"
                    class="key-head muted text-sm"
                    :class="{ columns: section === firstWithKeys, bare: section.person || !section.title }"
                >
                    <h2
                        v-if="!section.person && section.title"
                        class="section-title"
                    >
                        {{ section.title }}
                    </h2>
                    <template v-if="section === firstWithKeys">
                        <span class="key-can">Can do</span>
                        <span class="key-usage">Requests, 30 days</span>
                        <span class="key-used">Last used</span>
                        <span class="key-expires">Expires</span>
                    </template>
                </div>
                <div class="rows">
                    <div
                        v-for="key in section.keys"
                        :key="key.id"
                        class="card-row key-row opens"
                        :data-cy="'key-' + key.name"
                        @click="openRow($event, $router, editPath(key))"
                        @auxclick="openRow($event, $router, editPath(key))"
                    >
                        <div class="key-main">
                            <router-link
                                :to="editPath(key)"
                                class="row-name"
                                >{{ key.name }}</router-link
                            >
                            <!-- Logs, the audit log and build pages name a key by its ID -->
                            <code
                                class="muted key-id row-text"
                                data-tip="Key ID, as logs name the key"
                                data-cy="key-id"
                            >
                                {{ key.id }}
                            </code>
                        </div>
                        <div class="key-can text-sm">
                            <span
                                class="scopes"
                                data-cy="key-scope"
                                >{{ key.scopes.join(", ") }}</span
                            >
                            <span
                                class="narrow muted"
                                aria-hidden="true"
                                >·</span
                            >
                            <span
                                class="muted"
                                :data-tip="jobsTip(key)"
                                data-cy="key-jobs"
                                >{{ jobsSummary(key) }}</span
                            >
                        </div>
                        <div class="key-usage text-sm">
                            <KeyUsageChart
                                v-if="today"
                                :uses-by-day="key.usesByDay || []"
                                :uses="key.uses || 0"
                                :today="today"
                                :created="key.createdAt"
                            />
                        </div>
                        <!-- Without the columns' names, on a narrow window, the
                             facts name themselves -->
                        <div
                            class="key-used text-sm"
                            :class="{ attention: isUnused(key) }"
                            data-cy="key-last-used"
                        >
                            <template v-if="key.lastUsedAt"><span class="narrow">Used </span><TimeAgo :at="key.lastUsedAt" /></template>
                            <template v-else>Never<span class="narrow"> used</span></template>
                        </div>
                        <div
                            class="key-expires text-sm"
                            :class="{ attention: expiresSoon(key), 'error-text': expiresSoon(key), muted: !key.expiresAt }"
                            data-cy="key-expiry"
                        >
                            <span
                                v-if="isExpired(key)"
                                :data-tip="exact(key.expiresAt)"
                                >Expired</span
                            >
                            <template v-else-if="key.expiresAt"><span class="narrow">Expires </span><TimeAgo :at="key.expiresAt" /></template>
                            <template v-else>Never<span class="narrow"> expires</span></template>
                        </div>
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
import { dateTime } from "@/analytics.js";
import { ask } from "@/ask.js";
import KeyUsageChart from "@/components/KeyUsageChart.vue";
import TimeAgo from "@/components/TimeAgo.vue";
import SearchField from "@/components/ui/SearchField.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { keepPlace, position, takePlace } from "@/places.js";
import { queryState, text } from "@/queryState.js";
import { openRow } from "@/rows.js";
import { escapeHtml } from "@/store/utils";
import axios from "axios";

const DAY = 86400e3;
// When a key stands out: it expires within so many days, or nobody used it
// for so many
const SOON_DAYS = 14;
const UNUSED_DAYS = 30;

export default {
    components: { KeyUsageChart, SearchField, TimeAgo, UiMenu },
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
                sections.push({ id: "admin-password", person: "", title: "Created with the admin password", keys: byPassword });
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
        firstWithKeys() {
            return this.sections.find((section) => section.keys.length > 0);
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
        // "test_* and 9 jobs": the tip has the others
        jobsSummary({ allJobs, jobs, patterns }) {
            if (allJobs) {
                return "All jobs";
            }
            const some = patterns.slice(0, 2).join(", ") + (patterns.length > 2 ? ` +${patterns.length - 2}` : "");
            return [some, jobs.length > 1 ? `${jobs.length} jobs` : jobs[0]].filter(Boolean).join(" and ");
        },
        jobsTip({ allJobs, jobs, patterns }) {
            const all = [...patterns, ...jobs];
            if (allJobs || all.length < 2) {
                return null;
            }
            return all.slice(0, 20).join(", ") + (all.length > 20 ? ` and ${all.length - 20} more` : "");
        },
        exact(at) {
            return dateTime(at);
        },
        isExpired(key) {
            return Boolean(key.expiresAt) && new Date(key.expiresAt) <= new Date();
        },
        // Soon, or already
        expiresSoon(key) {
            return Boolean(key.expiresAt) && new Date(key.expiresAt) - new Date() < SOON_DAYS * DAY;
        },
        // Nobody may need it any more
        isUnused(key) {
            return !key.lastUsedAt || new Date() - new Date(key.lastUsedAt) > UNUSED_DAYS * DAY;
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

/* Every column but the name has a fixed width, so the keys of all people line
   up, under the headings above the first ones */
.key-row,
.key-head.columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 12.5rem 12rem 7rem 7rem 36px;
    grid-template-areas: "main can usage used expires actions";
    align-items: center;
    column-gap: var(--space-4);
}

.key-row {
    min-block-size: 58px;
    padding: 8px 12px 8px 16px;
    line-height: 1.4;
}

.key-head {
    padding-inline: var(--space-1) 12px;
    margin-block-end: var(--space-2);
}

.key-head .section-title {
    grid-area: main;
}

.key-main {
    grid-area: main;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}

.key-can {
    grid-area: can;
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    overflow-wrap: anywhere;
}

.scopes {
    flex: none;
}

.key-usage {
    grid-area: usage;
}

.key-used {
    grid-area: used;
}

.key-expires {
    grid-area: expires;
}

.row-actions {
    grid-area: actions;
}

.attention {
    font-weight: 600;
}

/* One click selects the whole ID, to copy it */
.key-id {
    font-size: 12px;
    user-select: all;
}

.narrow {
    display: none;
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

/* Narrow: two lines, the facts under the name and the requests */
@media (max-width: 1100px) {
    .key-row {
        grid-template-columns: minmax(0, 1fr) auto auto 36px;
        grid-template-areas:
            "main usage usage actions"
            "can used expires actions";
        row-gap: 2px;
    }
    .key-head.columns {
        display: block;
    }
    .key-head.bare,
    .key-head > span {
        display: none;
    }
    .key-main,
    .key-can {
        flex-flow: row wrap;
        gap: 0 var(--space-2);
        align-items: baseline;
    }
    .key-can {
        flex-wrap: nowrap;
    }
    .key-usage {
        justify-self: end;
    }
    .narrow {
        display: inline;
        white-space: pre;
    }
}

/* Phone: the ID is on the key's page, and the expiry shows once it matters */
@media (max-width: 600px) {
    .key-row {
        grid-template-columns: auto minmax(0, 1fr) 36px;
        grid-template-areas:
            "main main actions"
            "can can actions"
            "usage used used"
            "expires expires expires";
        column-gap: var(--space-3);
        padding: 10px 8px 10px 14px;
    }
    .key-id,
    .key-expires:not(.attention) {
        display: none;
    }
    .key-usage {
        justify-self: start;
    }
}
</style>
