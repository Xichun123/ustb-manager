import http from "node:http";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

/**
 * Starts a local sanitized mock server implementing the USTB SSO, BYYT academic/selection,
 * Campus WiFi, and public notice article endpoints so E2E tests never touch real school systems.
 */
export function startMockUpstream(port = 0) {
  return new Promise((resolve, reject) => {
    let baseUrl = "";

    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", baseUrl || "http://127.0.0.1");
      const p = url.pathname;

      const sendJSON = (obj, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(obj));
      };

      const readBody = async () => {
        let body = "";
        for await (const chunk of req) body += chunk;
        return body;
      };

      // --- SSO endpoints (sanitized) ---
      if (p === "/idp/authCenter/authenticate") {
        res.writeHead(302, { Location: "/ac/#/index?lck=mock_lck_e2e&entityId=YW2025006" });
        return res.end();
      }
      if (p === "/idp/authn/queryAuthMethods") {
        return sendJSON({
          code: 200,
          data: { authMethods: [{ moduleCode: "userAndSms", authChainCode: "mock_chain" }] },
        });
      }
      if (p === "/idp/authn/getMicroQr") {
        return sendJSON({
          code: "200",
          data: {
            appId: "mock-app",
            returnUrl: `${baseUrl}/idp/authCenter/thirdPartyAuthEngine?thirdPartyAuthCode=microQr&lck=mock_lck_e2e`,
            url: `${baseUrl}/connect/qrpage`,
            randomToken: "mock-rand",
          },
        });
      }
      if (p === "/connect/qrpage") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(`<script>var sid = "e2e1234567890abcdef1234567890abc";</script>`);
      }
      if (p === "/connect/qrimg") {
        res.writeHead(200, { "Content-Type": "image/png" });
        return res.end(PNG_1X1);
      }
      if (p === "/connect/state") {
        return sendJSON({ code: 4 });
      }
      if (p === "/idp/captcha/checkOpen") {
        return sendJSON({ code: 200, data: true });
      }
      if (p === "/idp/captcha/getBlockPuzzle") {
        return sendJSON({
          code: 200,
          data: {
            originalImageBase64: PNG_1X1.toString("base64"),
            jigsawImageBase64: PNG_1X1.toString("base64"),
            token: "mock-puzzle-token",
          },
        });
      }

      // --- Public USTB Notice Article (same mock host allowed by FetchNoticeArticle) ---
      if (p === "/tztg/mock-article.htm") {
        const paragraphs = Array.from(
          { length: 14 },
          (_, i) =>
            `<p>${i + 1}. 请各单位和同学按规定时间核对信息。本段用于验证应用内长文阅读与弹窗防滚动穿透。</p>`
        ).join("");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(`<!doctype html><html><body>
          <header>导航噪音</header>
          <div class="articlePage">
            <div class="policyTitleNumber">教通知【2026】204号</div>
            <div class="articleTitle"><h3>关于开展2026年度本科教学评优的通知</h3></div>
            <div class="article">
              ${paragraphs}
              <p>附件：<a href="/files/template.docx">统计表模板.docx</a></p>
            </div>
          </div>
        </body></html>`);
      }

      // --- BYYT Profile ---
      if (p === "/UserManager/queryxsxx") {
        return sendJSON({
          content: {
            XH: "U202400001",
            XM: "林知行",
            YXMC: "计算机与通信工程学院",
            ZYMC: "计算机科学与技术",
            BJMC: "计科2401",
            NJMC: "2024",
            PYLX: "1",
          },
        });
      }
      if (p === "/user/me") {
        return sendJSON({
          xm: "林知行",
          bmmc: "计算机与通信工程学院",
          pylx: "1",
          role: [{ jsdm: "01", jsmc: "本科生" }],
        });
      }

      // --- Terms, Context & Calendar ---
      if (p === "/component/queryXnxq") {
        // Deliberately return "-1" / "-2" / "-3" to verify canonical Chinese term formatting
        return sendJSON({
          content: [
            { xn: "2026-2027", xq: "1", xnxq: "2026-2027-1", xqmc: "-1", sfdqxq: "1" },
            { xn: "2025-2026", xq: "3", xnxq: "2025-2026-3", xqmc: "-3", sfdqxq: "0" },
            { xn: "2025-2026", xq: "2", xnxq: "2025-2026-2", xqmc: "-2", sfdqxq: "0" },
          ],
        });
      }
      if (p === "/component/querydangqianxnxq") {
        return sendJSON({ XN: "2026-2027", XQ: "1", XNXQ: "2026-2027-1" });
      }
      if (p === "/component/getXnxqByRq") {
        return sendJSON({
          content: {
            rqxnxq: { xn: "2026-2027", xq: "1", xnxq: "2026-2027-1", zc: 14 },
          },
        });
      }
      if (p === "/Xiaoli/queryMonthList") {
        const body = await readBody();
        const form = new URLSearchParams(body);
        const requestedMonth = Number(form.get("yf")) || 12;
        const mm = Math.max(1, Math.min(12, requestedMonth));
        const yy = 2026;
        const dayInMonth = new Date(yy, mm, 0).getDate();
        const baseWeek = Math.max(1, mm - 8) * 4;
        const mmStr = String(mm).padStart(2, "0");
        const xlList = Array.from({ length: dayInMonth }, (_, i) => {
          const day = String(i + 1).padStart(2, "0");
          const week = baseWeek + Math.floor(i / 7);
          return { RQ: `${yy}-${mmStr}-${day}`, ZC: week, DJZ: week };
        });
        return sendJSON({
          monlist: [{ yy, mm, dayInMonth, label: `${yy}年${mmStr}月` }],
          xlList,
        });
      }

      // --- Schedule ---
      if (p === "/component/queryKbjg") {
        const times = [
          ["08:00", "08:45"], ["08:50", "09:35"], ["09:55", "10:40"], ["10:50", "11:30"],
          ["13:30", "14:15"], ["14:20", "15:05"], ["15:20", "16:05"], ["16:10", "16:55"],
          ["17:10", "17:55"], ["18:00", "18:45"], ["19:30", "20:15"], ["20:20", "21:05"], ["21:10", "21:55"],
        ];
        return sendJSON({ content: times.map(([kssj, jssj], i) => ({ xj: String(i + 1), kssj, jssj })) });
      }
      if (p === "/Xskbcx/queryBjkbcxList") {
        return sendJSON([
          { key: "xq1_jc1", ksjc: "1", jsjc: "2", sksj: "工程制图\n教师甲\n1-8周\n【学院路】制图室\n第1-2节" },
          { key: "xq1_jc1", ksjc: "1", jsjc: "2", sksj: "材料力学\n教师乙\n9-16周\n【学院路】教学楼 202\n第1-2节" },
          { key: "xq2_jc3", ksjc: 3, jsjc: 4, sksj: "工程伦理与科技发展\n教师丙\n1-16周\n综合楼 305" },
          { key: "xq3_jc5", ksjc: 5, jsjc: 6, sksj: "专业英语1-16周" },
          { key: "xq3_jc", ksjc: 5, jsjc: 6, sksj: "体育选修2-15周" },
          { key: "xq4_jc5", ksjc: 5, jsjc: 6, sksj: "数值计算\n教师丁\n2-16周(双)\n机房 206" },
          { key: "xq5_jc3", ksjc: 3, jsjc: 4, sksj: "课程设计\n教师戊\n11-16周\n实验楼 101" },
        ]);
      }
      if (p === "/Xskbcx/queryGwckbcxList") {
        const body = await readBody();
        const form = new URLSearchParams(body);
        if (form.get("xq") !== "1") return sendJSON([]);
        return sendJSON([
          { key: "xq2_jc1", ksjc: 1, jsjc: 2, kbxx: "大学摄影\n教师甲\n1-14周\n艺术楼 201" },
          { key: "xq4_jc3", ksjc: 3, jsjc: 4, sksj: "音乐鉴赏\n教师乙\n3-14周\n音乐厅" },
          { kcmc: "创新实践", qsjsz: "5-12周" },
        ]);
      }
      if (p === "/Xskbcx/queryXskbcxList") {
        return sendJSON([
          {
            id: "late", key: "xq3_jc13", ksjc: 13, jsjc: 13,
            kbxx: "夜间观测\n测试教师\n1-16周\n天文台",
          },
          { kcmc: "自主实践", qsjsz: "1-16周", kbxx: "自主实践 1-16周" },
          {
            id: "c1",
            kcdm: "CS301",
            key: "xq1_jc1",
            ksjc: 1,
            jsjc: 2,
            kbxx: "操作系统原理\n张明远\n1-16周\n【学院路】逸夫楼 302\n第1-2节",
          },
          {
            id: "c2",
            kcdm: "IS204",
            key: "xq4_jc3",
            ksjc: 3,
            jsjc: 4,
            kbxx: "信息系统分析与设计\n王思齐\n1-16周\n【学院路】逸夫楼 506\n第3-4节",
          },
        ]);
      }
      if (p === "/component/queryRlZcSj") {
        return sendJSON({
          content: [
            { xqj: 1, rq: "2026-12-14" },
            { xqj: 2, rq: "2026-12-15" },
            { xqj: 3, rq: "2026-12-16" },
            { xqj: 4, rq: "2026-12-17" },
            { xqj: 5, rq: "2026-12-18" },
            { xqj: 6, rq: "2026-12-19" },
            { xqj: 7, rq: "2026-12-20" },
          ],
        });
      }

      // --- Grades ---
      if (p === "/cjgl/grcjcx/grcjcx") {
        return sendJSON({
          content: {
            total: 2,
            list: [
              {
                id: "g1",
                rwid: "t1",
                xnxq: "2025-2026-2",
                kcdm: "CS201",
                kcmc: "数据结构与算法",
                xf: 4.0,
                xscj: "94",
                kcxz: "必修",
                kclb: "专业核心课",
                yxmc: "计通学院",
                bkcx: "正常考试",
                sfjg: "1",
                pm: 8,
                zrs: 142,
              },
              {
                id: "g2",
                rwid: "t2",
                xnxq: "2025-2026-2",
                kcdm: "MA202",
                kcmc: "概率论与数理统计",
                xf: 3.0,
                xscj: "89",
                kcxz: "必修",
                kclb: "学科基础课",
                yxmc: "数理学院",
                bkcx: "正常考试",
                sfjg: "1",
                pm: 19,
                zrs: 160,
              },
            ],
          },
        });
      }
      if (p === "/cjgl/grcjcx/getgpa") {
        return sendJSON({ ZYPM: 11, ZYRS: 142, HDXF: 118.5, TGKC: 52 });
      }
      if (p === "/cjgl/grcjcx/seeFx") {
        return sendJSON([
          { FXMC: "平时成绩", DF: 96, MF: 100, LJFXBZ: 30 },
          { FXMC: "期末考试", DF: 92, MF: 100, LJFXBZ: 70 },
        ]);
      }

      // --- Exams, Notices, Progress, Warnings ---
      if (p === "/kscxtj/queryXsksByxhList") {
        return sendJSON({
          list: [
            {
              ROW_ID: "ex-past",
              XN: "2026-2027",
              XQ: "1",
              KCDM: "CS210",
              KCMC: "计算机网络",
              KSSJDMC: "期中",
              KSRQ: "2026-11-10",
              KSRQ2: "11月10日",
              KSJTSJ: "09:00-11:00",
              DJZ: 9,
              XQJ: 2,
              XQJMC: "星期二",
              JXLMC: "逸夫楼",
              CDMC: "逸夫楼102",
              ZWH: "12",
            },
            {
              ROW_ID: "ex2",
              XN: "2026-2027",
              XQ: "1",
              KCDM: "CS301",
              KCMC: "操作系统原理",
              KSSJDMC: "期末",
              KSRQ: "2027-01-08",
              KSRQ2: "1月08日",
              KSJTSJ: "08:30-10:30",
              DJZ: 17,
              XQJ: 5,
              XQJMC: "星期五",
              JXLMC: "教学楼",
              CDMC: "教学楼401",
              ZWH: "08",
            },
            {
              ROW_ID: "ex1",
              XN: "2026-2027",
              XQ: "1",
              KCDM: "IS204",
              KCMC: "信息系统分析与设计",
              KSSJDMC: "期末",
              KSRQ: "2027-01-05",
              KSRQ2: "1月05日",
              KSJTSJ: "16:00-18:00",
              DJZ: 17,
              XQJ: 2,
              XQJMC: "星期二",
              JXLMC: "逸夫楼",
              CDMC: "逸夫楼506",
              ZWH: "24",
            },
          ],
        });
      }
      if (p === "/component/queryTongZhiGongGaoPage") {
        const list = Array.from({ length: 16 }, (_, i) => ({
          id: `n-${i + 1}`,
          bt: i === 0 ? "关于开展2026年度本科教学评优的通知" : `本科教学工作常规通知 ${i + 1}`,
          fsr: "教务处",
          fssj: `2026-12-${String(Math.max(1, 17 - i)).padStart(2, "0")} 15:28:25`,
          nr: i === 1 ? "请同学们按时查看期末考场座位号。" : "",
          sfzd: i === 0 ? "1" : "0",
          sfck: "0",
          wburl: i !== 1 ? `${baseUrl}/tztg/mock-article.htm` : "",
        }));
        return sendJSON({ pageNum: 1, pageSize: 20, total: list.length, list });
      }
      if (p === "/cjgl/cjzhtjcx/cjcx/getXs") {
        return sendJSON({
          content: [{ xh: "U202400001", pylx: "1", nj: "2024", xjid: "xj1", fah: "fah1" }],
        });
      }
      if (p === "/cjgl/cjzhtjcx/cjcx/queryBxkqk") {
        return sendJSON({
          content: {
            yqmsxf: { YQMS: 60, YQXF: 160 },
            ywcms: 52,
            wwcms: 8,
            ywcxf: 118.5,
            wwcxf: 41.5,
          },
        });
      }
      if (p === "/cjgl/cjzhtjcx/cjcx/queryMkyq") {
        return sendJSON({
          content: [
            {
              kzid: "root-null",
              title: "无",
              children: [
                { kzid: "m1", title: "通识教育课程", yqxdxf: 42, wc_xf: 42, sftg: "1", children: [] },
                { kzid: "m2", title: "专业教育课程", yqxdxf: 118, wc_xf: 76.5, sftg: "0", children: [] },
              ],
            },
          ],
        });
      }
      if (p === "/cjgl/cjzhtjcx/cjcx/queryXflbyq1") {
        return sendJSON({
          xflbyq: [
            { kclbdm: "practical", kclbmc: "实践教学", kcxzmc: "必修", yqwcxf: 12, ywcxf: 8 },
            { kclbdm: "art", kclbmc: "美育课程", kcxzmc: "选修", yqwcxf: 2, ywcxf: 0 },
          ],
        });
      }
      if (p === "/cjgl/cjzhtjcx/cjcx/queryFaKzkc") {
        const body = await readBody();
        const { current, kzid } = JSON.parse(body);
        const list =
          kzid !== "m2"
            ? []
            : Array.from({ length: current === 1 ? 20 : 1 }, (_, i) => {
                const earned = current === 2 || i >= 3;
                return {
                  kcdm: `T${current}-${i}`,
                  kcmc:
                    current === 2
                      ? "工程设计专题"
                      : i === 0
                        ? "算法分析"
                        : `工程训练专题 ${i}`,
                  xf: 2.5,
                  xnxq: earned ? "2025-20262" : "",
                  kkxnxq: "2026-2027-1",
                  xscj: earned ? "88" : "",
                };
              });
        return sendJSON({ content: { total: kzid === "m2" ? 21 : 0, list } });
      }
      if (p === "/cjgl/cjzhtjcx/cjcx/querykcxqlist") {
        const body = await readBody();
        const { kclbdm } = JSON.parse(body);
        return sendJSON(
          kclbdm === "practical"
            ? [
                { kcdm: "T1", kcmc: "工程实践与创新", xf: 2, sfjhnkc: "是", cj: "91", xnxq: "2025-2026-1" },
                { kcdm: "T2", kcmc: "跨学科实践", xf: 1, sfjhnkc: "否", cj: "通过", xnxq: "2025-2026-2" },
                { kcdm: "T3", kcmc: "综合实训", xf: 3, cj: "", kkxnxq: "2026-2027-2" },
              ]
            : []
        );
      }
      if (p === "/xjgl/xyyj/queryXnxq") {
        return sendJSON({ XN: "2025-2026", XQ: "2" });
      }
      if (p === "/xjgl/xyyj/queryxsXxcj_xs") {
        return sendJSON({ sfyyj: "0", sffb: "0", sfyhd: "0" });
      }

      // --- Course Selection ---
      if (p === "/Xsxk/queryXkdqXnxq") {
        return sendJSON({
          p_xn: "2026-2027",
          p_xq: "1",
          p_xnxq: "2026-20271",
          p_dqxn: "2026-2027",
          p_dqxq: "1",
          p_dqxnxq: "2026-20271",
        });
      }
      if (p === "/Xsxk/queryYxkc") {
        return sendJSON({
          xkgzszList: [
            { xkfsdm: "bx-b-b", xkfsmc: "专业必修课", xkms: "1" },
            { xkfsdm: "xx-b-b", xkfsmc: "专业选修课", xkms: "1" },
          ],
          yxkcList: [
            {
              id: "act-2",
              kcdm: "CS408",
              kcmc: "编译原理",
              dgjsmc: "孙海波",
              xf: 2.5,
              xkfsdm: "bx-b-b",
              sksj: "周五 1-2节",
              skdd: "教学楼 312",
              zqztxs: "已中签",
            },
            {
              id: "act-selected-xx",
              kcdm: "CS420",
              kcmc: "人工智能导论",
              dgjsmc: "周明",
              xf: 2.0,
              xkfsdm: "xx-b-b",
              sksj: "周四 7-8节",
              skdd: "逸夫楼 208",
              zqztxs: "已中签",
            },
          ],
        });
      }
      if (p === "/component/queryKkyx") {
        return sendJSON([{ YXDM: "01", YXMC: "计算机与通信工程学院" }]);
      }
      if (p === "/component/queryKclb") {
        return sendJSON({ content: [{ KCLBDM: "1", KCLBMC: "专业核心课" }] });
      }
      if (p === "/component/queryXiaoqu") {
        return sendJSON({ content: [{ XQDM: "1", XQMC: "学院路校区" }] });
      }
      if (p === "/Xsxk/queryXkggZx") {
        return sendJSON([
          {
            ggbt: "2026-2027学年第一学期选课须知",
            ggnr: "请在规定选课时段内完成选课，退课与提交均需二次确认。",
            fbsj: "2026-09-01 09:00",
          },
        ]);
      }
      if (p === "/Xsxk/queryKxrw") {
        const body = await readBody();
        const form = new URLSearchParams(body);
        if (form.get("p_kxsj_xqj")) {
          const matches = ["p_kxsj_xqj", "p_kxsj_ksjc", "p_kxsj_jsjc"]
            .map((k) => form.get(k))
            .join() === "1,1,2";
          const list = matches
            ? [
                {
                  id: "time-1",
                  kcdm: "CS510",
                  kcmc: "周一算法研讨",
                  xf: 2,
                  sksj: "周一 1-2节",
                  sfyx: "0",
                },
              ]
            : [];
          return sendJSON({ kxrwList: { total: list.length, list } });
        }
        const entries = [
          {
            id: "act-1",
            kcdm: "CS401",
            kcmc: "分布式系统设计与实践",
            dgjsmc: "刘致远",
            xf: 3.0,
            kclbmc: "专业选修课",
            xqmc: "学院路校区",
            sksj: "周三 5-6节",
            skdd: "逸夫楼 404",
            rl: 80,
            yxrs: 68,
            sfyx: "0",
          },
          {
            id: "act-full",
            kcdm: "CS412",
            kcmc: "计算机图形学",
            dgjsmc: "陈致",
            xf: 2.0,
            kclbmc: "专业选修课",
            xqmc: "学院路校区",
            sksj: "周二 7-8节",
            skdd: "逸夫楼 305",
            rl: 40,
            yxrs: 40,
            sfyx: "0",
          },
          {
            id: "act-2",
            kcdm: "CS408",
            kcmc: "编译原理",
            dgjsmc: "孙海波",
            xf: 2.5,
            kclbmc: "专业选修课",
            xqmc: "学院路校区",
            sksj: "周五 1-2节",
            skdd: "教学楼 312",
            rl: 60,
            yxrs: 60,
            sfyx: "1",
            xscj: "合格",
          },
          {
            id: "act-3",
            kcdm: "CS201",
            kcmc: "数据结构与算法",
            xf: 4,
            kclbmc: "专业核心课",
            xscj: "94",
            dgjsmc: "李老师",
            sksj: "周二 3-4节",
          },
          { id: "act-4", kcdm: "ME102", kcmc: "工程制图基础", xf: 2, kclbmc: "学科基础课", xscj: 0 },
          { id: "act-5", kcdm: "LAB2", kcmc: "创新实践Ⅱ", xf: 1, kclbmc: "实践", xscj: "待定" },
          { id: "act-6", kcdm: "LAB1", kcmc: "创新实践Ⅰ", xf: 0, kclbmc: "实践", xscj: "合格" },
        ];
        const keyword = form.get("p_kc_gjz") || "";
        const list = entries.filter((c) => [c.kcmc, c.kcdm, c.dgjsmc].some((s) => s?.includes(keyword)));
        return sendJSON({ kxrwList: { total: list.length, list } });
      }
      if (p === "/Xsxk/queryXkgwc") {
        return sendJSON({ gwcList: [] });
      }
      if (p === "/Xsxk/queryXsxkrzList") {
        return sendJSON([{ kcdm: "CS408", kcmc: "编译原理", czlx: "选课成功", czsj: "2026-09-02 10:15:08" }]);
      }
      if (p === "/Xsxk/cxmtctPd") {
        const body = await readBody();
        const form = new URLSearchParams(body);
        const actionId = form.get("p_id") || "";
        if (actionId === "blocked-id") {
          return sendJSON({ code: "-1", message: "当前课程不满足选课条件，禁止操作" });
        }
        if (actionId === "clear-id") {
          return sendJSON({ code: "1", message: "无时间冲突" });
        }
        // Return -9 conflict warning for safe preflight verification
        return sendJSON({ code: "-9", message: "与已选课程时间存在重叠，请确认" });
      }
      if (p === "/Xsxk/tuike") {
        return sendJSON({ jg: "1", message: "退课成功" });
      }
      if (p === "/Xsxk/delGouwuche") {
        return sendJSON({ jg: "1", message: "已从购物车移除" });
      }

      // --- Campus WiFi Portal (Dr.COM) & Self-Service endpoints ---
      if (p === "/wifi-portal/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(`<script>
          time='49026     ';flow='37563285  ';fsele=1;fee='125000    ';
          pwm=1;v6af=276991996;v6df=211228166;uid='U202400001';pwd='';
          v4ip='10.0.0.10';v6ip='2001:db8::1';
        </script>`);
      }
      if (p === "/Self/login/") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": "JSESSIONID=MOCK_WIFI_SID; Path=/",
        });
        return res.end(`<form>
          <input type="hidden" name="checkcode" value="8842">
          <div class="form-group hide" id="randomDiv"></div>
        </form>`);
      }
      if (p === "/Self/login/randomCode") {
        res.writeHead(200, { "Content-Type": "image/png" });
        return res.end(PNG_1X1);
      }
      if (p === "/Self/login/verify") {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": "JSESSIONID=MOCK_WIFI_AUTH; Path=/",
        });
        return res.end("ok");
      }
      if (p === "/Self/dashboard") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(
          `<script>window.user=(function(u){return u;})({"userName":"U202400001","leftMoney":12.5,"useFlow":36682.9,"leftFlow":86197.1,"userStatus":"正常","packageName":"校园网"});</script>`
        );
      }
      if (p === "/Self/dashboard/getOnlineList") {
        return sendJSON([
          { ip: "10.0.0.10", mac: "AA11BB22CC33", useFlow: 2816, loginTime: "2026-12-17 22:17:03" },
        ]);
      }
      if (p === "/Self/service/getMacList") {
        return sendJSON({
          rows: [
            ["1", "AA11BB22CC33", "MacOS", "2026-12-17 22:17:03", "10.0.0.10", "否", "MacBook Pro"],
            ["0", "AABBCCDDEEFF", "iOS", "2026-12-16 10:00:00", "10.0.0.11", "否", "iPhone"],
          ],
        });
      }
      if (p === "/Self/service/myMac") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(`<script>var ajaxCsrfToken = "mock-wifi-csrf-token-2026";</script>`);
      }
      if (p === "/Self/service/unbindmac") {
        return sendJSON({ success: true, msg: "解绑成功" });
      }
      if (p === "/Self/bill/getMonthPay") {
        const yearParam = Number(url.searchParams.get("year"));
        const year = Number.isInteger(yearParam) && yearParam >= 2000 ? yearParam : 2026;
        const startMs = Date.UTC(year, 10, 1, 0, 0, 0);
        const endMs = Date.UTC(year, 10, 30, 23, 59, 59);
        const flowMB = year === 2026 ? 36682.9 : 24576.0;
        const fee = year === 2026 ? 0.0 : 10.0;
        return sendJSON({
          rows: [[startMs, endMs, "校园网", fee, 0.0, 49026, flowMB, endMs]],
        });
      }
      if (p === "/Self/bill/getPayMent") {
        return sendJSON({
          rows: [[1793462400000, 20.0, "微信充值", "线上自助", "校园网充值"]],
        });
      }

      res.writeHead(404);
      res.end("not found: " + p);
    });

    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve({
        url: baseUrl,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}
