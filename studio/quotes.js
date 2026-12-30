"use strict";

// 中文摘意，按作者和出处分组。页码锚点指向扫描件，可能与书中的印刷页码不同。
const tradingQuotes=[
    ["杰西·利弗莫尔","https://www.supertradersystem.com/library/Jesse_Livermore-How_To_Trade_In_Stocks_%281940_original%29-EN.pdf",[
        ["能让人赚钱的行情，不会天天来。","《How to Trade in Stocks》1940 年版 · 第 7 页",10],
        ["行情和判断相左，先问自己错在哪。","《How to Trade in Stocks》1940 年版 · 第 8 页",11],
        ["有了看法，先让行情来印证。","《How to Trade in Stocks》1940 年版 · 第 9 页",11],
        ["我赚得最多的几笔，往往开局就盈利。","《How to Trade in Stocks》1940 年版 · 第 10 页",12],
        ["交易中，希望和恐惧常常站错位置。","《How to Trade in Stocks》1940 年版 · 第 11 页",12],
        ["走势依然健康，就别急着兑现利润。","《How to Trade in Stocks》1940 年版 · 第 12 页",13],
        ["今天肯认小亏，明天才有本钱。","《How to Trade in Stocks》1940 年版 · 第 13 页",13],
        ["再顺手的交易法，也有失灵的时候。","《How to Trade in Stocks》1940 年版 · 第 14 页",14],
        ["把时间算进去，价格记录才活了起来。","《How to Trade in Stocks》1940 年版 · 第 15 页",14],
        ["别把失手的投机拖成长期投资。","《How to Trade in Stocks》1940 年版 · 第 16 页",15],
        ["股价看似太高，未必就到了顶。","《How to Trade in Stocks》1940 年版 · 第 19 页",16],
        ["头一笔已经亏了，别再加仓摊平。","《How to Trade in Stocks》1940 年版 · 第 20 页",17],
        ["股票也有脾气，各有各的走法。","《How to Trade in Stocks》1940 年版 · 第 21 页",17],
        ["持仓要有耐心，遇险要有警觉。","《How to Trade in Stocks》1940 年版 · 第 23 页",18],
        ["连战连捷之后，最容易丢掉分寸。","《How to Trade in Stocks》1940 年版 · 第 30 页",22],
        ["一只股票掉头，未必是整个市场转向。","《How to Trade in Stocks》1940 年版 · 第 31 页",22],
        ["昨日的领涨股，明天就可能让位。","《How to Trade in Stocks》1940 年版 · 第 33 页",23],
        ["急着赚来的快钱，往往也留不久。","《How to Trade in Stocks》1940 年版 · 第 39 页",26],
        ["一笔交易获利了结，先把一半利润另存起来。","《How to Trade in Stocks》1940 年版 · 第 40 页",27],
        ["一轮大行情，总要花时间走完。","《How to Trade in Stocks》1940 年版 · 第 46 页",30],
        ["突破之后走不动，本身就是警讯。","《How to Trade in Stocks》1940 年版 · 第 51 页",32],
        ["等不及关键点，贪小利反倒亏钱。","《How to Trade in Stocks》1940 年版 · 第 53 页",33],
        ["记下价格，细看形态，行情就开口了。","《How to Trade in Stocks》1940 年版 · 第 57 页",35],
        ["我分批做多，每次只在更高处加仓。","《How to Trade in Stocks》1940 年版 · 第 59 页",36],
        ["建仓时就要想清楚，看错了肯赔多少。","《How to Trade in Stocks》1940 年版 · 第 60 页",37],
        ["我没等到合适的时机，何必对市场生气？","《How to Trade in Stocks》1940 年版 · 第 63 页",38]
    ]],
    ["理查德·威科夫","https://upload.wikimedia.org/wikipedia/commons/7/7d/Studies_in_tape_reading_%28IA_studiesintaperea00wyckrich%29.pdf",[
        ["盘后多花些时间，弄清自己亏在哪。","《Studies in Tape Reading》1910 年版 · 第 8 页",14],
        ["读盘，读的是买卖双方的力量。","《Studies in Tape Reading》1910 年版 · 第 10 页",16],
        ["比起单笔规模，更要紧的是平均盈亏。","《Studies in Tape Reading》1910 年版 · 第 15 页",21],
        ["先摆事实，再作判断，最后下单。","《Studies in Tape Reading》1910 年版 · 第 17 页",23],
        ["安静下来，才听得清自己的判断。","《Studies in Tape Reading》1910 年版 · 第 18 页",24],
        ["消息传来时，行情往往已走在前面。","《Studies in Tape Reading》1910 年版 · 第 19 页",25],
        ["纸上交易，最不缺的就是耐心。","《Studies in Tape Reading》1910 年版 · 第 20 页",26],
        ["本金缩水时，切忌重仓搏翻本。","《Studies in Tape Reading》1910 年版 · 第 23 页",29],
        ["计较几分差价，容易乱了看盘的节奏。","《Studies in Tape Reading》1910 年版 · 第 31 页",37],
        ["开仓定好风险，别越做越大。","《Studies in Tape Reading》1910 年版 · 第 65 页",71],
        ["成交量是大是小，要和往常比。","《Studies in Tape Reading》1910 年版 · 第 78 页",84],
        ["单个信号，得放回当时的行情里看。","《Studies in Tape Reading》1910 年版 · 第 91 页",97],
        ["市场像拔河，认准强的一方再跟随。","《Studies in Tape Reading》1910 年版 · 第 103 页",109],
        ["利空不跌，留心背后的买盘。","《Studies in Tape Reading》1910 年版 · 第 104 页",110],
        ["做小波段，也要认清大方向。","《Studies in Tape Reading》1910 年版 · 第 106 页",112],
        ["波幅越小，交易成本越显得沉重。","《Studies in Tape Reading》1910 年版 · 第 118 页",124],
        ["遮住后面的走势，再来检验你的规则。","《Studies in Tape Reading》1910 年版 · 第 131 页",137],
        ["人容易记盈忘亏，账本却记得分明。","《Studies in Tape Reading》1910 年版 · 第 145 页",151],
        ["有时静观一阵，判断反倒更清楚。","《Studies in Tape Reading》1910 年版 · 第 146 页",152],
        ["别让长线持仓左右短线判断。","《Studies in Tape Reading》1910 年版 · 第 150 页",156],
        ["涨势中的缩量回调，未必是转向。","《Studies in Tape Reading》1910 年版 · 第 155 页",161],
        ["今天没有合意的机会，明天再来。","《Studies in Tape Reading》1910 年版 · 第 166 页",172],
        ["仓位大小，以不扰乱判断为度。","《Studies in Tape Reading》1910 年版 · 第 169 页",175],
        ["失眠拖慢了反应，今天就早点收手。","《Studies in Tape Reading》1910 年版 · 第 170 页",176],
        ["信号催我离场，我就不再算当天输赢。","《Studies in Tape Reading》1910 年版 · 第 173 页",179],
        ["别人的办法，终究得自己上场验证。","《Studies in Tape Reading》1910 年版 · 第 181 页",187]
    ]],
    ["杰里·帕克","https://www.toptradersunplugged.com/podcast/ttu145-jerry-parker-founder-of-chesapeake-capital/",[
        ["让每次亏损都足够小，让盈利的交易跑得远一点。","Top Traders Unplugged 访谈第 145 期 · 00:13:50"],
        ["做趋势交易，得能接受大笔浮盈最后变成亏损。","Top Traders Unplugged 访谈第 145 期 · 00:24:49"],
        ["把波动都算作风险，也会惩罚那些越赚越多的交易。","Top Traders Unplugged 访谈第 145 期 · 00:35:17"],
        ["我用入场当天的波动率定仓位，让不同市场的风险相当。","Top Traders Unplugged 访谈第 145 期 · 00:42:09"],
        ["亏损可以让你坐立不安，但不能让你出局。","Top Traders Unplugged 访谈第 145 期 · 00:46:20"],
        ["比较两种策略，别只看牛市顶峰的那张成绩单。","Top Traders Unplugged 访谈第 145 期 · 00:50:52"],
        ["浮盈回吐与本金受损，是两种不同的风险。","Top Traders Unplugged 访谈第 145 期 · 00:59:34"]
    ]],
    ["安德烈亚斯·克莱诺","https://mebfaber.com/2019/11/20/episode-188-andreas-clenow-trend-following-isabout-taking-a-lot-of-bets-on-a-very-large-number-of-markets/",[
        ["做趋势，分散持仓和控制风险，比琢磨出入场细节更要紧。","The Meb Faber Show 第 188 期访谈 · 趋势系统的出入场规则"],
        ["你说愿意承担百分之一的风险，是一天，还是一年？","The Meb Faber Show 第 188 期访谈 · 风险的时间尺度"],
        ["想要很高的回报，就得准备好承担很高的风险。","The Meb Faber Show 第 188 期访谈 · 风险与回报目标"],
        ["再喜欢一种策略，也别把全部资金押在它身上。","The Meb Faber Show 第 188 期访谈 · 组合中的趋势策略"],
        ["多头趋势策略受挫时，往往正是空头发挥作用的时候。","The Meb Faber Show 第 188 期访谈 · 期货做空的作用"],
        ["一项策略单看赚得不多，放进组合却可能很有价值。","The Meb Faber Show 第 188 期访谈 · 负相关策略"]
    ]],
    ["汤姆·多尔西","https://mebfaber.com/2018/08/29/episode-119-tom-dorsey-fundamentals-answer-the-first-question-what-should-i-buy-the-technical-side-answers-the-question-when/",[
        ["点数图记录的，归根到底就是供求的失衡。","The Meb Faber Show 第 119 期访谈 · 点数图原理"],
        ["两家公司基本面都好，我就让它们的股价掰掰手腕。","The Meb Faber Show 第 119 期访谈 · 可口可乐与百事可乐"],
        ["基本面回答买什么，技术面回答何时买。","The Meb Faber Show 第 119 期访谈 · 价值投资与择时"],
        ["面对一长串低估股，我想知道哪一只的买盘正占上风。","The Meb Faber Show 第 119 期访谈 · 等待需求转强"],
        ["同样五百只股票，换个权重，结果就可能大不相同。","The Meb Faber Show 第 119 期访谈 · 指数加权方式"],
        ["我先挑强势板块，再从中挑强势股。","The Meb Faber Show 第 119 期访谈 · 备兑看涨期权的选股"]
    ]],
    ["马蒂·伯金","https://mebfaber.com/2019/02/27/episode-144-marty-bergin-adapt-or-die/",[
        ["市场在变，交易系统不跟着变，就难以生存。","The Meb Faber Show 第 144 期访谈 · 系统的演进"],
        ["风险可以一点点调节，何必像电灯那样只有开和关？","The Meb Faber Show 第 144 期访谈 · 自适应风险控制"],
        ["接手资金之前，我先讲清楚什么行情会亏，可能亏多少。","The Meb Faber Show 第 144 期访谈 · 与新客户面谈"],
        ["危机一来，许多号称能分散风险的资产也跟着股票一起跌。","The Meb Faber Show 第 144 期访谈 · 金融危机中的相关性"],
        ["分配仓位时，我先算每项投资分走了多少风险。","The Meb Faber Show 第 144 期访谈 · 管理期货的配置比例"]
    ]],
    ["迈克·诺沃格拉茨","https://tim.blog/2020/08/08/mike-novogratz-transcript/",[
        ["我和顶尖交易员之间的差距，更多在纪律上。","The Tim Ferriss Show 第 451 期访谈 · 顶尖宏观交易员"],
        ["有了约束风险的规则，才敢相信自己的直觉。","The Tim Ferriss Show 第 451 期访谈 · 风控与直觉"],
        ["让持仓始终和自己的判断一致，比听起来难得多。","The Tim Ferriss Show 第 451 期访谈 · 观点与头寸"],
        ["究竟擅不擅长交易，时间久了，盈亏记录会告诉你。","The Tim Ferriss Show 第 451 期访谈 · 投资决策与记录"],
        ["越是靠直觉做交易，心里的不安往往越强。","The Tim Ferriss Show 第 451 期访谈 · 直觉型投资与套利"],
        ["先弄清自己的性格，再找适合自己的交易方式。","The Tim Ferriss Show 第 451 期访谈 · 不同的投资工作"]
    ]],
    ["爱德华·索普","https://tim.blog/2022/06/30/edward-o-thorp-2-transcript/",[
        ["我最早的交易优势，来自别人忽略了权证所剩的时间。","The Tim Ferriss Show 第 604 期访谈 · 早期权证交易"],
        ["为多卖一点钱而苦等十年，资金被占用的代价可能更大。","The Tim Ferriss Show 第 604 期访谈 · 卖房与机会成本"],
        ["对沿途的颠簸毫无准备，就很容易在谷底卖出。","The Tim Ferriss Show 第 604 期访谈 · 长期投资的颠簸"],
        ["能把钱放多久，取决于你什么时候非用这笔钱不可。","The Tim Ferriss Show 第 604 期访谈 · 长期投资的前提"]
    ]],
    ["琳达·拉施克","https://lindaraschke.net/wp-content/uploads/EBook_Updated.pdf",[
        ["读盘就像打网球，要看对手怎么把球打回来。","拉施克交易文集（2019） · 第 1 章 Tape Reading"],
        ["信号失灵的时候，有时比它应验时更有利可图。","拉施克交易文集（2019） · 第 1 章 Tape Reading"],
        ["开盘前就想好怎么做，也给计划留点余地。","拉施克交易文集（2019） · 第 2 章 Swing Trading Rules"],
        ["看错了就卖，重新看好还能买回来，别一路摊低成本。","拉施克交易文集（2019） · 第 2 章 Swing Trading Rules"],
        ["资金曲线开始下滑，我会检查自己是不是压力太大或疏忽了。","拉施克交易文集（2019） · 第 3 章 Notes from a Swing Trader"],
        ["等到亏钱才想止损，亏损已经左右了你的判断。","拉施克交易文集（2019） · 第 4 章 Day Trading SP"],
        ["真金白银下单时的那份忐忑，模拟交易教不会你。","拉施克交易文集（2019） · 第 4 章 Day Trading SP"],
        ["放松下来，反应会更快，时机也抓得更准。","拉施克交易文集（2019） · 第 5 章 Secrets of Top Trading"],
        ["最强劲的突破，往往不给你等回调再买的机会。","拉施克交易文集（2019） · 第 6 章 Volatility Breakout System"]
    ]],
    ["罗伯特·卡弗","https://www.toptradersunplugged.com/podcast/making-a-simple-system-and-sticking-to-it-robert-carver-author-trader/",[
        ["方向可以自己判断，仓位和止损可以交给规则。","Top Traders Unplugged 访谈第 89 期 · 半自动交易者"],
        ["仓位管得好，对预测精度的依赖就小得多。","Top Traders Unplugged 访谈第 89 期 · 仓位管理框架"],
        ["做主动交易的人都觉得自己高于平均水平，怎么可能呢？","Top Traders Unplugged 访谈第 89 期 · 过度自信"],
        ["反复调参凑出来的漂亮夏普比率，到了实盘很难重现。","Top Traders Unplugged 访谈第 89 期 · 交易系统与回测"],
        ["越盯着盘面和新闻，就越忍不住去干预系统。","Top Traders Unplugged 访谈第 89 期 · 监控系统"]
    ]],
    ["理查德·丹尼斯","https://www.trendfollowing.com/2013/02/10/day-trading-advice-from-richard-dennis/",[
        ["选定一套交易策略，弄懂它如何运作，再坚持执行。","Michael Covel《Day Trading Advice From Richard Dennis》转引 · 执行策略"]
    ]],
    ["瑞·达利欧","https://www.principles.com/principles/e0a8ddcd-2009-409d-9a71-9d8b8ae21feb/",[
        ["我宁愿少下几注，每一注都有把握，最好还彼此无关。","《原则》生活原则 · 谨慎信任人工智能"],
        ["每一项投资决定，我都得说清楚背后的逻辑。","《原则》生活原则 · 谨慎信任人工智能"]
    ]],
    ["瑞·达利欧","https://www.principles.com/principles/418eaeca-564f-41e8-bd90-8e0d042f28d5/",[
        ["共识早已写进价格。要赚到钱，你得与众不同，还得看对。","《原则》引言 · 我的原则及其由来"],
        ["一次好的失败，让你学到足够多，又不至于让你出局。","《原则》引言 · 我的原则及其由来"]
    ]],
    ["爱德华·索普","https://www.edwardothorp.com/wp-content/uploads/2016/11/TheKellyMoneyManagementSystem.pdf",[
        ["每次都押上全部本金，哪怕胜算占优，输一次也就出局了。","《The Kelly Money Management System》（1979） · 第 91 页，抛硬币示例",1],
        ["当胜率和赔率不变，下注比例也不变，金额随本金而变。","《The Kelly Money Management System》（1979） · 第 91 页，固定比例",1],
        ["按凯利法则，没有优势就不下注。","《The Kelly Money Management System》（1979） · 第 91 页，凯利法则",1],
        ["一笔交易即使优势很大，若十有九亏，也得把仓位放小。","《The Kelly Money Management System》（1979） · 第 92 页，凯利比例",2]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1977.html",[
        ["每股盈利创新高，先看看多用了多少股东的钱。","1977 年伯克希尔致股东信 · 开篇，净资产收益率"],
        ["长期投资的成绩单，要用企业多年的经营成果来写。","1977 年伯克希尔致股东信 · Insurance Investments，账面盈亏"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1978.html",[
        ["还想继续买进，就别急着盼股价上涨。","1978 年伯克希尔致股东信 · Insurance Investments，低估的持股"],
        ["对生意或价格信心不足，就不必买一点试试。","1978 年伯克希尔致股东信 · Insurance Investments，集中持股"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1979.html",[
        ["算清投资回报，得看缴完税后能多买多少东西。","1979 年伯克希尔致股东信 · Long Term Results，通胀与税负"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1980.html",[
        ["企业一时受挫，先看它赖以赚钱的优势还在不在。","1980 年伯克希尔致股东信 · GEICO Corp.，与美国运通的比较"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1981.html",[
        ["别为平庸的生意付双倍价钱，再指望奇迹发生。","1981 年伯克希尔致股东信 · General Acquisition Behavior，收购溢价"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1983.html",[
        ["衡量一家公司的进步，我看每股内在价值增长了多少。","1983 年伯克希尔致股东信 · 开篇，股东原则与每股价值"],
        ["账面价值记下过去的投入，内在价值要看未来的回报。","1983 年伯克希尔致股东信 · Corporate Performance，账面价值与内在价值"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1984.html",[
        ["公司以低于内在价值的价格回购，留下的每一股都更值钱。","1984 年伯克希尔致股东信 · Sources of Reported Earnings，股票回购"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1985.html",[
        ["船若年年漏水，换条船往往比埋头补漏更划算。","1985 年伯克希尔致股东信 · Shutdown of Textile Business，退出纺织业"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1986.html",[
        ["别人贪婪时要恐惧，别人恐惧时才去贪婪。","1986 年伯克希尔致股东信 · Marketable Securities，恐惧与贪婪"],
        ["算股东真正赚到的钱，别忘了扣掉维持竞争力的开支。","1986 年伯克希尔致股东信 · 附录，Owner Earnings"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1987.html",[
        ["市场再热闹，也得静下心来独立判断生意的好坏。","1987 年伯克希尔致股东信 · Marketable Securities，投资判断"],
        ["涨了很多、拿了很久，单凭这两点我都不会卖。","1987 年伯克希尔致股东信 · Marketable Securities，卖出条件"],
        ["若有更便宜或更看得懂的机会，我也会卖掉低估的股票。","1987 年伯克希尔致股东信 · Marketable Securities，资金调配"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1988.html",[
        ["做并购套利，别忘了算算并购告吹会亏多少。","1988 年伯克希尔致股东信 · Arbitrage，评估套利的四个问题"],
        ["生意出色，掌舵的人也出色，我们就乐意一直持有。","1988 年伯克希尔致股东信 · Marketable Securities，持有期限"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1989.html",[
        ["生意回报太低，买入时占的便宜会被时间慢慢吃掉。","1989 年伯克希尔致股东信 · Mistakes of the First Twenty-five Years，烟蒂投资"],
        ["投资中，我宁愿找一道能轻松跨过的矮栏。","1989 年伯克希尔致股东信 · Mistakes of the First Twenty-five Years，跨栏"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1990.html",[
        ["想知道企业到底赚了多少，财报数字只是起点。","1990 年伯克希尔致股东信 · Sources of Reported Earnings，经济利润"],
        ["我喜欢市场悲观时开出的价钱。","1990 年伯克希尔致股东信 · Marketable Securities，富国银行"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1991.html",[
        ["竞争优势的流失，对估值的打击可能远大于眼前的利润下滑。","1991 年伯克希尔致股东信 · A Change in Media Economics and Some Valuation Math，传媒估值"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1992.html",[
        ["新增资本回报太低，生意越做越大，股东反而越吃亏。","1992 年伯克希尔致股东信 · Common Stock Investments，增长的代价"],
        ["算出来的价值只比市价高一点，我就不买。","1992 年伯克希尔致股东信 · Common Stock Investments，买价与估值"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1993.html",[
        ["同一家企业，股价跌得更低，风险就一定更大吗？","1993 年伯克希尔致股东信 · Common Stock Investments，华盛顿邮报案例"],
        ["哪怕概率对你有利，也别把全部筹码押在一局。","1993 年伯克希尔致股东信 · Common Stock Investments，轮盘赌的例子"],
        ["想分散风险，就得挑那些成败互不相干的交易。","1993 年伯克希尔致股东信 · Common Stock Investments，独立交易"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1994.html",[
        ["何必拿对大盘的猜测，推翻对企业有根据的判断？","1994 年伯克希尔致股东信 · Common Stock Investments，买入价格与时机"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/1996.html",[
        ["能力圈有多大倒在其次，认清它的边界才要紧。","1996 年伯克希尔致股东信 · Common Stock Investments，能力圈"],
        ["不愿持有十年的股票，哪怕只买十分钟也别碰。","1996 年伯克希尔致股东信 · Common Stock Investments，选股期限"],
        ["学投资，先学会给企业估值，再学会看待市场报价。","1996 年伯克希尔致股东信 · Common Stock Investments，投资课程"]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2004ltr.pdf",[
        ["涨了好久才进场，低迷一阵就离场，来回折腾最伤回报。","2004 年伯克希尔致股东信 · PDF 第3页，常见投资失误",3],
        ["小道消息和热门题材，代替不了对一家企业的仔细估算。","2004 年伯克希尔致股东信 · PDF 第3页，选股依据",3]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2005ltr.pdf",[
        ["投资者换手越勤，留给中间人的那份就越大。","2005 年伯克希尔致股东信 · PDF 第17页，Gotrocks一家的寓言",17]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2007ltr.pdf",[
        ["一道需要不停重挖的护城河，终究守不住高回报。","2007 年伯克希尔致股东信 · PDF 第5页，企业的护城河",5]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2008ltr.pdf",[
        ["我不肯为多赚一点钱，赔上一夜安眠。","2008 年伯克希尔致股东信 · PDF 第15页，流动性与投资机会",15],
        ["掌声听多了，人就不容易重新审视自己的判断。","2008 年伯克希尔致股东信 · PDF 第15页，投资与认同",15]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2010ltr.pdf",[
        ["杠杆最让人上瘾的时候，恰是它帮你赚到钱的时候。","2010 年伯克希尔致股东信 · PDF 第21页，Life and Debt",21]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2011ltr.pdf",[
        ["上涨引来买家，买家又把上涨当成自己看对的证据。","2011 年伯克希尔致股东信 · PDF 第17页，黄金与追涨者",17]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2013ltr.pdf",[
        ["有人许诺让你快速致富，拒绝他也要快。","2013 年伯克希尔致股东信 · PDF 第17页，农场投资的启示",17],
        ["第一次掷硬币就猜对，下一次也不会因此多一分胜算。","2013 年伯克希尔致股东信 · PDF 第17页，投机与抛硬币",17]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2014ltr.pdf",[
        ["把近期要用的现金留足，别让自己被迫在低谷卖股。","2014 年伯克希尔致股东信 · PDF 第17页，波动与风险",17]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2017ltr.pdf",[
        ["借钱买股，暴跌时仓位还扛得住，心神却可能先乱了。","2017 年伯克希尔致股东信 · PDF 第9页，借钱持股与回撤",9],
        ["市场的信号灯，随时可能跳过黄灯，从绿直接转红。","2017 年伯克希尔致股东信 · PDF 第10页，股价大跌的时机",10]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2020ltr.pdf",[
        ["我买对了一家好公司，却因高估了它的盈利能力而买贵了。","2020 年伯克希尔致股东信 · PDF 第3页，Precision Castparts 收购失误",3]
    ]],
    ["沃伦·巴菲特","https://www.berkshirehathaway.com/letters/2022ltr.pdf",[
        ["少数几笔出色的投资，足以改变整个组合的长期回报。","2022 年伯克希尔致股东信 · PDF 第4页，The Secret Sauce",4]
    ]],
    ["计然","https://zh.wikisource.org/wiki/史記/卷129",[
        ["大旱时备船，洪水时备车。","《史记·货殖列传》 · 计然论时用"],
        ["看清什么有余、什么不足，才知道贵贱。","《史记·货殖列传》 · 计然论积贮"],
        ["贵到极处会转贱，贱到极处会转贵。","《史记·货殖列传》 · 计然论积贮"],
        ["价贵时卖出如弃尘土，价贱时买进如获珠玉。","《史记·货殖列传》 · 计然论积贮"],
        ["钱财要像流水一样周转。","《史记·货殖列传》 · 计然论积贮"]
    ]],
    ["白圭","https://zh.wikisource.org/wiki/史記/卷129",[
        ["做买卖要有权变的智慧、决断的勇气，也要有坚守的定力。","《史记·货殖列传》 · 白圭论治生"]
    ]],
    ["司马迁","https://zh.wikisource.org/wiki/史記/卷129",[
        ["白圭善察时变，别人抛弃时他收进，别人争抢时他卖出。","《史记·货殖列传》 · 记白圭"]
    ]],
    ["本杰明·格雷厄姆","https://borslabbet.se/wp-content/uploads/2023/01/A-Conversation-with-Ben-Graham-Financial-Analysts-Journal-1976.pdf",[
        ["希望、恐惧和贪婪，能让股价向两个方向走过头。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 1 页",1],
        ["华尔街的人常把市场和自己都看得太重。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 1 页",1],
        ["指望所有专家一起战胜市场，等于指望他们战胜自己。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 1 页",1],
        ["个人投资者能去大机构顾不上的地方挑选股票。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 2 页",2],
        ["每一笔买入，连同你付的价格，都得经得起客观推敲。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 2 页",2],
        ["买到的价值超过付出的价格，才有安全边际。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 2 页",2],
        ["用什么办法买，就该有一套与之相配的卖法。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 2 页",2],
        ["给每笔投资定下获利目标，也定下愿意等多久。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 2 页",2],
        ["选股研究做得再细，增加的收益也未必抵得过成本。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 3 页",3],
        ["我看重整组股票的成绩，不把希望押在个别股票上。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 3 页",3],
        ["投机者反复陷入过度乐观和恐慌，给投资者留下了机会。","《金融分析师杂志》访谈 A Conversation with Benjamin Graham（1976） · 第 4 页",4]
    ]],
    ["约翰·梅纳德·凯恩斯","https://laisve.lt/wp-content/uploads/2023/04/Keynes-The-General-Theory-of-Employment-Interest-and-Money.pdf",[
        ["许多职业投资者都在抢先揣摩市场的估值标准会怎么变。","《就业、利息和货币通论》第十二章 · 第 77–78 页",77],
        ["股市像选美，人人都在猜，大家心里的赢家会是谁。","《就业、利息和货币通论》第十二章 · 第 79 页",79],
        ["就名声而言，随众失败往往比独自成功更稳妥。","《就业、利息和货币通论》第十二章 · 第 79–80 页",79],
        ["投机者揣摩市场心理，实业家估量资产一生的收益。","《就业、利息和货币通论》第十二章 · 第 80 页",80],
        ["一旦实业成了投机漩涡里的泡沫，麻烦就大了。","《就业、利息和货币通论》第十二章 · 第 80 页",80],
        ["每个人都以为能随时抽身，所有人却无法同时抽身。","《就业、利息和货币通论》第十二章 · 第 81 页",81],
        ["许多长期投资所仰赖的，是人心中自发的乐观。","《就业、利息和货币通论》第十二章 · 第 81 页",81],
        ["信心与信贷，任一动摇都能引发崩盘，复苏却需要两者一起恢复。","《就业、利息和货币通论》第十二章 · 第 80 页",80]
    ]],
    ["约翰·博格","https://johncbogle.com/speeches/JCB_IPI_5-98.pdf",[
        ["看一笔投资，得同时看收益、风险、成本和时间。","The Four Dimensions of Investment Return（1998） · 第 1 页",1],
        ["扣去通胀，耀眼的账面回报可能所剩无几。","The Four Dimensions of Investment Return（1998） · 第 2 页",2],
        ["费用吃掉的，还有你承担风险才换来的那份报酬。","The Four Dimensions of Investment Return（1998） · 第 5 页",5],
        ["投资成本高到一定程度，连股债怎么配都得重新考虑。","The Four Dimensions of Investment Return（1998） · 第 6 页",6],
        ["复利会放大收益，也会放大每年那一点费用的代价。","The Four Dimensions of Investment Return（1998） · 第 8 页",8]
    ]],
    ["彼得·林奇","https://www.irishamerica.com/1994/09/lynchs-law/",[
        ["买股票是在拥有一家公司的份额，跟买彩票是两回事。","Irish America 访谈 Lynch’s Law（1994） · 股票与企业"],
        ["生意依旧好，八块钱时喜欢的股票，五块钱时就更该喜欢。","Irish America 访谈 Lynch’s Law（1994） · 市场回落"],
        ["几次看对赚到的大钱，就能弥补许多次看错的损失。","Irish America 访谈 Lynch’s Law（1994） · 投资失误"],
        ["我看好十年后的股市，至于一两年后的涨跌，抛硬币也行。","Irish America 访谈 Lynch’s Law（1994） · 长期走势"]
    ]],
    ["彼得·林奇","https://www.valuebeast.co.kr/guru/peter-lynch/docs/national-press-club-1994",[
        ["投资之前先问自己，市场跌下来时，我打算怎么办？","美国全国记者俱乐部演讲（1994） · 答教育金提问"]
    ]],
    ["彼得·林奇","https://www.valuebeast.co.kr/guru/peter-lynch/docs/national-press-club-1994-alt",[
        ["好公司的成长能延续多年，不必急着赶上上市第一天。","美国全国记者俱乐部演讲（1994） · 沃尔玛案例"]
    ]],
    ["彼得·林奇","https://cote100.com/en/between-the-lines/articles/in-the-long-run-the-stock-markets-track-corporate-earnings/",[
        ["短期涨跌难猜，长远看股价跟着企业利润走。","美国全国记者俱乐部演讲（1994） · 第 38 分钟，COTE 100 节录"]
    ]],
    ["彼得·林奇","https://www.fidelity.com/bin-public/060_www_fidelity_com/documents/learning-center/110322%20rewards%20exclusive_UnderstandtheChange-Transcript_%20F.pdf",[
        ["看资产负债表时，我先问这家公司能不能熬过眼前的难关。","富达访谈 Understanding the Changing World of Investing（2022） · 第 3 页",3],
        ["连公司靠什么赚钱都弄不懂，股价跌了又凭什么加仓？","富达访谈 Understanding the Changing World of Investing（2022） · 第 5 页",5],
        ["一问谁是长期投资者，满屋子的人都举手。","富达访谈 Understanding the Changing World of Investing（2022） · 第 3 页",3],
        ["我既留意刚起步的成长企业，也去落魄的行业里找机会。","富达访谈 Understanding the Changing World of Investing（2022） · 第 6 页",6]
    ]],
    ["霍华德·马克斯","https://www.oaktreecapital.com/docs/default-source/memos/2014-09-03-risk-revisited.pdf",[
        ["价格波动还有机会熬过去，永久损失却无从挽回。","Risk Revisited（2014） · 第 1 页",1],
        ["一笔交易赚了钱，仍然看不出当初亏钱的可能性有多大。","Risk Revisited（2014） · 第 2 页",2],
        ["承担风险之前，要看预期回报够不够补偿。","Risk Revisited（2014） · 第 3 页",3],
        ["想未来时，多想几种结果，再掂量各自的可能性。","Risk Revisited（2014） · 第 5 页",5],
        ["高风险若能保证高回报，又哪来的高风险？","Risk Revisited（2014） · 第 6 页",6],
        ["只持有同一类安全资产，也可能经不起一次冲击。","Risk Revisited（2014） · 第 12 页",12],
        ["当人人都对风险心存戒备，市场反倒比较安全。","Risk Revisited（2014） · 第 13 页",13],
        ["几年风平浪静，足以让危险的投资看起来很安全。","Risk Revisited（2014） · 第 13 页",13],
        ["越是设法避免亏损，越有可能错失机会。","Risk Revisited（2014） · 第 13 页",13],
        ["为求稳而买入优质资产，可能又冒了买得太贵的风险。","Risk Revisited（2014） · 第 13 页",13],
        ["别等前景转坏才开始控制风险。","Risk Revisited（2014） · 第 14 页",14],
        ["以为风险已尽在掌握，往往会让人做出格外冒险的事。","Risk Revisited（2014） · 第 14 页",14],
        ["把风险一概挡在门外，通常也就把收益挡在了门外。","Risk Revisited（2014） · 第 14 页",14]
    ]],
    ["霍华德·马克斯","https://www.oaktreecapital.com/insights/memo/selling-out",[
        ["一张涨了二十年的走势图，背后是多少次说服自己别卖。","Selling Out（2022） · Origins"],
        ["当初买入的理由站不住了，就该考虑减仓或卖出。","Selling Out（2022） · When Should Investors Sell?"],
        ["卖出之前先想想，收回来的钱还有什么更好的去处？","Selling Out（2022） · When Should Investors Sell?"],
        ["既然看好长期前景，何必为了躲一次可能的回调而卖出？","Selling Out（2022） · When Should Investors Sell?"],
        ["涨出来的大仓位，本身并不构成卖出的理由。","Selling Out（2022） · How Much Is Too Much to Hold?"],
        ["仓位可以设上限，却没有公式能精确算出上限该是多少。","Selling Out（2022） · How Much Is Too Much to Hold?"]
    ]],
    ["霍华德·马克斯","https://www.oaktreecapital.com/docs/default-source/memos/1991-04-11-first-quarter-client-performance.pdf",[
        ["市场情绪像钟摆，经过中点，却很少停在那里。","First Quarter Performance（1991） · 钟摆与市场情绪"],
        ["把市场推向极端的那股力量，也在为回摆蓄势。","First Quarter Performance（1991） · 钟摆与市场情绪"],
        ["市场走到极端时，尤其要警惕自己跟着人群走。","First Quarter Performance（1991） · 极端行情"]
    ]]
].flatMap(([author,url,entries])=>entries.map(([text,source,page])=>({
    text,author,source,url:page?url+"#page="+page:url
})));
