import createDOMPurify from "dompurify";
import { Marked } from "marked";

// A single line break stays one, since many summaries are plain lines. Those
// are marked, to tell them from a <br> in the text
const parser = new Marked({ gfm: true, breaks: true, renderer: { br: () => "<br data-line>" } });

// The HTML that text from a build may use. No class, id, style or data
// attribute, or the text could take the look of wakeci's own controls or
// cover the page, and no form fields, or it could ask for a password
const TAGS =
    "a b blockquote br code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i ins kbd li ol p pre s small span strong sub summary sup table tbody td tfoot th thead tr ul".split(
        " ",
    );
const ATTRIBUTES = ["align", "colspan", "open", "rowspan", "start"];

// Its own instance, so the hook below applies only here
const purifier = createDOMPurify(window);
purifier.addHook("afterSanitizeAttributes", (node) => {
    if (node.nodeName === "A" && node.hasAttribute("href")) {
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer");
    }
});

// renderMarkdown returns text, which is Markdown that may hold HTML, as HTML
// that is safe to put in the page even if a stranger wrote the text. Images
// become links, so the text can't make the browser send requests by itself.
export function renderMarkdown(text) {
    // A document of its own loads and runs nothing
    const doc = new DOMParser().parseFromString(parser.parse(text), "text/html");
    // A line that ends with <br> breaks once, not twice
    for (const br of doc.querySelectorAll("br[data-line]")) {
        if (br.previousSibling?.nodeName === "BR") {
            br.remove();
        }
    }
    for (const image of doc.querySelectorAll("img")) {
        const src = image.getAttribute("src") || "";
        const label = image.getAttribute("alt") || src;
        if (image.closest("a")) {
            image.replaceWith(label);
            continue;
        }
        const link = doc.createElement("a");
        link.setAttribute("href", src);
        link.textContent = label;
        image.replaceWith(link);
    }
    // Task lists: - [x] done
    for (const box of doc.querySelectorAll("input[type=checkbox]")) {
        box.replaceWith(box.hasAttribute("checked") ? "☑" : "☐");
    }
    // Last, so nothing changes the HTML after it was checked
    return purifier.sanitize(doc.body.innerHTML, {
        ALLOWED_TAGS: TAGS,
        ALLOWED_ATTR: ["href", ...ATTRIBUTES],
        ALLOW_ARIA_ATTR: false,
        ALLOW_DATA_ATTR: false,
        // Tested on every attribute that isn't listed as safe
        ALLOWED_URI_REGEXP: /^https?:\/\//i,
        ADD_URI_SAFE_ATTR: ATTRIBUTES,
    });
}
