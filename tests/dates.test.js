const test = require("node:test");
const assert = require("node:assert/strict");
const {parseDate,parseTime,shift,addMinutes,cells}=require("../studio/dates.js");

test("Compact and separated dates preserve the journal calendar",()=>{
    for(const value of ["2024/2/9","20240209","2024年2月9日","2024.02.09","2024-02-09"])
        assert.equal(parseDate(value),"2024-02-09");
    for(const invalid of ["20230229","2024-13-02","00000000","2024-06-31","202101"," "])
        assert.equal(parseDate(invalid),null);
});
test("24-hour clock accepts shorthand and rejects partial or out of range times",()=>{
    assert.equal(parseTime("935"),"09:35:00");
    assert.equal(parseTime("09：35"),"09:35:00");
    assert.equal(parseTime("235959"),"23:59:59");
    for(const invalid of ["24:00","10:62","12:12:60","10:","1",""])
        assert.equal(parseTime(invalid),null);
});
test("Jumping through leap days, month ends and multi-day date filters",()=>{
    assert.equal(shift("2024-02-29",12),"2025-02-28");
    assert.equal(shift("2021-01-31",1),"2021-02-28");
    assert.equal(shift("2021-01-02",0,-6),"2020-12-27");
    assert.equal(shift("2021-01-15",0,-29),"2020-12-17");
    assert.equal(shift("0001-01-01",-1),"0001-01-01");
});
test("Exit shortcuts handle crossing midnight without local timezone conversion",()=>{
    assert.equal(addMinutes("2024-02-29T23:55:19",5),"2024-03-01T00:00:19");
    assert.equal(addMinutes("2021-12-31T23:23:01",60),"2022-01-01T00:23:01");
});
test("The 6-week grid starts on Monday and includes adjacent dates",()=>{
    const a=cells("2021-01-15");
    assert.equal(a.length,42);
    assert.equal(a[0],"2020-12-28");
    assert.equal(a[4],"2021-01-01");
    assert.equal(a.at(-1),"2021-02-07");
});

test("Calendar periods include leap days and whole Monday to Sunday weeks",()=>{
    const {periods,periodStart}=require("../studio/dates.js");
    assert.equal(periodStart("2025-01-05","周"),"2024-12-30");
    assert.equal(periodStart("2024-12-30","周"),"2024-12-30");
    assert.equal(periodStart("2025-01-06","周"),"2025-01-06");
    assert.equal(periodStart("2024-02-29","月"),"2024-02-01");
    assert.equal(periodStart("2024-02-29","日"),"2024-02-29");
    assert.equal(periods("2024-02","日").length,29);
    assert.equal(periods("2024-02","月")[1].end,"2024-02-29");
    assert.equal(periods("2024-02","月").at(-1).end,"2024-12-31");
    const weeks=periods("2025-01","周");
    assert.equal(weeks[0].start,"2024-12-30");
    assert.equal(weeks[0].end,"2025-01-05");
    assert.equal(weeks.at(-1).end,"2025-02-02");
    assert.equal(periods("2021-02","周").length,4);
});
