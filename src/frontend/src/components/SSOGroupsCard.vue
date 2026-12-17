<template>
    <section
        v-if="loaded"
        class="stack gap-3"
        data-cy="sso-groups"
    >
        <div class="cluster between gap-2">
            <h2>SSO groups</h2>
            <router-link
                to="/settings/groups/new"
                class="btn btn-primary"
                data-cy="add-group"
            >
                <i class="icon small">group_add</i>
                <span>Add group</span>
            </router-link>
        </div>
        <p class="muted">
            People sign in with single sign-on if the identity provider says they are in one of these groups. Names are matched ignoring case, and someone in
            several groups gets the permissions of all of them. People in none of them can sign in only if you allow it below.
        </p>
        <p
            v-if="!ssoEnabled"
            class="notice"
            data-cy="sso-not-set-up"
        >
            Single sign-on isn't set up on this server. Groups take effect once <code>sso.idpmetadata</code> is set in Wakefile.yaml.
        </p>

        <div class="rows">
            <div
                v-for="group in groups"
                :key="group.name"
                class="card-row group opens"
                :data-cy="'group-' + group.name"
                @click="openRow($event, $router, editOf(group))"
                @auxclick="openRow($event, $router, editOf(group))"
            >
                <i class="icon muted wide-only">group</i>
                <div class="details stack gap-1">
                    <div class="cluster gap-2">
                        <router-link
                            :to="editOf(group)"
                            class="row-name"
                            >{{ group.name }}</router-link
                        >
                        <span
                            v-for="scope in group.scopes"
                            :key="scope"
                            class="scope text-sm"
                            :data-cy="'group-scope-' + scope"
                        >
                            {{ scope }}
                        </span>
                    </div>
                    <small class="muted">
                        <span
                            :title="jobsSummary(group)"
                            data-cy="group-jobs"
                        >
                            {{ jobsSummary(group) }}
                        </span>
                        ·
                        <router-link
                            v-if="group.signedIn > 0"
                            to="/keys"
                            title="People with a current session in this group; the API keys page signs them out"
                            data-cy="group-signed-in"
                        >
                            {{ group.signedIn }} signed in
                        </router-link>
                        <span
                            v-else
                            data-cy="group-signed-in"
                            >nobody signed in</span
                        >
                        ·
                        <span :title="new Date(group.updatedAt).toLocaleString()">Changed {{ ago(group.updatedAt) }}</span>
                    </small>
                </div>
                <div class="row-actions">
                    <UiMenu
                        :label="`More for ${group.name}`"
                        cy="group-menu"
                    >
                        <router-link
                            :to="editOf(group)"
                            role="menuitem"
                            data-cy="edit-group"
                        >
                            <i class="icon">edit</i> Edit
                        </router-link>
                        <button
                            type="button"
                            role="menuitem"
                            class="danger"
                            data-cy="remove-group"
                            @click="remove(group)"
                        >
                            <i class="icon">delete</i> Remove
                        </button>
                    </UiMenu>
                </div>
            </div>

            <div
                v-if="groups.length === 0"
                class="empty stack gap-1"
                data-cy="no-groups"
            >
                <i class="icon large muted">groups</i>
                <b>No groups yet</b>
                <p class="muted">
                    {{
                        noGroup
                            ? "Everyone who signs in gets the permissions of people in no group."
                            : "Nobody can sign in with single sign-on until you add one or allow people in no group."
                    }}
                </p>
            </div>

            <div
                class="card-row group opens"
                data-cy="no-group"
                @click="openRow($event, $router, '/settings/no-group')"
                @auxclick="openRow($event, $router, '/settings/no-group')"
            >
                <i class="icon muted wide-only">person</i>
                <div class="details stack gap-1">
                    <div class="cluster gap-2">
                        <router-link
                            to="/settings/no-group"
                            class="row-name"
                            >Everyone else</router-link
                        >
                        <template v-if="noGroup">
                            <span
                                v-for="scope in noGroup.scopes"
                                :key="scope"
                                class="scope text-sm"
                                :data-cy="'no-group-scope-' + scope"
                            >
                                {{ scope }}
                            </span>
                        </template>
                    </div>
                    <small
                        v-if="noGroup"
                        class="muted"
                    >
                        <span data-cy="no-group-jobs">{{ jobsSummary(noGroup) }}</span>
                        ·
                        <router-link
                            v-if="noGroup.signedIn > 0"
                            to="/keys"
                            title="People with a current session in none of the groups; the API keys page signs them out"
                            data-cy="no-group-signed-in"
                        >
                            {{ noGroup.signedIn }} signed in
                        </router-link>
                        <span
                            v-else
                            data-cy="no-group-signed-in"
                            >nobody signed in</span
                        >
                        ·
                        <span :title="new Date(noGroup.updatedAt).toLocaleString()">Changed {{ ago(noGroup.updatedAt) }}</span>
                    </small>
                    <small
                        v-else
                        class="muted"
                        data-cy="no-group-off"
                        >Can't sign in. Allow it to give people whose groups match none above permissions of their own.</small
                    >
                </div>
                <div class="row-actions">
                    <UiMenu
                        v-if="noGroup"
                        label="More for everyone else"
                        cy="no-group-menu"
                    >
                        <router-link
                            to="/settings/no-group"
                            role="menuitem"
                            data-cy="edit-no-group"
                        >
                            <i class="icon">edit</i> Edit
                        </router-link>
                        <button
                            type="button"
                            role="menuitem"
                            class="danger"
                            data-cy="turn-off-no-group"
                            @click="turnOff"
                        >
                            <i class="icon">block</i> Turn off
                        </button>
                    </UiMenu>
                    <router-link
                        v-else
                        to="/settings/no-group"
                        class="btn btn-sm btn-outline btn-ghost"
                        aria-label="Allow everyone else"
                        data-cy="allow-no-group"
                    >
                        <i class="icon small">login</i>
                        <span>Allow</span>
                    </router-link>
                </div>
            </div>
        </div>
    </section>
</template>

<script>
import { ask } from "@/ask.js";
import UiMenu from "@/components/ui/UiMenu.vue";
import { openRow } from "@/rows.js";
import { escapeHtml } from "@/store/utils";
import axios from "axios";
import TimeAgo from "javascript-time-ago";
import en from "javascript-time-ago/locale/en.json";

TimeAgo.addLocale(en);
const timeAgo = new TimeAgo("en-US");

// SSOGroupsCard lets the admin password add, change and remove the single
// sign-on groups. SettingsView shows it to the admin password only, and the
// API refuses everyone else.
export default {
    components: { UiMenu },
    data: function () {
        return {
            groups: [],
            // The rule for people in none of the groups, null while they
            // can't sign in
            noGroup: null,
            ssoEnabled: true,
            loaded: false,
        };
    },
    mounted() {
        this.fetch();
    },
    methods: {
        openRow,
        editOf(group) {
            return { name: "groupEdit", params: { name: group.name } };
        },
        fetch() {
            return axios
                .get("/api/groups/")
                .then((response) => {
                    this.groups = response.data.groups || [];
                    this.noGroup = response.data.noGroup || null;
                    this.ssoEnabled = response.data.ssoEnabled === true;
                    this.loaded = true;
                })
                .catch(() => {});
        },
        async remove(group) {
            const yes = await ask({
                title: `Remove ${group.name}?`,
                text: "Its members lose these permissions at once and can't sign in unless another group lets them.",
                action: "Remove",
                cy: "remove-group-confirm",
            });
            if (!yes) {
                return;
            }
            axios
                .delete(`/api/groups/${encodeURIComponent(group.name)}`)
                .then(() => {
                    this.$notify({ text: `${escapeHtml(group.name)} can no longer sign in`, type: "primary" });
                    this.fetch();
                })
                .catch(() => {});
        },
        async turnOff() {
            const yes = await ask({
                title: "Turn off sign-in for everyone else?",
                text: "People in none of the groups can't sign in any more, and those signed in lose these permissions at once.",
                action: "Turn off",
                cy: "turn-off-no-group-confirm",
            });
            if (!yes) {
                return;
            }
            axios
                .delete("/api/nogroup")
                .then(() => {
                    this.$notify({ text: "People in no group can no longer sign in", type: "primary" });
                    this.fetch();
                })
                .catch(() => {});
        },
        jobsSummary(group) {
            if (group.allJobs) {
                return "All jobs";
            }
            return [...group.jobs, ...group.patterns].join(", ");
        },
        ago(date) {
            return timeAgo.format(new Date(date));
        },
    },
};
</script>

<style scoped>
.notice {
    padding: var(--space-3);
    border-inline-start: 3px solid var(--primary);
    border-radius: var(--radius-control);
    background-color: var(--surface-container);
}

.notice code {
    padding: 1px 5px;
    border-radius: 4px;
    background-color: var(--surface-container-high);
}

.group {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
}

/* So long names and several scopes wrap instead of pushing the buttons off a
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

.empty {
    align-items: center;
    padding: var(--space-6) 0;
    text-align: center;
}

@media (max-width: 600px) {
    .wide-only {
        display: none;
    }
}
</style>
