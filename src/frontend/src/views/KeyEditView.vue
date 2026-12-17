<template>
    <form
        v-if="key"
        ref="form"
        class="ui key-edit stack gap-4"
        novalidate
        @submit.prevent="save"
    >
        <label class="form-field">
            <span class="label-text">Name</span>
            <input
                id="key-name"
                ref="nameInput"
                v-model="name"
                class="input"
                :class="{ invalid: nameError }"
                type="text"
                maxlength="100"
                data-cy="key-name"
                :aria-invalid="nameError ? 'true' : null"
                @input="nameError = false"
            />
            <span
                v-if="nameError"
                class="hint error-text"
                >Give the key a name</span
            >
        </label>

        <p
            class="muted text-sm"
            data-cy="key-facts"
        >
            <code>{{ key.id }}</code>
            ·
            <TimeAgo
                :at="key.createdAt"
                before="Created"
            />
            {{ key.createdBy ? `by ${key.createdBy}` : "with the admin password" }}
            <template v-if="key.updatedAt">
                ·
                <TimeAgo
                    :at="key.updatedAt"
                    before="Changed"
                />
                {{ key.updatedBy ? `by ${key.updatedBy}` : "with the admin password" }}
            </template>
            ·
            <TimeAgo
                v-if="key.expiresAt"
                :at="key.expiresAt"
                :before="new Date(key.expiresAt) > new Date() ? 'Expires' : 'Expired'"
            />
            <template v-else>Never expires</template>
            · {{ (key.uses || 0).toLocaleString() }} {{ key.uses === 1 ? "request" : "requests" }}
        </p>

        <p data-cy="key-edit-note">Changes apply from the key's next request. To add scopes or change the expiry, create a new key.</p>

        <AccessPicker
            :key="filled"
            ref="access"
            v-model="grant"
            :scope-names="key.scopes"
            :all-jobs-hint="auth.admin ? undefined : 'All jobs your groups allow, including jobs added later'"
        />

        <SaveBar
            :dirty="dirty"
            :saving="saving"
            cy="save-key"
            @undo="undoChanges"
        />
    </form>
</template>

<script>
import AccessPicker from "@/components/AccessPicker.vue";
import TimeAgo from "@/components/TimeAgo.vue";
import SaveBar from "@/components/ui/SaveBar.vue";
import { formPage } from "@/form.js";
import { appendGrant, escapeHtml, grantValues } from "@/store/utils";
import axios from "axios";
import vuex from "vuex";

// KeyEditView renames an API key, changes its jobs and removes scopes
export default {
    components: { AccessPicker, SaveBar, TimeAgo },
    mixins: [formPage],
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
            // Filling the form again starts the picker again
            filled: 0,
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
                this.showName(key.name);
                this.markSaved();
                this.$nextTick(() => this.$refs.nameInput.focus());
            })
            .catch(() => {});
    },
    methods: {
        showName(name) {
            this.$store.commit("SET_CURRENT_PAGE", { title: name, tab: `${name}: edit` });
        },
        formValues() {
            return { name: this.name, ...grantValues(this.grant) };
        },
        setForm({ name, ...grant }) {
            this.name = name;
            this.grant = grant;
            this.nameError = false;
            this.filled++;
        },
        save() {
            this.nameError = this.name.trim() === "";
            // Both, so every mistake shows at once
            const accessValid = this.$refs.access.validate();
            if (this.saving || this.nameError || !accessValid) {
                return;
            }
            const values = this.formValues();
            const data = new URLSearchParams();
            data.append("name", this.name.trim());
            appendGrant(data, this.grant);
            // Until the response arrives, so a double click sends one change
            this.saving = true;
            axios
                .post(`/api/keys/${encodeURIComponent(this.keyId)}`, data)
                .then((response) => {
                    this.$notify({ text: `${escapeHtml(response.data.name)} saved`, type: "primary" });
                    // The server cuts the spaces around it
                    if (this.name === values.name) {
                        this.name = response.data.name;
                    }
                    const { updatedAt, updatedBy } = response.data;
                    this.key = { ...this.key, updatedAt, updatedBy };
                    this.markSaved({ ...values, name: response.data.name });
                    this.showName(response.data.name);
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
.input.invalid {
    border-color: var(--error);
}

.error-text {
    color: var(--error);
}
</style>
