<template>
    <form
        v-if="ready"
        ref="form"
        class="ui group-edit stack gap-4"
        novalidate
        @submit.prevent="save"
    >
        <div
            v-if="isNew"
            class="form-field"
        >
            <label
                class="label-text"
                for="group-name"
                >Group name</label
            >
            <input
                id="group-name"
                ref="nameInput"
                v-model="name"
                class="input"
                :class="{ invalid: nameError !== '' }"
                type="text"
                maxlength="200"
                data-cy="group-name"
                @input="nameError = ''"
            />
            <span
                v-if="nameError"
                class="hint error-text"
                >{{ nameError }}</span
            >
            <span
                v-else
                class="hint"
                >As the identity provider names it, for example Service Team. Case doesn't matter.</span
            >
        </div>
        <p v-else-if="noGroup">
            What people in <b data-cy="group-title">none of the groups</b> may do when they sign in with single sign-on. Members of a group get only their
            groups' permissions. A change applies to their next request.
        </p>
        <p v-else>
            What members of <b data-cy="group-title">{{ name }}</b> may do. A change applies to their next request.
        </p>

        <AccessPicker
            :key="filled"
            ref="access"
            v-model="grant"
            cy-prefix="group"
        />

        <p
            v-if="noGroup && grant.scopes.includes('write')"
            class="warning"
            data-cy="no-group-write-warning"
        >
            With write, anyone the identity provider lets in who is in none of the groups can change jobs, and so run commands on this server.
        </p>

        <SaveBar
            v-if="existed"
            :dirty="dirty"
            :saving="saving"
            cy="save-group"
            @undo="undoChanges"
        />
        <div
            v-else
            class="cluster end gap-2"
        >
            <router-link
                to="/settings"
                class="btn btn-ghost"
            >
                Cancel
            </router-link>
            <button
                type="submit"
                class="btn btn-primary"
                data-cy="save-group"
                :disabled="saving"
            >
                {{ isNew ? "Add group" : "Allow" }}
            </button>
        </div>
    </form>
</template>

<script>
import AccessPicker from "@/components/AccessPicker.vue";
import SaveBar from "@/components/ui/SaveBar.vue";
import { formPage } from "@/form.js";
import { appendGrant, escapeHtml, grantValues } from "@/store/utils";
import axios from "axios";

// GroupEditView adds a single sign-on group, or changes what one may do
export default {
    components: { AccessPicker, SaveBar },
    mixins: [formPage],
    props: {
        // Empty for a new group
        groupName: {
            type: String,
            default: "",
        },
        // The rule for people in none of the groups instead of a group
        noGroup: {
            type: Boolean,
            default: false,
        },
    },
    data: function () {
        return {
            name: this.groupName,
            grant: { scopes: ["read"], allJobs: false, jobs: [], patterns: [] },
            // A group being changed is shown once it is loaded, so the
            // picker starts from its permissions
            ready: this.groupName === "" && !this.noGroup,
            nameError: "",
            // Whether it changes a rule that is set, instead of adding one
            existed: this.groupName !== "",
            // Filling the form again starts the picker again
            filled: 0,
        };
    },
    computed: {
        isNew() {
            return this.groupName === "" && !this.noGroup;
        },
    },
    mounted() {
        this.$store.commit(
            "SET_CURRENT_PAGE",
            this.isNew ? "New SSO group" : this.noGroup ? "Everyone else" : { title: this.groupName, tab: `${this.groupName}: edit group` },
        );
        if (this.noGroup) {
            axios
                .get("/api/groups/")
                .then((response) => {
                    const rule = response.data.noGroup;
                    this.existed = Boolean(rule);
                    // Read on all jobs is where most start
                    this.grant = rule
                        ? { scopes: rule.scopes, allJobs: rule.allJobs, jobs: rule.jobs, patterns: rule.patterns }
                        : { scopes: ["read"], allJobs: true, jobs: [], patterns: [] };
                    this.ready = true;
                    this.markSaved();
                })
                .catch(() => {});
            return;
        }
        if (this.isNew) {
            this.$nextTick(() => this.$refs.nameInput.focus());
            this.markSaved();
            return;
        }
        axios
            .get("/api/groups/")
            .then((response) => {
                const wanted = this.groupName.toLowerCase();
                const group = (response.data.groups || []).find((g) => g.name.toLowerCase() === wanted);
                if (!group) {
                    this.$notify({ text: `There is no group ${escapeHtml(this.groupName)}`, type: "error" });
                    this.$router.replace("/settings");
                    return;
                }
                this.name = group.name;
                this.grant = { scopes: group.scopes, allJobs: group.allJobs, jobs: group.jobs, patterns: group.patterns };
                this.ready = true;
                this.markSaved();
            })
            .catch(() => {});
    },
    methods: {
        formValues() {
            return { name: this.name, ...grantValues(this.grant) };
        },
        setForm({ name, ...grant }) {
            this.name = name;
            this.grant = grant;
            this.filled++;
        },
        save() {
            this.nameError = this.isNew && this.name.trim() === "" ? "Enter the group's name" : "";
            // Both, so every mistake shows at once
            const accessValid = this.$refs.access.validate();
            if (this.saving || this.nameError !== "" || !accessValid) {
                return;
            }
            const values = this.formValues();
            const data = new URLSearchParams();
            if (this.isNew) {
                data.append("name", this.name.trim());
            }
            appendGrant(data, this.grant);
            const url = this.noGroup ? "/api/nogroup" : this.isNew ? "/api/groups/" : `/api/groups/${encodeURIComponent(this.name)}`;
            // Until the response arrives, so a double click can't add it twice
            this.saving = true;
            axios
                .post(url, data)
                .then((response) => {
                    const text = this.noGroup ? "People in no group can sign in" : `${escapeHtml(response.data.name)} saved`;
                    this.$notify({ text, type: "primary" });
                    this.markSaved(values);
                    if (!this.existed) {
                        this.$router.push("/settings");
                    }
                })
                .catch(() => {})
                .finally(() => {
                    this.saving = false;
                });
        },
    },
};
</script>

<style scoped>
.warning {
    padding: var(--space-3);
    border-inline-start: 3px solid var(--error);
    border-radius: var(--radius-control);
    background-color: var(--surface-container);
}

.input.invalid {
    border-color: var(--error);
}

.error-text {
    color: var(--error);
}
</style>
