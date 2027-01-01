"use strict";

// Adapted from Trading Lab, Sites v8 (acf966b59a01). Keep the site's styles
// and button IDs local to this view, including across tab restores.
customElements.define(
    "trading-home",
    class extends HTMLElement {
        connectedCallback() {
            this.session = new AbortController();
            const { signal } = this.session;
            const root = this.shadowRoot || this.attachShadow({ mode: "open" });
            root.innerHTML = '<link rel="stylesheet" href="homepage.css">';
            const mount = () => {
                const splash = document.querySelector("#splash[open]");
                if (splash) splash.addEventListener("close", mount, { once: true, signal });
                else this.updateFeedLabel = mountHome(root, signal);
            };
            root.querySelector("link").addEventListener("load", mount, { once: true, signal });
        }
        disconnectedCallback() {
            this.session.abort();
            this.updateFeedLabel = null;
        }
    }
);

function mountHome(root, signal) {
    const template = document.createElement("template");
    template.innerHTML = /* HTML */ `
        <div id="app" lang="en">
            <canvas id="field" aria-hidden="true"></canvas>
            <div class="grain"></div>
            <div class="corner"></div>
            <div id="drag" aria-label="Drag to rotate wireframe"></div>
            <div id="feed-label"></div>
            <header class="right-top mono">
                <div>DESIGN EXPERIMENT</div>
                <div class="subtle">MARKET / LANGUAGE</div>
            </header>
            <section class="center">
                <div class="kicker">A framework for deliberate practice</div>
                <div class="title" role="group" id="title" aria-label="Trading Lab"></div>
                <div class="detail" id="detail">
                    <strong id="meaning">TEST</strong>
                    <span lang="zh-CN" id="translation">验证 · 用数据挑战假设</span>
                </div>
            </section>
            <div class="note mono" id="hint">DRAG TO ROTATE · HOVER / CLICK A LETTER</div>
            <footer class="footer">
                <div>
                    <div class="loadlabel mono">
                        <span id="status">FORMING</span>
                        <span id="percent">00%</span>
                    </div>
                    <div
                        class="progress"
                        role="progressbar"
                        aria-label="Intro progression"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        aria-valuenow="0"
                    >
                        <div id="bar"></div>
                    </div>
                </div>
                <button id="enter" class="enter" title="进入工作台" disabled>ENTER LAB</button>
                <div class="foot-right">
                    <button class="ctl" title="跳过动画" id="skip">SKIP</button>
                    <button class="ctl" id="replay" title="重新播放">REPLAY</button>
                    <button class="ctl" id="motion" title="切换动态效果">MOTION ON</button>
                </div>
            </footer>
        </div>
    `;
    root.append(template.content);
    const find = (id) => root.getElementById(id);
    const app = find("app"),
        title = find("title");
    const enter = find("enter"),
        skip = find("skip"),
        replay = find("replay"),
        motion = find("motion");
    const bar = find("bar"),
        percent = find("percent"),
        status = find("status"),
        detail = find("meaning"),
        translation = find("translation"),
        hint = find("hint");
    const feedLabel = find("feed-label");
    let frame;
    function requestDraw() {
        if (!frame && !signal.aborted) frame = requestAnimationFrame(run);
    }
    signal.addEventListener("abort", () => cancelAnimationFrame(frame), { once: true });

    const words = [
        ["TEST", "验证", "用数据挑战假设"],
        ["RECORD", "记录", "保留每次决策"],
        ["ANALYZE", "分析", "识别统计规律"],
        ["DIAGNOSE", "诊断", "区分结果与错误"],
        ["ITERATE", "迭代", "持续修正规则"],
        ["NAVIGATE", "探索", "穿越不同市场"],
        ["GROW", "成长", "让经验累积"],
        ["LEARN", "学习", "保持好奇"],
        ["ADAPT", "适应", "应对变化"],
        ["BUILD", "构建", "建立自己的系统"],
    ];
    let activeWord = -1,
        pinned = -1,
        hovered = -1,
        keyboardFocus = -1,
        phase = "intro",
        start = performance.now(),
        motionOn = !matchMedia("(prefers-reduced-motion: reduce)").matches,
        progress = 0;
    const letterEls = [];
    function choose(i) {
        letterEls.forEach((el, k) => {
            el.classList.toggle("selected", k === i);
            el.setAttribute("aria-pressed", k === i ? "true" : "false");
        });
        detail.textContent = words[i][0];
        translation.textContent = words[i][1] + " · " + words[i][2];
    }
    words.forEach((w, i) => {
        const l = document.createElement("button");
        l.className = "letter" + (i === 7 ? " space" : "");
        l.textContent = w[0][0];
        l.dataset.char = w[0][0];
        l.setAttribute("aria-label", w[0] + " — " + w[1]);
        l.tabIndex = -1;
        l.addEventListener("pointerenter", () => {
            if (phase === "ready") {
                hovered = i;
                refreshWord();
            }
        });
        l.addEventListener("pointerleave", () => {
            hovered = -1;
            refreshWord();
        });
        l.addEventListener("focus", () => {
            if (phase === "ready" && l.matches(":focus-visible")) {
                keyboardFocus = i;
                refreshWord();
            }
        });
        l.addEventListener("blur", () => {
            keyboardFocus = -1;
            refreshWord();
        });
        l.addEventListener("click", () => {
            if (phase !== "ready") return;
            pinned = pinned === i ? -1 : i;
            refreshWord();
        });
        title.append(l);
        letterEls.push(l);
    });
    function refreshWord() {
        if (phase !== "ready") return;
        requestDraw();
        activeWord = hovered >= 0 ? hovered : pinned >= 0 ? pinned : keyboardFocus;
        if (activeWord >= 0) {
            choose(activeWord);
            hint.textContent = pinned >= 0 ? "CLICK AGAIN / ESC TO RELEASE" : "PRICE BECOMES LANGUAGE";
        } else {
            for (const l of letterEls) {
                l.classList.remove("selected");
                l.setAttribute("aria-pressed", "false");
            }
            detail.textContent = "PRICE / STUDY";
            translation.textContent = "行情 · 从波动中提炼理解";
            hint.textContent = "DRAG TO ROTATE · HOVER / CLICK A LETTER";
        }
    }
    app.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && phase === "ready") {
            pinned = hovered = keyboardFocus = -1;
            root.activeElement?.blur();
            refreshWord();
        }
    });
    function setProgress(p) {
        const n = Math.round(p * 100),
            same = Math.round(progress * 100) === n;
        progress = p;
        if (same) return;
        bar.style.width = n + "%";
        percent.textContent = String(n).padStart(2, "0") + "%";
        bar.parentElement.setAttribute("aria-valuenow", n);
    }
    function finish() {
        title.style.opacity = "";
        title.style.transition = "";
        letterEls.forEach((l) => {
            l.style.opacity = "";
            l.style.transform = "";
            l.style.clipPath = "";
            l.style.filter = "";
            l.style.transition = "";
        });
        phase = "ready";
        pinned = hovered = keyboardFocus = -1;
        activeWord = -1;
        app.classList.add("ready");
        letterEls.forEach((l) => (l.tabIndex = 0));
        setProgress(1);
        status.textContent = "WORKSPACE READY";
        enter.disabled = false;
        skip.hidden = true;
        hint.textContent = "DRAG TO ROTATE · HOVER / CLICK A LETTER";
        refreshWord();
    }
    function startIntro() {
        title.style.opacity = "1";
        title.style.transition = "none";
        letterEls.forEach((l) => {
            l.classList.remove("selected");
            l.setAttribute("aria-pressed", "false");
            l.style.opacity = "0";
            l.style.transition = "none";
        });
        phase = "intro";
        activeWord = pinned = hovered = keyboardFocus = -1;
        app.classList.remove("ready");
        start = performance.now();
        enter.disabled = true;
        skip.hidden = false;
        letterEls.forEach((l) => (l.tabIndex = -1));
        setProgress(0);
        status.textContent = "FORMING";
        if (!motionOn) finish();
    }
    enter.addEventListener("click", () => desktopTabs.enterLab());
    skip.addEventListener("click", () => {
        finish();
        transition = null;
        projectMarket(targetChart);
        updateFeedLabel();
    });
    replay.addEventListener("click", () => {
        startIntro();
        resetMarket();
        requestDraw();
    });
    function setMotion(enabled) {
        motionOn = enabled;
        motion.textContent = motionOn ? "MOTION ON" : "MOTION OFF";
        motion.setAttribute("aria-pressed", motionOn);
        if (!motionOn && phase === "intro") finish();
        requestDraw();
    }
    motion.addEventListener("click", () => setMotion(!motionOn));
    const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
    const ease = (x) => {
        x = clamp(x);
        return x * x * (3 - 2 * x);
    };
    let W, H;
    function updateIntro(now) {
        if (phase !== "intro") return;
        const t = (now - start) / 1000;
        const p = clamp(t / 2.9);
        setProgress(p);
        status.textContent = t < 1.6 ? "ASSEMBLING" : "INITIALIZING";
        // The title makes its own entrance: a staggered, cut-mask typographic move.
        // White upper / graphite lower faces remain intact and align on landing.
        letterEls.forEach((l, i) => {
            const q = clamp((t - 0.2 - i * 0.085) / 1.12),
                e = 1 - Math.pow(1 - q, 3),
                settle = Math.sin(Math.PI * q) * 0.1;
            const dy = (1 - e) * (i % 2 ? 65 : -86),
                dx = (1 - e) * (i < 5 ? -46 : 46);
            const rot = (i % 2 ? 8 : -8) * (1 - e),
                clip = (1 - e) * 100;
            l.style.opacity = clamp(q * 3.3);
            l.style.transform =
                "translate3d(" +
                dx +
                "px," +
                dy +
                "px,0) rotate(" +
                rot +
                "deg) scale(" +
                (0.9 + 0.1 * e + settle) +
                ")";
            l.style.clipPath = i % 2 ? "inset(" + clip + "% 0 0 0)" : "inset(0 0 " + clip + "% 0)";
            l.style.filter = "blur(" + (1 - e) * 5 + "px)";
        });
        if (t >= 2.9) finish();
    }
    const c = find("field"),
        ctx = c.getContext("2d");
    let rotX = 0.28,
        rotY = 0.1,
        targetX = 0.28,
        targetY = 0.1,
        velX = 0,
        velY = 0,
        px = 0.5,
        py = 0.5,
        drag = false,
        lastX = 0,
        lastY = 0;
    function resize() {
        W = app.clientWidth;
        H = app.clientHeight;
        const DPR = Math.min(devicePixelRatio || 1, 1.8);
        c.width = Math.round(W * DPR);
        c.height = Math.round(H * DPR);
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    resize();
    const area = find("drag");
    area.addEventListener("pointerdown", (e) => {
        drag = true;
        lastX = e.clientX;
        lastY = e.clientY;
        try {
            area.setPointerCapture(e.pointerId);
        } catch {}
    });
    area.addEventListener("pointermove", (e) => {
        if (!drag) return;
        requestDraw();
        targetY += (e.clientX - lastX) * 0.007;
        targetX += (e.clientY - lastY) * 0.007;
        lastX = e.clientX;
        lastY = e.clientY;
    });
    function endDrag() {
        drag = false;
    }
    area.addEventListener("pointerup", endDrag);
    area.addEventListener("pointercancel", endDrag);
    let pointerActive = false;
    app.addEventListener("pointermove", (e) => {
        px = e.clientX / W;
        py = (e.clientY - app.getBoundingClientRect().top) / H;
        pointerActive = true;
    });
    app.addEventListener("pointerleave", () => {
        pointerActive = false;
    });
    window.addEventListener(
        "blur",
        () => {
            pointerActive = false;
            endDrag();
        },
        { signal }
    );
    function project(x, y, z, scale, rx, ry, roll) {
        let cy = Math.cos(ry),
            sy = Math.sin(ry),
            cx = Math.cos(rx),
            sx = Math.sin(rx),
            cz = Math.cos(roll),
            sz = Math.sin(roll);
        let X = x * cy - z * sy,
            Z = x * sy + z * cy,
            Y = y * cx - Z * sx;
        Z = y * sx + Z * cx;
        let f = 3.8 / (3.8 - Z);
        return [W / 2 + (X * cz - Y * sz) * scale * f, H / 2 + (X * sz + Y * cz) * scale * f, Z];
    }
    // A small, hand-drawn single-stroke alphabet. All paths start and end
    // on the same slanted baseline, so connected letters form one flowing line.
    const glyph = {
        a: [
            58,
            "M0 70 C9 62 18 35 33 36 C49 37 49 62 34 81 C18 101 7 81 20 57 C25 48 39 36 47 40 C45 58 32 80 43 83 Q50 83 58 70",
        ],
        b: [57, "M0 70 C10 55 42 8 39 5 C32 -8 11 44 15 68 C20 95 44 87 49 66 C54 45 37 42 28 58 Q34 76 57 70"],
        c: [51, "M0 70 C9 59 18 36 35 40 Q51 46 36 52 C22 39 9 72 24 83 Q38 89 51 70"],
        d: [
            61,
            "M0 70 C14 57 21 37 36 39 C49 40 49 57 34 79 C20 97 8 81 19 62 Q29 40 42 44 C49 31 61 0 58 1 C42 6 29 67 41 82 Q49 88 61 70",
        ],
        e: [50, "M0 70 C12 59 25 42 36 45 C52 50 33 69 13 67 C10 79 27 89 42 78 L50 70"],
        g: [
            60,
            "M0 70 C10 59 19 38 33 39 C49 40 49 59 34 78 C19 96 8 79 20 56 Q28 39 45 43 C43 62 27 113 17 115 C1 119 9 98 22 91 Q42 79 60 70",
        ],
        i: [35, "M0 70 Q10 57 22 43 Q17 52 13 68 Q8 84 21 82 Q27 79 35 70"],
        l: [39, "M0 70 C15 48 42 5 33 0 C18 -6 7 49 11 69 Q14 88 28 80 L39 70"],
        n: [64, "M0 70 Q13 54 22 40 Q18 56 12 77 Q27 47 39 43 C53 40 43 66 42 75 Q48 91 64 70"],
        o: [57, "M0 70 C13 55 20 37 35 41 C51 45 45 73 30 82 C12 93 10 67 22 53 C29 44 38 43 42 49 Q46 65 57 70"],
        p: [59, "M0 70 C14 54 25 39 25 40 L8 111 Q8 78 30 49 C43 35 58 48 51 67 C45 86 27 90 22 73 Q37 87 59 70"],
        r: [46, "M0 70 Q14 53 20 42 C16 34 12 43 21 49 Q36 53 39 45 Q25 73 33 80 Q40 82 46 70"],
        s: [51, "M0 70 Q17 53 29 40 C43 63 42 78 25 83 Q14 87 12 77 C25 90 37 84 51 70"],
        t: [44, "M0 70 C20 51 38 10 35 13 C22 14 15 54 12 70 Q9 86 24 82 Q36 78 44 70"],
        u: [65, "M0 70 Q12 54 22 41 C17 60 9 80 24 83 Q37 84 49 42 C44 62 38 76 47 83 Q55 84 65 70"],
        v: [57, "M0 70 Q16 46 23 41 C17 61 15 87 28 82 Q45 71 48 43 Q43 62 57 70"],
        w: [77, "M0 70 Q14 51 24 43 Q14 84 29 82 Q46 76 49 44 Q42 85 56 80 Q68 70 68 44 Q62 61 77 70"],
        y: [
            60,
            "M0 70 Q12 53 22 40 C15 59 10 79 24 82 Q39 83 49 41 C41 74 30 113 16 115 C0 117 12 96 26 91 Q43 82 60 70",
        ],
        z: [57, "M0 70 C12 53 30 38 45 43 Q48 50 22 67 C48 64 52 82 40 100 Q24 125 12 109 C4 94 38 81 57 70"],
    };
    const N = 240,
        SVG = "http://www.w3.org/2000/svg",
        sampler = document.createElementNS(SVG, "svg");
    sampler.setAttribute("width", "0");
    sampler.setAttribute("height", "0");
    app.append(sampler);
    function resample(points, n = N) {
        const ds = [0];
        for (let i = 1; i < points.length; i++)
            ds.push(
                ds[i - 1] +
                    Math.hypot(
                        points[i][0] - points[i - 1][0],
                        points[i][1] - points[i - 1][1],
                        points[i][2] - points[i - 1][2]
                    )
            );
        const out = [];
        let j = 1;
        for (let i = 0; i < n; i++) {
            const d = (ds[ds.length - 1] * i) / (n - 1);
            while (j < ds.length - 1 && ds[j] < d) j++;
            const a = points[j - 1],
                b = points[j],
                t = (d - ds[j - 1]) / Math.max(0.00001, ds[j] - ds[j - 1]);
            out.push(a.map((v, k) => v + (b[k] - v) * t));
        }
        return out;
    }
    function handWord(word) {
        let raw = [],
            offset = 0;
        const marks = [];
        for (const ch of word.toLowerCase()) {
            const [w, d] = glyph[ch];
            const path = document.createElementNS(SVG, "path");
            path.setAttribute("d", d);
            sampler.append(path);
            let len = path.getTotalLength();
            for (let k = 0; k <= Math.ceil(len / 2); k++) {
                const q = path.getPointAtLength((len * k) / Math.ceil(len / 2));
                raw.push([offset + q.x, q.y, 0]);
            }
            if (ch === "i") marks.push({ type: "dot", x: offset + 23, y: 31 });
            if (ch === "t") marks.push({ type: "cross", x: offset + 25, y: 43 });
            offset += w;
            path.remove();
        }
        const maxX = offset,
            unit = Math.min(2.85 / maxX, 0.009),
            minY = Math.min(...raw.map((p) => p[1])),
            maxY = Math.max(...raw.map((p) => p[1])),
            cy = (minY + maxY) / 2;
        const norm = (x, y) => [(x - maxX / 2) * unit, (y - cy) * unit, 0];
        return {
            points: resample(raw.map((p) => norm(p[0], p[1]))),
            marks: marks.map((m) => ({ ...m, p: norm(m.x, m.y) })),
        };
    }
    // Sampling the fixed letter paths is only needed once per window.
    const scripts = (mountHome.scripts ??= words.map((w) => handWord(w[0])));
    sampler.remove();
    function catmull(points) {
        const out = [];
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[Math.max(0, i - 1)],
                b = points[i],
                c = points[i + 1],
                d = points[Math.min(points.length - 1, i + 2)];
            for (let k = 0; k < 7; k++) {
                const t = k / 7,
                    t2 = t * t,
                    t3 = t2 * t;
                out.push(
                    b.map(
                        (v, j) =>
                            0.5 *
                            (2 * v +
                                (-a[j] + c[j]) * t +
                                (2 * a[j] - 5 * v + 4 * c[j] - d[j]) * t2 +
                                (-a[j] + 3 * v - 3 * c[j] + d[j]) * t3)
                    )
                );
            }
        }
        out.push(points.at(-1));
        return out;
    }
    function chartWidth() {
        return Math.min(1.88, (W * 0.94) / (2.96 * Math.min(W, H) * (W < 640 ? 0.29 : 0.28)));
    }
    function chartHeight() {
        return W < 640 ? 1.25 : 1.62;
    }
    function chartOffset() {
        return W < 640 ? 0.1 : 0.23;
    }
    function chartPoint(p) {
        return [p[0] * chartWidth(), p[1] * chartHeight() + chartOffset(), p[2]];
    }
    function curveFrom(a) {
        return resample(catmull(a.map((o) => chartPoint([o.x, -o.ema, 0.07 * Math.sin(o.x * 3)]))));
    }

    // Convert the shared downward SVG projection to the site's upward wireframe coordinates.
    // Only the display range changes. The EMA already includes all warm-up bars.
    function toWireframe(chart) {
        const high = Math.min(...chart.map((v) => Math.min(v.high, v.average)));
        const low = Math.max(...chart.map((v) => Math.max(v.low, v.average)));
        const norm = (y) => (0.88 * ((low + high) / 2 - y)) / (low - high);
        return chart.map((v, i) => ({
            x: -1.48 + (i * 2.96) / (chart.length - 1),
            o: norm(v.open),
            h: norm(v.high),
            l: norm(v.low),
            c: norm(v.close),
            ema: norm(v.average),
        }));
    }
    let chart = splashMarket.sample,
        candles = toWireframe(chart),
        market = curveFrom(candles);
    let current = market,
        lastTarget = -2,
        blend = 0,
        previous = current,
        morphStart = 0;
    let targetChart = chart, feedSource, feedTime, transition;
    function projectMarket(next) {
        chart = next;
        candles = toWireframe(chart);
        market = curveFrom(candles);
    }
    function alignMarket() {
        transition =
            chart === targetChart
                ? null
                : {
                      from: chart,
                      start: phase === "intro" ? Math.max(performance.now(), start + 1250) : performance.now(),
                      duration: chart === splashMarket.sample ? 1550 : 950,
                  };
        updateFeedLabel();
        requestDraw();
    }
    function resetMarket() {
        projectMarket(splashMarket.sample);
        current = previous = market;
        lastTarget = -2;
        blend = 0;
        alignMarket();
    }
    function advanceFeed(now) {
        if (!transition) return;
        const t = motionOn ? (now - transition.start) / transition.duration : 1;
        if (t < 0) return;
        projectMarket(splashChart.interpolate(transition.from, targetChart, t));
        if (t >= 1) {
            transition = null;
            updateFeedLabel();
        }
    }
    function showMarket(next, source, stamp) {
        targetChart = next;
        feedSource = source;
        feedTime = stamp;
        if (source === "sample") resetMarket();
        else alignMarket();
    }
    function updateFeedLabel() {
        c.dataset.market = transition ? "transition" : feedSource;
        c.dataset.bars = chart.length;
        const { provider, symbol } = db.preferences.splashMarket || defaultSplashMarket;
        let label = "SAMPLE";
        if (transition) label = "ALIGNING TO MARKET";
        else if (feedSource !== "sample") {
            const state = feedSource === "cache" ? "CACHED" : "SNAPSHOT";
            label = `${state} ${local(feedTime).slice(5)} ${db.settings.time_zone}`;
        }
        feedLabel.textContent = `${provider} ${symbol}  /  1H × ${chart.length}  /  EMA20  /  ${label}`;
    }
    window.addEventListener(
        "resize",
        () => {
            resize();
            market = curveFrom(candles);
            requestDraw();
        },
        { signal }
    );

    function proj(p, scale, rx, ry, roll, cy) {
        const result = project(p[0], p[1], p[2], scale, rx, ry, roll);
        result[1] += cy - H / 2;
        return result;
    }
    function drawPolyline(points, color, w = 0.8) {
        if (points.length < 2) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(points[0][0], points[0][1]);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
        ctx.stroke();
    }
    const rand = (() => {
        let seed = 20261230;
        return () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        };
    })();
    const particles = Array.from({ length: 116 }, () => {
        const a = rand() * Math.PI * 2,
            drift = 13 + rand() * 17;
        return {
            x: 0.025 + rand() * 0.95,
            y: 0.025 + rand() * 0.95,
            vx: Math.cos(a) * drift,
            vy: Math.sin(a) * drift,
            r: 0.55 + rand() * 1.05,
            alpha: 0.23 + rand() * 0.4,
            phase: rand() * Math.PI * 2,
            drift,
        };
    });
    function drawParticles(dt, time, reveal) {
        const count = W < 640 ? 64 : particles.length;
        const mx = px * W,
            my = py * H,
            radius = Math.min(150, Math.max(85, Math.min(W, H) * 0.145));
        for (let i = 0; i < count; i++) {
            const p = particles[i];
            if (motionOn && dt > 0) {
                let x = p.x * W,
                    y = p.y * H;
                // Ease back to cruising speed without undoing a bounce or a pointer deflection.
                const turn = Math.sin(time * 0.68 + p.phase) * 0.38 * dt,
                    heading = Math.atan2(p.vy, p.vx) + turn,
                    speed = Math.hypot(p.vx, p.vy),
                    cruise = speed + (p.drift - speed) * 1.45 * dt;
                p.vx = Math.cos(heading) * cruise;
                p.vy = Math.sin(heading) * cruise;
                if (pointerActive) {
                    const dx = x - mx,
                        dy = y - my,
                        d = Math.hypot(dx, dy);
                    if (d < radius) {
                        const away = (d > 0.5 ? Math.atan2(dy, dx) : p.phase) + 0.28,
                            edge = clamp(Math.min(x, W - x, y, H - y) / 28),
                            impulse = 520 * (1 - d / radius) ** 2 * edge * dt;
                        p.vx += Math.cos(away) * impulse;
                        p.vy += Math.sin(away) * impulse;
                        const limit = 155 / Math.max(155, Math.hypot(p.vx, p.vy));
                        p.vx *= limit;
                        p.vy *= limit;
                    }
                }
                x += p.vx * dt;
                y += p.vy * dt;
                // Mirror the overshoot so even a fast particle travels its full distance.
                if (x < p.r || x > W - p.r) {
                    x = 2 * (x < p.r ? p.r : W - p.r) - x;
                    p.vx = -p.vx;
                }
                if (y < p.r || y > H - p.r) {
                    y = 2 * (y < p.r ? p.r : H - p.r) - y;
                    p.vy = -p.vy;
                }
                p.x = x / W;
                p.y = y / H;
            }
            const a = p.alpha * (0.42 + 0.58 * reveal);
            if (i % 8 === 0) {
                ctx.fillStyle = "rgba(232,232,232," + a * 0.12 + ")";
                ctx.beginPath();
                ctx.arc(p.x * W, p.y * H, p.r * 2.8, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.fillStyle = "rgba(235,235,235," + a + ")";
            ctx.beginPath();
            ctx.arc(p.x * W, p.y * H, p.r, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    function geometry(time, dt) {
        ctx.clearRect(0, 0, W, H);
        const s = Math.min(W, H),
            mobile = W < 640;
        const cy = H * (mobile ? 0.33 : 0.31);
        ctx.strokeStyle = "#171717";
        ctx.lineWidth = 0.6;
        const step = mobile ? 38 : 56;
        ctx.beginPath();
        for (let x = (W / 2) % step; x < W; x += step) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x, H);
        }
        for (let y = (H / 2) % step; y < H; y += step) {
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
        }
        ctx.stroke();
        const target = phase === "ready" ? activeWord : -1;
        if (target !== lastTarget) {
            previous = current;
            lastTarget = target;
            morphStart = time;
        }
        const wanted = target < 0 ? market : scripts[target].points,
            t = motionOn ? ease((time - morphStart) / 0.8) : 1;
        current = t === 1 ? wanted : previous.map((p, i) => p.map((v, k) => v + (wanted[i][k] - v) * t));
        blend += ((target < 0 ? 0 : 1) - blend) * (motionOn ? 0.085 : 1);
        if (motionOn && !drag) {
            const idle = blend < 0.5;
            targetX += ((idle ? 0.31 : 0.08) + (py - 0.5) * 0.17 - targetX) * 0.025;
            targetY += ((idle ? -0.2 : -0.02) + (px - 0.5) * 0.22 - targetY) * 0.025;
        }
        if (motionOn) {
            velX = (velX + (targetX - rotX) * 0.09) * 0.78;
            velY = (velY + (targetY - rotY) * 0.09) * 0.78;
            rotX += velX;
            rotY += velY;
        } else {
            rotX = targetX;
            rotY = targetY;
        }
        const scale = s * (mobile ? 0.29 : 0.28),
            reveal = phase === "intro" ? ease((progress - 0.05) * 2.4) : 1,
            roll = 0;
        // Coordinate grid on the 3D market floor and axes.
        const gridAlpha = (1 - blend) * reveal;
        // Fit the projected market, not its unrotated coordinates. This leaves
        // symmetrical screen-space margins even when perspective shifts the scene.
        const rawP = (p) => proj(p, scale, rotX, rotY, roll, cy);
        let left = Infinity,
            right = -Infinity;
        for (const o of candles) {
            for (const x of [o.x - 0.017, o.x + 0.017])
                for (const y of [-o.h, -o.l]) {
                    const q = rawP(chartPoint([x, y, 0.05]));
                    left = Math.min(left, q[0]);
                    right = Math.max(right, q[0]);
                }
        }
        for (let i = 0; i < market.length; i += 4) {
            const v = market[i];
            for (const z of [-0.16, 0.16]) {
                const q = rawP([v[0], v[1], v[2] + z]);
                left = Math.min(left, q[0]);
                right = Math.max(right, q[0]);
            }
        }
        const middle = (left + right) * 0.5,
            fit = Math.min(1, (W * 0.89) / Math.max(1, right - left));
        const corrected = (x) => W / 2 + (x - middle) * fit;
        const P = (p) => {
            const q = rawP(p);
            q[0] = q[0] + (corrected(q[0]) - q[0]) * (1 - blend);
            return q;
        };
        const CP = (p) => {
            const q = rawP(chartPoint(p));
            q[0] = corrected(q[0]);
            return q;
        };
        for (let j = 0; j < 5; j++) {
            let zz = -0.18 + j * 0.09;
            drawPolyline([CP([-1.68, 0.77, zz]), CP([1.68, 0.77, zz])], "rgba(160,160,160," + 0.13 * gridAlpha + ")");
        }
        for (let i = 0; i < 8; i++) {
            let x = -1.68 + (i * 3.36) / 7;
            drawPolyline([CP([x, 0.77, -0.25]), CP([x, 0.77, 0.26])], "rgba(160,160,160," + 0.13 * gridAlpha + ")");
        }
        for (let i = 0; i < 5; i++) {
            const y = -0.7 + i * 0.33;
            const pts = [CP([-1.52, y, -0.12]), CP([1.58, y, -0.12])];
            drawPolyline(pts, "rgba(150,150,150," + 0.095 * gridAlpha + ")");
        }
        // OHLC structures, each deliberately outlined, like a miniature 3D chart.
        for (const o of candles) {
            const x = o.x,
                top = -Math.max(o.o, o.c),
                bot = -Math.min(o.o, o.c),
                w = 0.017,
                z = 0.05;
            const a = (o.c >= o.o ? 0.66 : 0.42) * gridAlpha;
            const body = [
                CP([x - w, top, z]),
                CP([x + w, top, z]),
                CP([x + w, bot, z]),
                CP([x - w, bot, z]),
                CP([x - w, top, z]),
            ];
            drawPolyline(body, "rgba(205,205,205," + a + ")", 0.9);
            drawPolyline([CP([x, -o.h, z]), CP([x, -o.l, z])], "rgba(200,200,200," + a + ")", 0.75);
            if (o.c >= o.o) {
                ctx.fillStyle = "rgba(190,190,190," + 0.09 * gridAlpha + ")";
                ctx.beginPath();
                body.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
                ctx.fill();
            }
        }
        // Shared 3D vertices: layers are a ribbon, not a flat font overlay.
        const layers = 9;
        for (let l = 0; l < layers; l++) {
            const f = l / (layers - 1),
                depth = (f - 0.5) * (0.29 + blend * 0.1),
                front = l === layers - 1;
            const pts = current.map((p, i) =>
                P([p[0] + (f - 0.5) * 0.025 * blend, p[1] + (f - 0.5) * 0.042 * blend, p[2] + depth])
            );
            const a = (front ? 0.76 : 0.1 + f * 0.12) * reveal * (0.75 + 0.25 * blend);
            drawPolyline(pts, "rgba(233,233,233," + a + ")", front ? 1.65 + blend * 0.9 : 0.75);
            if (front) {
                for (let i = 0; i < N; i += 13) {
                    const p = current[i];
                    drawPolyline(
                        [P([p[0] - 0.012 * blend, p[1] - 0.021 * blend, p[2] - (0.29 + blend * 0.1) / 2]), pts[i]],
                        "rgba(195,195,195," + 0.2 * reveal + ")",
                        0.65
                    );
                }
            }
        }
        if (target >= 0) {
            const markT = motionOn ? ease((time - morphStart - 0.8) / 0.37) : 1,
                opacity = markT;
            if (markT > 0) {
                for (const m of scripts[target].marks) {
                    const p = m.p;
                    if (m.type === "dot") {
                        for (let j = 0; j < 5; j++) {
                            const q = P([p[0], p[1] - 0.075 * (1 - markT), j * 0.055 - 0.08]);
                            ctx.fillStyle = "rgba(235,235,235," + (opacity * (j + 1)) / 5 + ")";
                            ctx.beginPath();
                            ctx.arc(q[0], q[1], (1.5 + j * 0.2) * markT, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    } else {
                        for (let j = 0; j < 5; j++)
                            drawPolyline(
                                [
                                    P([p[0] - 0.075 * markT, p[1] + 0.016 * markT, j * 0.055 - 0.08]),
                                    P([p[0] + 0.073 * markT, p[1] - 0.015 * markT, j * 0.055 - 0.08]),
                                ],
                                "rgba(235,235,235," + (opacity * (j + 1)) / 5 + ")",
                                j === 4 ? 2 : 0.7
                            );
                    }
                }
            }
        }
        feedLabel.style.opacity = 0.8 * reveal * (1 - blend);
        // Full-viewport particle field. Positions and velocities persist between
        // frames; never select a random path index or wrap a point to the other side.
        drawParticles(dt, time, reveal);
    }
    let time = 0,
        prev = performance.now();
    function run(now) {
        frame = null;
        const dt = motionOn ? clamp((now - prev) / 1000, 0, 0.05) : 0;
        prev = now;
        time += dt;
        updateIntro(now);
        advanceFeed(now);
        geometry(time, dt);
        if (motionOn) requestDraw();
    }
    startIntro();
    setMotion(motionOn);
    splashMarket.subscribe(showMarket, signal);
    return updateFeedLabel;
}
