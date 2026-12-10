<template>
    <form
        v-if="key"
        novalidate
        @submit.prevent="save"
    >
        <div
            class="field label border"
            :class="{ invalid: nameError }"
        >
            <input
                id="key-name"
                ref="nameInput"
                v-model="name"
                type="text"
                maxlength="100"
                placeholder=" "
                data-cy="key-name"
                @input="nameError = false"
            />
            <label for="key-name">Name</label>
            <output
                v-if="nameError"
                class="invalid"
            >
                Give the key a name
            </output>
        </div>

        <p data-cy="key-edit-note">
            The token stays the same, and the change applies to the key's next request. Scopes can only be removed and the expiry stays: for more, create a new
            key.
        </p>

        <AccessPicker
            ref="access"
            v-model="grant"
            :scope-names="key.scopes"
            :all-jobs-hint="auth.admin ? undefined : 'All jobs your groups allow, including jobs added later'"
        />

        <nav class="right-align">
            <router-link
                to="/keys"
                class="button border"
            >
                Cancel
            </router-link>
            <button
                type="submit"
                data-cy="save-key"
                :disabled="saving"
            >
                Save
            </button>
        </nav>
    </form>
</template>

<script>
import AccessPicker from "@/components/AccessPicker.vue";
import { escapeHtml } from "@/store/utils";
import axios from "axios";
import vuex from "vuex";

// KeyEditView renames an API key, changes its jobs and removes scopes
export default {
    components: { AccessPicker },
    props: {
        keyId: {
            type: String,
            required: true,
        },
    },
    data: function () {
        return {
            // Shown once it is loaded, so the picker starts from its grant
            key: null,
            name: "",
            grant: null,
            nameError: false,
            saving: false,
        };
    },
    computed: {
        ...vuex.mapState(["auth"]),
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", "Edit API key");
        axios
            .get("/api/keys/")
            .then((response) => {
                const key = (response.data.keys || []).find((k) => k.id === this.keyId);
                if (!key) {
                    this.$notify({ text: "There is no such API key", type: "error" });
                    this.$router.replace("/keys");
                    return;
                }
                this.name = key.name;
                this.grant = { scopes: key.scopes, allJobs: key.allJobs, jobs: key.jobs || [], patterns: key.patterns || [] };
                this.key = key;
                this.$nextTick(() => this.$refs.nameInput.focus());
            })
            .catch(() => {});
    },
    methods: {
        save() {
            this.nameError = this.name.trim() === "";
            // Both, so every mistake shows at once
            const accessValid = this.$refs.access.validate();
            if (this.saving || this.nameError || !accessValid) {
                return;
            }
            const data = new URLSearchParams();
            data.append("name", this.name.trim());
            for (const scope of this.grant.scopes) {
                data.append("scope", scope);
            }
            data.append("allJobs", this.grant.allJobs ? "true" : "false");
            for (const job of this.grant.jobs) {
                data.append("job", job);
            }
            for (const pattern of this.grant.patterns) {
                data.append("pattern", pattern);
            }
            // Until the response arrives, so a double click sends one change
            this.saving = true;
            axios
                .post(`/api/keys/${encodeURIComponent(this.keyId)}`, data)
                .then((response) => {
                    this.$notify({ text: `${escapeHtml(response.data.name)} saved`, type: "primary" });
                    this.$router.push("/keys");
                })
                .catch(() => {})
                .finally(() => {
                    this.saving = false;
                });
        },
    },
};
</script>
