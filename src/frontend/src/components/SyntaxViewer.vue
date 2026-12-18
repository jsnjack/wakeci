<template>
    <div class="content stack gap-2">
        <p class="muted text-sm">
            Every key a job file can have. Agents and scripts read the same file at
            <a
                href="/docs/job.yaml"
                target="_blank"
                rel="noopener noreferrer"
                >/docs/job.yaml</a
            >.
        </p>
        <p
            v-if="failed"
            data-cy="syntax-failed"
        >
            The job syntax couldn't be loaded.
        </p>
        <Codemirror
            v-else
            v-model="configFormatContent"
            class="codemirror-viewer text-left"
            :disabled="true"
            :extensions="extensions"
        />
    </div>
</template>

<script>
import { darkEditor } from "@/editorTheme.js";
import { yaml } from "@codemirror/lang-yaml";
import { EditorView } from "@codemirror/view";
import { Codemirror } from "vue-codemirror";
import vuex from "vuex";

export default {
    components: {
        Codemirror,
    },
    data: function () {
        return {
            // The annotated job file, which the server serves to agents too
            configFormatContent: "",
            failed: false,
        };
    },
    computed: {
        ...vuex.mapState(["theme"]),
        extensions() {
            const exts = [yaml(), EditorView.editable.of(false)];
            if (this.theme === "dark") {
                exts.push(darkEditor);
            }
            return exts;
        },
    },
    mounted() {
        fetch("/docs/job.yaml")
            .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
            .then((text) => (this.configFormatContent = text))
            .catch(() => (this.failed = true));
    },
};
</script>
