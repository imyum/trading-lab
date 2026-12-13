"use strict";
// All values here are wall times in the journal's zone, never the OS zone.
const LabDates = (() => {
    const pad = n => String(n).padStart(2, "0");
    function fromParts(y, m, d) {
        const t = new Date(0);
        t.setUTCFullYear(y, m - 1, d);
        return t;
    }
    function dateText(t) {
        return t.getUTCFullYear() >= 1 && t.getUTCFullYear() <= 9999 ? t.toISOString().slice(0, 10) : null;
    }
    function parseDate(text) {
        const m = /^(\d{4})(?:[-/.年](\d{1,2})[-/.月](\d{1,2})日?|(\d{2})(\d{2}))$/.exec(text.trim());
        if (!m) return null;
        const month = +(m[2] || m[4]), day = +(m[3] || m[5]);
        const t = fromParts(+m[1], month, day);
        return t.getUTCMonth() === month-1 && t.getUTCDate() === day ? dateText(t) : null;
    }
    function parseTime(text) {
        const m = /^(\d{1,2})(?::?(\d{2}))(?::?(\d{2}))?$/.exec(text.trim().replaceAll("：",":"));
        if (!m || +m[1]>23 || +m[2]>59 || +m[3]>59) return null;
        return pad(m[1])+":"+m[2]+":"+(m[3] || "00");
    }
    function shift(date, months, days=0) {
        const [y,m,d] = date.split("-").map(Number);
        const last = fromParts(y,m+months+1,0).getUTCDate();
        return dateText(fromParts(y,m+months,Math.min(last,d)+days)) || date;
    }
    function addMinutes(stamp, minutes) {
        const t = new Date(stamp+"Z");
        t.setUTCMinutes(t.getUTCMinutes()+minutes);
        return dateText(t) ? t.toISOString().slice(0,19) : stamp;
    }
    function cells(date) {
        const [y,m] = date.split("-").map(Number);
        const start = (fromParts(y,m,1).getUTCDay()+6)%7;
        return Array.from({length:42},(_,i)=>dateText(fromParts(y,m,1-start+i)));
    }
    return {parseDate, parseTime, shift, addMinutes, cells, pad};
})();
if(typeof module!=="undefined") module.exports=LabDates;
