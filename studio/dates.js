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
    // All weeks intersecting the month, including the full boundary weeks.
    function periods(month,unit) {
        if(unit==="月")return Array.from({length:12},(_,i)=>{
            const start=month.slice(0,4)+"-"+pad(i+1)+"-01";
            return {start,end:shift(start,1,-1),label:(i+1)+" 月"};
        });
        const days=cells(month+"-01");
        if(unit==="周"){
            const weeks=[];
            for(let i=0;i<days.length;i+=7){
                const week=days.slice(i,i+7).filter(Boolean);
                if(!week.some(d=>d.startsWith(month)))continue;
                const start=week[0],end=week.at(-1);
                weeks.push({start,end,label:start.slice(5)+" – "+end.slice(5)});
            }
            return weeks;
        }
        return days.filter(d=>d?.startsWith(month)).map(d=>({start:d,end:d,label:String(+d.slice(-2))}));
    }
    function periodStart(day,unit){
        if(unit==="月")return day.slice(0,7)+"-01";
        if(unit==="周")return shift(day,0,-((new Date(day).getUTCDay()+6)%7));
        return day;
    }
    return {parseDate, parseTime, shift, addMinutes, cells, periods, periodStart, pad};
})();
if(typeof module!=="undefined") module.exports=LabDates;
