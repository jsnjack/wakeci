// lowContrast returns the texts on the page that are hard to read: their
// contrast with what is behind them is under 4.5:1, or 3:1 for large text and
// icons (WCAG AA). Disabled controls are exempt, as there.
export function lowContrast(page, within = "body") {
    return page.evaluate((within) => {
        const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        canvas.canvas.width = canvas.canvas.height = 1;
        const seen = new Map();
        // Any CSS colour as [r, g, b, alpha]
        const rgba = (color) => {
            if (!seen.has(color)) {
                canvas.clearRect(0, 0, 1, 1);
                canvas.fillStyle = color;
                canvas.fillRect(0, 0, 1, 1);
                const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
                seen.set(color, [r, g, b, a / 255]);
            }
            return seen.get(color);
        };
        const over = (top, alpha, under) => under.map((c, i) => top[i] * alpha + c * (1 - alpha));
        const luminance = (rgb) => {
            const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a, b) => {
            const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
            return (high + 0.05) / (low + 0.05);
        };
        const found = new Set();
        for (const root of document.querySelectorAll(within)) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
                const text = walker.currentNode.data.trim();
                const el = walker.currentNode.parentElement;
                const box = el.getBoundingClientRect();
                if (!text || box.width < 2 || box.height < 2 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
                    continue;
                }
                if (el.closest("script, style, :disabled, [aria-disabled='true']")) {
                    continue;
                }
                const chain = [];
                for (let e = el; e; e = e.parentElement) {
                    chain.unshift(getComputedStyle(e));
                }
                let behind = [255, 255, 255];
                let opacity = 1;
                for (const style of chain) {
                    opacity *= Number(style.opacity);
                    const [r, g, b, a] = rgba(style.backgroundColor);
                    behind = over([r, g, b], a * opacity, behind);
                }
                const style = chain.at(-1);
                const [r, g, b, a] = rgba(style.color);
                const size = parseFloat(style.fontSize);
                const large = el.matches("i.icon") || size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
                const contrast = ratio(over([r, g, b], a * opacity, behind), behind);
                if (contrast < (large ? 3 : 4.5)) {
                    found.add(`${contrast.toFixed(1)}:1 "${text.slice(0, 40)}" (${el.tagName.toLowerCase()}.${el.className})`);
                }
            }
        }
        return [...found];
    }, within);
}
