import { answer, ask, question } from "@/ask.js";

// The form on the page, if it has one
let form = null;

const changed = () => form !== null && form.dirty;

// mayLeave asks before changes that aren't saved are lost, and resolves to
// whether to go on
export async function mayLeave() {
    return !changed() || ask({ title: "Leave without saving?", text: "Your changes will be lost.", action: "Leave", cancel: "Stay", cy: "leave-confirm" });
}

// Closing the tab or loading another page: the browser asks in its own words
window.addEventListener("beforeunload", (event) => {
    if (changed()) {
        event.preventDefault();
    }
});

// install asks before another page opens. Not before the login page, which
// opens when the session ended
export function install(router) {
    router.beforeEach((to, from) => to.path === from.path || to.path === "/login" || mayLeave());
    // A question is about the page it was asked on
    router.afterEach((to, from, failure) => {
        if (!failure && to.path !== from.path) {
            answer(false);
        }
    });
}

// formPage makes a page with a form know what isn't saved: it warns before it
// is lost, SaveBar.vue shows it, and Ctrl+S saves it. The page has
// formValues(), what its fields hold as JSON takes it; setForm(values), which
// fills them; and a <form ref="form">. It calls markSaved() once it is filled
// from the server, and with the values it sent once those are saved
export const formPage = {
    data() {
        return { savedValues: null, saving: false };
    },
    computed: {
        dirty() {
            return this.savedValues !== null && JSON.stringify(this.formValues()) !== this.savedValues;
        },
    },
    mounted() {
        form = this;
        window.addEventListener("keydown", this.saveOnKey);
    },
    beforeUnmount() {
        form = null;
        window.removeEventListener("keydown", this.saveOnKey);
    },
    methods: {
        markSaved(values = this.formValues()) {
            this.savedValues = JSON.stringify(values);
        },
        undoChanges() {
            this.setForm(JSON.parse(this.savedValues));
        },
        saveOnKey(event) {
            if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "s") {
                event.preventDefault();
                if (this.dirty && !question.open) {
                    this.$refs.form.requestSubmit();
                }
            }
        },
    },
};
