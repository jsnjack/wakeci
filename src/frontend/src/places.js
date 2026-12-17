// What the list pages showed, by history entry, so Back and Forward return to
// the same items at the same place instead of the first few at the top. A new
// visit, such as by the menu, starts afresh.
const places = new Map();
let popped = false;
let returning = false;

// position is the number of the page's entry in the browser's history
export function position() {
    return window.history.state?.position;
}

// install tells Back and Forward from new visits, and where each starts
export function install(router) {
    router.options.history.listen(() => {
        popped = true;
    });
    router.afterEach((to, from, failure) => {
        returning = popped;
        popped = false;
        if (!returning && !failure) {
            // A new visit replaces the entries after it
            for (const key of places.keys()) {
                if (key >= position()) {
                    places.delete(key);
                }
            }
        }
    });
}

// scrollBehavior is the router's: a new page starts at its top, Back returns
// to where the user was, and a change of the same page's address moves
// nothing
export function scrollBehavior(to, from, saved) {
    if (to.path === from.path) {
        return false;
    }
    return saved || { left: 0, top: 0 };
}

// keepPlace keeps what the page at a history entry shows
export function keepPlace(at, shown) {
    places.set(at, shown);
}

// takePlace is what the page showed, if the user returned to it
export function takePlace() {
    return returning ? places.get(position()) : undefined;
}
