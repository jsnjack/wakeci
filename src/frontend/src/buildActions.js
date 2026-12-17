import { ask } from "@/ask.js";
import { notify } from "@kyvg/vue3-notification";
import axios from "axios";

// What a user can do to a build from its row and from its page. A refusal is
// shown by axios' interceptor

export async function abortBuild(id) {
    const yes = await ask({
        title: `Abort #${id}?`,
        text: "Its on_aborted and finally tasks still run.",
        action: "Abort",
        cy: "abort-build-confirm",
    });
    if (yes) {
        await axios.post(`/api/build/${id}/abort`).then(
            () => notify({ text: `#${id} aborted`, type: "primary" }),
            () => {},
        );
    }
}

export function startBuild(id) {
    return axios.post(`/api/build/${id}/start`).then(
        () => notify({ text: `#${id} started`, type: "primary" }),
        () => {},
    );
}
