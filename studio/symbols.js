"use strict";

// 32 px symbols for the desktop launcher. Negative space uses the tile surface.
window.toolSymbol = (() => {
    const shapes = {
        entry: '<path d="M5 4v18M14 2v12M23 4v5"/><rect class="solid" x="2" y="9" width="6" height="9" rx="1"/><rect x="11" y="5" width="6" height="6" rx="1"/><circle cx="20" cy="20" r="7.5"/><path d="m25.5 25.5 4.5 4.5M17 20l2 2 4-5"/>',
        ladder: '<path class="solid" d="M3 28v-5h7v-6h7v-6h7V5h5v23Z"/><path d="M3 15 15 3M6 3h9v9"/>',
        homepage: '<image href="brand.svg" width="32" height="32"/>',
        home: '<rect x="3" y="3" width="11" height="15" rx="2"/><rect x="18" y="3" width="11" height="9" rx="2" class="solid"/><rect x="3" y="22" width="11" height="7" rx="2" class="solid"/><rect x="18" y="16" width="11" height="13" rx="2"/>',
        market: '<path d="M6 4v24M16 2v20M26 10v20"/><path class="solid" d="M3 11h6v11H3zM23 16h6v9h-6z"/><path class="paper" d="M13 6h6v11h-6z"/>',
        calendar: '<rect x="3" y="5" width="26" height="24" rx="3"/><path class="solid" d="M3 12V8q0-3 3-3h20q3 0 3 3v4z"/><path d="M10 2v5M22 2v5"/><path d="M9 18h2m4 0h2m4 0h2M9 23h2m4 0h2"/>',
        gallery: '<rect x="3" y="4" width="26" height="24" rx="3"/><circle class="solid" cx="21.5" cy="11.5" r="2"/><path class="solid" d="m4 22 7-8 8 8 5-5 5 5v3q0 3-3 3H6q-3 0-3-3z"/>',
        diary: '<path d="M8 4h17q2 0 2 2v20q0 2-2 2H8q-3 0-3-3V7q0-3 3-3Z"/><path class="solid" d="M8 4h3v24H8q-3 0-3-3V7q0-3 3-3Z"/><path d="M16 10h6m-6 5h4"/>',
        training: '<path d="M28.7 14a13 13 0 1 1-10.5-10.8M23 15.5a7 7 0 1 1-6.5-6.5M16 16l9-9"/><path class="solid" d="M22 10V6l5-4v4h4l-5 4Z"/>',
        portrait: '<circle cx="16" cy="16" r="13"/><circle class="solid" cx="16" cy="12" r="4"/><path class="solid" d="M7 25q1-5 9-5t9 5a13 13 0 0 1-18 0Z"/>',
        strategies: '<path d="M4 3v25h25M9 20l6-8 5 4 8-11m-7 1 7-1v7"/><path class="solid" d="M12 27v-5h3v5zm10 0V16h3v11z"/>',
        risk: '<path d="m16 2 12 5v8c0 7-5 12-12 15C9 27 4 22 4 15V7Z"/><path class="solid" d="M16 2v28c7-3 12-8 12-15V7Z"/><path d="M10 10v6h6"/><path class="inverse" d="M16 16h6l-3 3m3-3-3-3"/>',
        compare: '<path d="M2 28h28M4 23V10h5v13zm18 0V7h5v16z"/><path class="solid" d="M13 23V3h5v20z"/>',
        behavior: '<path d="M3 16a13 13 0 1 0 13-13L16 16z"/><path class="solid" d="M20 2.5A12 12 0 0 1 30 12H20Z"/><path d="M3 11a13 13 0 0 1 8-8"/>',
        lab: '<path d="M10 3h12m-10 0v9L4 25q-2 4 3 4h18q5 0 3-4l-8-13V3"/><path class="solid" d="M8 19q4-2 8 0t8 0l4 7q1 3-3 3H7q-4 0-3-3z"/><circle class="inverse" cx="13" cy="23" r="0.6"/>',
        orders: '<rect x="5" y="4" width="22" height="25" rx="3"/><rect class="solid" x="11" y="2" width="10" height="5" rx="1.5"/><path d="M11 13h10m-10 5h10m-10 5h6"/>',
        contracts: '<path d="m3 10 13-7 13 7-13 7zM3 16l13 7 13-7M3 22l13 7 13-7"/><path class="solid" d="m3 10 13-7v14z"/>',
        wallet: '<path d="M26 10V4H7a4 4 0 0 0 0 8h20q2 0 2 2v12q0 2-2 2H7a4 4 0 0 1-4-4V8"/><path d="M8 8h14"/><path class="solid" d="M29 17h-7a3 3 0 0 0 0 6h7Z"/><path class="inverse" d="M23 20h.1"/>'
    };
    return key => '<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">'+shapes[key]+'</svg>';
})();
