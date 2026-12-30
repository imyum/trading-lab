"use strict";

// Keep the two native dialog layers. Chromium owns focus containment and
// returns focus to the invoking control when a nested viewer is dismissed.
function createDialogs({esc, icon}) {
    function open(dialog, title, content, {className="", toolbar, footer, canClose}={}) {
        const active = document.activeElement;
        const previous = dialog.contains(active) && (active.closest("tl-choice,tl-date") || active).id;
        const headingId = dialog.id + "-title";
        const body = content();
        const tools = toolbar?.() || "";
        const buttons = footer?.() || "";
        dialog.className = ("lab-dialog " + className).trim();
        dialog.setAttribute("aria-labelledby", headingId);
        dialog.innerHTML =
            '<div class="dialog-head">' +
                '<h2 id="' + headingId + '" tabindex="-1" autofocus>' + esc(title) + '</h2>' + tools +
                '<button type="button" class="flat dialog-close" aria-label="关闭" title="关闭 (Esc)">' +
                    icon("close") +
                '</button>' +
            '</div>' +
            '<div class="dialog-body">' + body + '</div>' +
            (buttons ? '<div class="dialog-actions">' + buttons + '</div>' : "");
        const heading = dialog.querySelector(".dialog-head h2");
        dialog.oncancel = canClose ? event => {
            if (!canClose()) event.preventDefault();
        } : null;
        dialog.querySelector(".dialog-close").onclick = () => dialog.requestClose();
        if (!dialog.open) dialog.showModal();

        // Rebuilding a filtered list should leave its picker focused. For a
        // new view start at the title, never on a destructive action.
        const control = previous && dialog.querySelector("#" + CSS.escape(previous));
        const focus = control && (control.querySelector("input,button") || control);
        (focus || heading).focus({preventScroll:true});
    }

    function section(title, content, hint="") {
        return '<section class="dialog-section"><div class="dialog-label"><h3>' + esc(title) + '</h3>' +
            (hint ? '<small>' + esc(hint) + '</small>' : "") + '</div>' + content + '</section>';
    }

    return {open, section};
}
