import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

import path from "path";

// chunkSizeLimit fails the build when a JS chunk is over Vite's
// build.chunkSizeWarningLimit (in kB of 1000 characters of minified code, as
// Vite measures it), which Vite only warns about, so a heavy import can't
// creep back into the first page unnoticed
function chunkSizeLimit() {
    let limit;
    return {
        name: "wakeci-chunk-size-limit",
        apply: "build",
        configResolved(config) {
            limit = config.build.chunkSizeWarningLimit;
        },
        generateBundle(_options, bundle) {
            const big = Object.values(bundle).filter((file) => file.type === "chunk" && file.code.length / 1000 > limit);
            if (big.length > 0) {
                const sizes = big.map((file) => `${file.fileName} (${Math.round(file.code.length / 1000)} kB)`).join(", ");
                this.error(`JS chunks over ${limit} kB: ${sizes}. Load them on demand, or raise build.chunkSizeWarningLimit`);
            }
        },
    };
}

// codemirrorMargin makes CodeMirror draw a log's lines 3000 px beyond the
// window instead of 1000. A log is part of the page, which the browser
// scrolls on its own thread, so a fast scroll outran the drawn lines and the
// log showed empty for a frame or two. The margin is a constant of
// @codemirror/view (VP.Margin), so the build fails if an update drops it.
// Also for the dependencies Vite bundles ahead in development
const VIEW_MARGIN = 3000;
function codemirrorMargin() {
    const marked = "1000 /* VP.Margin */";
    return {
        name: "wakeci-codemirror-margin",
        transform(code, id) {
            if (!/[\\/]@codemirror[\\/]view[\\/]dist[\\/]index\.js(\?|$)/.test(id)) {
                return null;
            }
            const uses = code.split(marked).length - 1;
            if (uses < 4) {
                this.error(`@codemirror/view has ${uses} uses of its VP.Margin constant, not 4 or more: check codemirrorMargin in vite.config.js`);
            }
            return { code: code.replaceAll(marked, `${VIEW_MARGIN} /* VP.Margin */`), map: null };
        },
    };
}

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [vue(), chunkSizeLimit(), codemirrorMargin()],
    optimizeDeps: {
        rolldownOptions: {
            plugins: [codemirrorMargin()],
        },
    },
    resolve: {
        alias: {
            "@": path.resolve(import.meta.dirname, "./src"),
        },
    },
    server: {
        port: 8080,
        proxy: {
            "/api": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            "/auth": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            "/storage": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            "/docs": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            "/llms.txt": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            "/llms-full.txt": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            "/mcp": {
                target: "http://localhost:8081/",
                changeOrigin: true,
            },
            // No changeOrigin here: the backend only upgrades a WebSocket when
            // the Origin header matches the request Host (checkWebSocketOrigin),
            // so both must stay the vite server.
            "/ws": {
                target: "http://localhost:8081/",
                ws: true,
            },
        },
    },
});
