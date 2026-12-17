import { reactive } from "vue";

// The question that shows, which App.vue draws (AskDialog.vue)
export const question = reactive({ open: false, title: "", text: "", action: "", cancel: "", danger: true, cy: "" });

let settle = null;

// answer closes the question: yes is whether the user chose its action
export function answer(yes) {
    question.open = false;
    settle?.(yes);
    settle = null;
}

// ask asks before something that can't be undone, and resolves to whether the
// user wants it. title is the question, with the name of what it is about;
// text says what happens; action is the verb on the button
export function ask({ title, text, action, cancel = "Cancel", danger = true, cy = "ask-confirm" }) {
    answer(false);
    Object.assign(question, { open: true, title, text, action, cancel, danger, cy });
    return new Promise((resolve) => {
        settle = resolve;
    });
}
