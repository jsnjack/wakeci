<template>
    <header class="ui app-header">
        <router-link
            to="/"
            class="brand"
            aria-label="wakeci, the builds"
            data-tip="Builds"
        >
            <i class="icon">water</i>
        </router-link>
        <span
            class="version muted text-sm"
            data-cy="app-version"
            >{{ getVesion }}</span
        >
        <h1
            class="page-title"
            :class="{ 'in-nav': !section && links.some((link) => link.label === currentPage) }"
        >
            <template v-if="section">
                <router-link
                    :to="section.to"
                    class="crumb"
                    data-cy="section-link"
                    >{{ section.label }}</router-link
                >
                <span
                    class="muted"
                    aria-hidden="true"
                    >›</span
                >
            </template>
            <span
                class="ellipsis"
                data-cy="page-title"
                >{{ currentPage }}</span
            >
        </h1>
        <nav
            class="app-nav"
            aria-label="Pages"
        >
            <router-link
                v-for="link in links"
                :key="link.to"
                :to="link.to"
                :data-cy="link.cy"
                :data-tip="link.label"
                :aria-label="link.label"
                :aria-current="currentOf(link)"
            >
                <i class="icon">{{ link.icon }}</i>
                <span class="link-label">{{ link.label }}</span>
            </router-link>
        </nav>
        <div class="cluster nowrap gap-1 header-actions">
            <button
                type="button"
                class="btn btn-ghost btn-icon wide-only"
                data-cy="toggle-theme"
                :aria-label="themeLabel"
                :data-tip="themeLabel"
                @click="toggleDarkMode"
            >
                <i class="icon">{{ theme === "light" ? "dark_mode" : "light_mode" }}</i>
            </button>
            <button
                v-if="auth.isLoggedIn"
                type="button"
                class="btn btn-ghost btn-icon"
                data-cy="logout"
                aria-label="Sign out"
                data-tip="Sign out"
                @click="logOut"
            >
                <i class="icon">logout</i>
            </button>
            <UiMenu
                class="phone-only"
                label="Pages"
                icon="menu"
                cy="nav-menu"
            >
                <router-link
                    v-for="link in links"
                    :key="link.to"
                    :to="link.to"
                    role="menuitem"
                    :aria-current="currentOf(link)"
                >
                    <i class="icon">{{ link.icon }}</i>
                    {{ link.label }}
                </router-link>
                <button
                    type="button"
                    role="menuitem"
                    @click="toggleDarkMode"
                >
                    <i class="icon">{{ theme === "light" ? "dark_mode" : "light_mode" }}</i>
                    {{ themeLabel }}
                </button>
            </UiMenu>
        </div>
    </header>
    <main class="app-main">
        <QueueBanner v-if="auth.isLoggedIn" />
        <router-view />
    </main>
    <AskDialog />
    <notifications
        class="ui"
        classes="toast"
        position="bottom center"
        :dangerously-set-inner-html="true"
        :max="1"
        :pause-on-hover="true"
    />
</template>

<script>
import "@/assets/styles.css";

import QueueBanner from "@/components/QueueBanner.vue";
import AskDialog from "@/components/ui/AskDialog.vue";
import UiMenu from "@/components/ui/UiMenu.vue";
import { mayLeave } from "@/form.js";
import { getWSURL } from "@/store/communication.js";
import axios from "axios";
import vuex from "vuex";
import wsMessageHandler from "./store/communication.js";

export default {
    components: { AskDialog, QueueBanner, UiMenu },
    data: function () {
        return {
            // How many times the page asked for the queue status
            queueRequests: 0,
            // How many WebSocket connections opened
            connections: 0,
        };
    },
    computed: {
        ...vuex.mapState(["ws", "auth", "currentPage", "theme"]),
        ...vuex.mapGetters(["canAny"]),
        getVesion: function () {
            return import.meta.env.VITE_VERSION || "0.0.0";
        },
        // The pages the header links to, those the user may open
        links() {
            if (!this.auth.isLoggedIn) {
                return [{ to: "/help", label: "Help", icon: "help", cy: "nav-help" }];
            }
            return [
                { to: "/", label: "Builds", icon: "list", cy: "nav-feed" },
                { to: "/jobs", label: "Jobs", icon: "apps", cy: "nav-jobs" },
                ...(this.canAny("read") ? [{ to: "/analytics", label: "Analytics", icon: "monitoring", cy: "nav-analytics" }] : []),
                { to: "/keys", label: "API keys", icon: "key", cy: "nav-keys" },
                ...(this.canAny("write") ? [{ to: "/settings", label: "Settings", icon: "settings", cy: "nav-settings" }] : []),
                { to: "/help", label: "Help", icon: "help", cy: "nav-help" },
            ];
        },
        // The menu's page that this page belongs to
        section() {
            return this.links.find((link) => link.to === this.$route.meta.section);
        },
        themeLabel() {
            return this.theme === "light" ? "Dark theme" : "Light theme";
        },
    },
    mounted() {
        this.connect();
        this.applyTheme();
        // Until the user picks a theme, it follows the system's
        this.systemTheme = window.matchMedia?.("(prefers-color-scheme: dark)");
        this.systemTheme?.addEventListener("change", this.onSystemTheme);
        document.addEventListener("keydown", this.onSearchKey);
    },
    unmounted() {
        this.systemTheme?.removeEventListener("change", this.onSystemTheme);
        document.removeEventListener("keydown", this.onSearchKey);
    },
    methods: {
        currentOf(link) {
            if (link.to === this.$route.path) {
                return "page";
            }
            return link === this.section ? "true" : null;
        },
        connect: function () {
            if (!this.$store.state.ws.connected) {
                if (!this.auth.isLoggedIn) {
                    setTimeout(this.connect, this.ws.reconnectTimeout);
                    return;
                }
                const ws = new WebSocket(getWSURL());
                ws.sendMessage = function (obj) {
                    ws.send(JSON.stringify(obj));
                };
                // Listen for messages
                ws.addEventListener("message", (event) => {
                    wsMessageHandler(this, event.data);
                });

                ws.addEventListener("close", () => {
                    this.$store.commit("WS_DISCONNECTED");
                    if (this.ws.failedAttempts >= this.ws.maxFailedAttempts) {
                        this.$store.commit("LOG_OUT");
                        this.$router.push("/login");
                    }
                    setTimeout(this.connect, this.$store.state.ws.reconnectTimeout);
                });

                ws.addEventListener("error", (event) => {
                    console.warn("WS connection error", event);
                });

                ws.addEventListener("open", () => {
                    this.$store.commit("WS_CONNECTED", ws);
                    this.watchQueueStatus();
                    if (this.connections++ > 0) {
                        this.reloadAccess();
                        this.$store.commit("WS_RECONNECTED");
                    }
                });
            } else {
                console.error("WS already connected");
            }
        },
        // The server closes the connections of a user whose permissions
        // changed, so they are read again on every reconnection. Only an
        // answer that the session ended logs out: a reconnection also
        // follows a restart, when a request can fail on its own.
        reloadAccess: function () {
            axios.get("/auth/_isLoggedIn").then(
                (response) => this.$store.commit("LOG_IN", response.data),
                (error) => {
                    if (error.response?.status === 401 || error.response?.status === 403) {
                        this.$store.commit("LOG_OUT");
                        this.$router.push("/login");
                    }
                },
            );
        },
        // Fetched again on every connection, since a restart ends a stop.
        // After an update the server runs a new version, and the page
        // reloads to get its frontend
        watchQueueStatus: function () {
            this.$store.commit("WS_SEND", {
                type: "in:subscribe",
                data: { to: ["queue:status"] },
            });
            // A status that arrives while the request runs is newer, and the
            // server sends a stop only once. So is the answer to the request
            // of a later connection
            const request = ++this.queueRequests;
            const count = this.$store.state.queueStatusCount;
            axios
                .get("/api/queue/")
                .then((response) => {
                    if (request !== this.queueRequests) {
                        return;
                    }
                    const version = response.data.version;
                    const loaded = this.$store.state.serverVersion;
                    if (version && loaded && version !== loaded) {
                        window.location.reload();
                        return;
                    }
                    if (version) {
                        this.$store.commit("SET_SERVER_VERSION", version);
                    }
                    if (this.$store.state.queueStatusCount === count) {
                        this.$store.commit("SET_QUEUE_STATUS", response.data);
                    }
                })
                .catch(() => {});
        },
        logOut: async function () {
            if (!(await mayLeave())) {
                return;
            }
            axios
                .post("/auth/logout")
                .then(() => {
                    this.$store.commit("LOG_OUT");
                    this.$router.push("/login");
                })
                .catch(() => {});
        },
        // / moves to the page's search, unless it is typed somewhere
        onSearchKey(event) {
            if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, textarea, select, [contenteditable]")) {
                return;
            }
            const search = document.querySelector("[data-main-search]");
            if (search && !document.querySelector("dialog[open]")) {
                event.preventDefault();
                search.focus();
            }
        },
        toggleDarkMode: function () {
            this.$store.commit("SET_THEME", { theme: this.theme === "light" ? "dark" : "light" });
            this.applyTheme();
        },
        onSystemTheme(event) {
            if (window.localStorage.getItem("theme")) {
                return;
            }
            this.$store.commit("SET_THEME", { theme: event.matches ? "dark" : "light", picked: false });
            this.applyTheme();
        },
        applyTheme: function () {
            if (this.theme === "light") {
                document.body.classList.remove("dark");
                document.body.classList.add("light");
            } else {
                document.body.classList.add("dark");
                document.body.classList.remove("light");
            }
        },
    },
};
</script>

<style>
/* The header on top, the page below it filling the window. One column as
   wide as the window: an automatic one grows to the header's title, which
   doesn't wrap, so a long job name in it made the page wider than a phone */
#app {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    min-block-size: 100dvh;
}

.app-main {
    position: relative;
    inline-size: 100%;
    max-inline-size: 75rem;
    margin-inline: auto;
    padding: var(--space-4);
    /* Nothing on a page makes it wider than the window. clip, not hidden:
       hidden makes it a scroll container, so nothing inside could stick to
       the window, such as the feed beside a build. Unlike a scroll
       container, it would grow to its widest line without the
       min-inline-size */
    min-inline-size: 0;
    overflow-x: clip;
}

/* Wider for pages of logs, so their lines wrap less, with room at the
   sides so the page's scrollbar (on top of the page in Firefox and macOS)
   stays clear of a log's own */
.app-main:has(.build-page, .feed-page.split) {
    max-inline-size: 100rem;
}

@media (min-width: 900px) {
    .app-main:has(.build-page, .feed-page.split) {
        padding-inline: var(--space-6);
    }
}

.app-header {
    position: sticky;
    inset-block-start: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    block-size: 4rem;
    padding: 0 var(--space-4);
    background-color: var(--header);
}

.app-header .brand {
    display: inline-flex;
    color: var(--primary);
}

.app-header .brand .icon {
    font-size: 30px;
}

.app-header .version {
    flex: none;
    white-space: nowrap;
}

.app-header .page-title {
    display: flex;
    gap: var(--space-2);
    flex: 1 1 auto;
    min-inline-size: 0;
    white-space: nowrap;
    font-size: var(--text-lg);
    font-weight: 500;
}

.app-nav {
    display: flex;
    gap: var(--space-1);
    margin-inline-start: auto;
}

.app-nav > a {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    block-size: 36px;
    padding: 0 var(--space-3);
    border-radius: var(--radius-pill);
    color: var(--on-surface-variant);
    font-size: 0.875rem;
    font-weight: 500;
    white-space: nowrap;
}

.app-nav > a:hover {
    background-color: color-mix(in srgb, var(--on-surface) 8%, transparent);
    text-decoration: none;
}

.app-nav > a[aria-current] {
    background-color: var(--primary);
    color: var(--on-primary);
}

.app-nav .icon {
    font-size: 20px;
}

.phone-only {
    display: none;
}

/* Labels where they fit; below that, tips name the icons */
@media (min-width: 1025px) {
    .app-nav > a::after {
        content: none;
    }
    /* The highlighted link names the page already; a screen reader still
       gets its heading */
    .app-header .page-title.in-nav {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        clip-path: inset(50%);
    }
}

@media (max-width: 1024px) {
    .app-header .link-label {
        display: none;
    }
    .app-nav > a {
        padding: 0 9px;
    }
}

/* The title needs the room more; Settings shows the version too */
@media (max-width: 800px) {
    .app-header .version {
        display: none;
    }
}

@media (max-width: 600px) {
    .app-nav,
    .app-header .wide-only {
        display: none;
    }
    .phone-only {
        display: inline-flex;
    }
}

/* Notifications (vue3-notification, classes="toast"). Here, not in
   components.css: the package adds styles of its own, such as a white
   background, in no layer, and those win over any layered style. With two
   classes, these win wherever the package puts its own */
.vue-notification-group .toast {
    margin: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-control);
    background-color: var(--inverse-surface);
    color: var(--inverse-on-surface);
    font-family: var(--font-sans);
    font-size: var(--text-sm);
    line-height: 1.45;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
}

/* It would cut the shadow off at a box around the toast */
.vue-notification-group .vue-notification-wrapper {
    overflow: visible;
}

.vue-notification-group .toast.error {
    background-color: var(--error-container);
    color: var(--on-error-container);
}

.vue-notification-group .toast a {
    color: var(--inverse-primary);
    text-decoration: underline;
}

.vue-notification-group .toast.error a {
    color: inherit;
}
</style>
