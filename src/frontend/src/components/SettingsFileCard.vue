<template>
    <section
        class="stack gap-3"
        data-cy="settings-file"
    >
        <h2 class="section-title">Settings file</h2>
        <p class="muted">
            The settings on this page, the SSO groups and people in no group as YAML, for a backup, review in git or another server. Importing a file sets what
            it has; the password and API keys are never in it. On a stopped server: <code>wakeci --import-settings file.yaml</code>.
        </p>
        <div class="cluster gap-2">
            <a
                class="btn btn-outline btn-ghost"
                href="/api/settings/export"
                download
                data-cy="settings-download"
            >
                <i class="icon small">download</i>
                <span>Download</span>
            </a>
            <button
                type="button"
                class="btn btn-outline btn-ghost"
                data-cy="settings-import"
                @click="$refs.file.click()"
            >
                <i class="icon small">upload</i>
                <span>Import</span>
            </button>
            <input
                ref="file"
                type="file"
                accept=".yaml,.yml,application/yaml,text/yaml"
                hidden
                data-cy="settings-import-file"
                @change="choose"
            />
        </div>
    </section>
</template>

<script>
import { ask } from "@/ask.js";
import axios from "axios";

// How the notification names what an import set
const names = {
    concurrentBuilds: "concurrent builds",
    buildHistorySize: "builds to preserve",
    apiKeyRate: "API key steady rate",
    apiKeyBurst: "API key burst size",
    ssoGroups: "SSO groups",
    ssoNoGroup: "people in no group",
};

// SettingsFileCard downloads the settings as YAML and imports such a file.
// SettingsView shows it to the admin password only, and the API refuses
// everyone else.
export default {
    emits: ["imported"],
    methods: {
        async choose(event) {
            const file = event.target.files[0];
            // So choosing the same file again asks again
            event.target.value = "";
            const yes =
                file &&
                (await ask({
                    title: `Import ${file.name}?`,
                    text: "It changes every setting in the file. If it has SSO groups, they replace all the groups here. A file with a mistake changes nothing.",
                    action: "Import",
                    danger: false,
                    cy: "settings-import-confirm",
                }));
            if (yes) {
                this.importFile(file);
            }
        },
        importFile(file) {
            file.text()
                .then((text) => axios.post("/api/settings/import", text, { headers: { "Content-Type": "application/yaml" } }))
                .then((response) => {
                    const applied = (response.data.applied || []).map((name) => names[name] || name);
                    this.$notify({ text: `Imported ${applied.join(", ")}`, type: "primary" });
                    this.$emit("imported");
                })
                .catch(() => {});
        },
    },
};
</script>

<style scoped>
code {
    padding: 1px 5px;
    border-radius: 4px;
    background-color: var(--surface-container-high);
}
</style>
