const mutations = {
    SET_SERVER_VERSION(state, version) {
        state.serverVersion = version;
    },
    WS_CONNECTED(state, connection) {
        state.ws.obj = connection;
        state.ws.connected = true;
        state.ws.failedAttempts = 0;
        while (state.ws.buffer.length > 0) {
            state.ws.obj.sendMessage(state.ws.buffer.shift());
        }
    },
    WS_RECONNECTED(state) {
        state.ws.reconnects += 1;
    },
    WS_DISCONNECTED(state) {
        state.ws.failedAttempts += 1;
        state.ws.connected = false;
    },
    WS_SEND(state, msg) {
        if (state.ws.connected === true) {
            state.ws.obj.sendMessage(msg);
        } else {
            state.ws.buffer.push(msg);
        }
    },
    // status is the answer of /auth/_isLoggedIn
    LOG_IN(state, status) {
        state.ws.failedAttempts = 0;
        state.auth.isLoggedIn = true;
        state.auth.user = status?.user || "";
        state.auth.admin = status?.admin === true;
        state.auth.grants = status?.grants || [];
    },
    LOG_OUT(state) {
        state.ws.failedAttempts = 0;
        state.auth.isLoggedIn = false;
        state.auth.user = "";
        state.auth.admin = false;
        state.auth.grants = [];
        if (state.ws.obj.close) {
            state.ws.obj.close();
        }
    },
    SET_CURRENT_PAGE(state, value) {
        // The header's title, or an object with it and, for the browser's
        // tab, tab instead of it and an icon before it. A tab starts with
        // the name of what it shows, as its end is cut off
        const { title, tab, icon } = typeof value === "string" ? { title: value } : value;
        state.currentPage = title;
        document.title = `${icon ? `${icon} ` : ""}${tab || title} · wakeci`;
    },
    SET_QUEUE_STATUS(state, status) {
        state.queue = {
            stopping: status.stopping,
            abortAt: status.abortAt || null,
            restartVersion: status.restartVersion || "",
            buildsAborted: status.buildsAborted === true,
            queuedIDs: status.queuedIDs || [],
        };
        state.queueStatusCount++;
    },
    // SET_THEME sets the theme; picked, the user's choice, is kept, while a
    // theme that follows the system is not
    SET_THEME(state, { theme, picked = true }) {
        state.theme = theme;
        if (picked) {
            window.localStorage.setItem("theme", theme);
        }
    },
    SUBSCRIBE_NOTIFICATION(state, buildId) {
        if (!state.notifyOnBuildStatusUpdate.includes(buildId)) {
            state.notifyOnBuildStatusUpdate.push(buildId);
        }
    },
    UNSUBSCRIBE_NOTIFICATION(state, buildId) {
        state.notifyOnBuildStatusUpdate = state.notifyOnBuildStatusUpdate.filter((id) => id !== buildId);
    },
};

export default mutations;
