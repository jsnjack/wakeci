<template>
    <form
        ref="form"
        class="ui job-edit stack gap-3"
        @submit.prevent="save"
    >
        <JobTabs
            :name="name"
            current="edit"
        />
        <div class="editor-box">
            <Codemirror
                v-model="job.fileContent"
                data-cy="editor"
                :autofocus="true"
                :indent-with-tab="true"
                :tab-size="2"
                :extensions="extensions"
            />
        </div>
        <SaveBar
            v-if="canAny('write')"
            :dirty="dirty"
            :saving="saving"
            @undo="undoChanges"
        />
    </form>
</template>

<script>
import JobTabs from "@/components/JobTabs.vue";
import SaveBar from "@/components/ui/SaveBar.vue";
import { formPage } from "@/form.js";
import { escapeHtml } from "@/store/utils";
import { yaml } from "@codemirror/lang-yaml";
import { oneDark } from "@codemirror/theme-one-dark";
import { EditorView } from "@codemirror/view";
import axios from "axios";
import { Codemirror } from "vue-codemirror";
import vuex from "vuex";

export default {
    components: {
        Codemirror,
        JobTabs,
        SaveBar,
    },
    mixins: [formPage],
    props: {
        name: {
            type: String,
            required: true,
        },
    },
    data: function () {
        return {
            job: {
                fileContent: "",
            },
        };
    },
    computed: {
        ...vuex.mapState(["theme"]),
        ...vuex.mapGetters(["canAny"]),
        extensions() {
            const exts = [yaml()];
            if (!this.canAny("write")) {
                exts.push(EditorView.editable.of(false));
            }
            if (this.theme === "dark") {
                exts.push(oneDark);
            }
            return exts;
        },
    },
    mounted() {
        this.$store.commit("SET_CURRENT_PAGE", { title: this.name, tab: `${this.name}: ${this.canAny("write") ? "edit" : "view"}` });
        this.fetch();
    },
    methods: {
        fetch() {
            axios
                .get(`/api/job/${encodeURIComponent(this.name)}`)
                .then((response) => {
                    this.job.fileContent = response.data.fileContent || "";
                    this.markSaved();
                })
                .catch(() => {});
        },
        // The editor ends every line the same way, whatever the file does
        formValues() {
            return { fileContent: this.job.fileContent.replace(/\r\n?/g, "\n") };
        },
        setForm({ fileContent }) {
            this.job.fileContent = fileContent;
        },
        // When the server refuses the file, say as invalid YAML, axios'
        // interceptor shows the error and the edit stays unsaved
        save() {
            if (this.saving) {
                return;
            }
            const values = this.formValues();
            const data = new FormData();
            data.append("name", this.name);
            data.append("fileContent", this.job.fileContent);
            this.saving = true;
            axios
                .post(`/api/job/${encodeURIComponent(this.name)}`, data, {
                    headers: {
                        "Content-type": "application/x-www-form-urlencoded",
                    },
                })
                .then(() => {
                    this.markSaved(values);
                    this.$notify({ text: `${escapeHtml(this.name)} saved`, type: "primary" });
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
.editor-box {
    border: 1px solid var(--outline-variant);
    border-radius: var(--radius-control);
    overflow: hidden;
}
</style>
