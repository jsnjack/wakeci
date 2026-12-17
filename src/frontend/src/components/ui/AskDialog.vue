<template>
    <div class="ui">
        <UiDialog
            :open="question.open"
            :title="question.title"
            data-cy="ask"
            @update:open="answer(false)"
        >
            <p>{{ question.text }}</p>
            <template #actions>
                <button
                    type="button"
                    class="btn btn-ghost"
                    data-cy="ask-cancel"
                    @click="answer(false)"
                >
                    {{ question.cancel }}
                </button>
                <button
                    type="button"
                    class="btn"
                    :class="question.danger ? 'btn-danger' : 'btn-primary'"
                    :data-cy="question.cy"
                    @click="answer(true)"
                >
                    {{ question.action }}
                </button>
            </template>
        </UiDialog>
    </div>
</template>

<script>
import { answer, question } from "@/ask.js";
import UiDialog from "@/components/ui/UiDialog.vue";

// AskDialog shows the question of ask() over any page
export default {
    components: { UiDialog },
    data() {
        return { question };
    },
    methods: { answer },
};
</script>
