export default function ({parentElement, data}) {
    const viewport = parentElement.querySelector(".viewport");
    const image = viewport.querySelector("img");
    const original = parentElement.querySelector("input");
    const readout = parentElement.querySelector(".scale");
    const listeners = new AbortController();
    const options = {signal: listeners.signal};
    let scale = 1;
    let drag = null;

    function resize(next) {
        scale = next;
        image.style.width = data.width * scale + "px";
        readout.textContent = data.width + " × " + data.height + " · " + Math.round(scale * 100) + "%";
    }
    image.src = data.url;
    original.checked = false;
    original.indeterminate = false;
    resize(fitScale());
    viewport.scrollTo(0, 0);

    function fitScale() {
        return Math.min(1, viewport.clientWidth / data.width, window.innerHeight * 0.62 / data.height);
    }
    original.addEventListener("change", () => {
        resize(original.checked ? 1 : fitScale());
        viewport.scrollTo(0, 0);
    }, options);
    viewport.addEventListener("wheel", event => {
        event.preventDefault();
        const rect = viewport.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const before = scale;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
        const factor = Math.exp(-event.deltaY * unit * 0.0015);
        const left = viewport.scrollLeft;
        const top = viewport.scrollTop;
        resize(Math.max(Math.min(0.1, fitScale()), Math.min(8, scale * factor)));
        original.checked = Math.abs(scale - 1) < 0.0001;
        original.indeterminate = !original.checked && Math.abs(scale - fitScale()) > 0.0001;
        viewport.scrollTo((left + x) * scale / before - x, (top + y) * scale / before - y);
    }, {...options, passive: false});
    viewport.addEventListener("pointerdown", event => {
        if (!event.isPrimary || event.button !== 0) return;
        drag = {id: event.pointerId, x: event.clientX, y: event.clientY,
                left: viewport.scrollLeft, top: viewport.scrollTop};
        viewport.setPointerCapture(event.pointerId);
        viewport.classList.add("dragging");
    }, options);
    viewport.addEventListener("pointermove", event => {
        if (drag?.id === event.pointerId) {
            viewport.scrollTo(drag.left + drag.x - event.clientX, drag.top + drag.y - event.clientY);
        }
    }, options);
    viewport.addEventListener("lostpointercapture", () => {
        drag = null;
        viewport.classList.remove("dragging");
    }, options);
    return () => listeners.abort();
}
