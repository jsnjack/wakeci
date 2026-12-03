import axios from "axios";
import state from "./store/state";
import { store } from "./store/index";
import { grantHasScope } from "./store/utils";

// Guards return where to go instead, or nothing to let the navigation through

export function requireAuth(to) {
    if (!state.auth.isLoggedIn) {
        return {
            path: "/login",
            query: { redirect: to.fullPath },
            replace: true,
        };
    }
}

// requireAdmin keeps the pages only the admin password can use from others
export function requireAdmin() {
    if (!state.auth.admin) {
        return { path: "/settings", replace: true };
    }
}

// requireUsageAccess sends those without write from the analytics of
// requests, which only write and the admin password see, to the analytics of
// builds
export function requireUsageAccess() {
    if (!state.auth.admin && !state.auth.grants.some((grant) => grantHasScope(grant, "write"))) {
        return { name: "analytics", replace: true };
    }
}

// Whether checkSession asked the server already, so it asks once a page load
let sessionChecked = false;

// checkSession lets a page that needs no login, Help, know whether the
// browser is logged in. A full load of a guarded page passes through /login,
// which asks the server; a full load of Help didn't, so the top bar showed
// only Help and Log out until another page was opened. It never redirects:
// without a session the page shows as before
export async function checkSession() {
    if (state.auth.isLoggedIn || sessionChecked) {
        return;
    }
    sessionChecked = true;
    try {
        const response = await axios.get("/auth/_isLoggedIn");
        store.commit("LOG_IN", response.data);
    } catch {
        // Not logged in, or the server can't say: the page works without
    }
}
