// SPDX-License-Identifier: AGPL-3.0-only
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");

const appRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(appRoot, "../..");

const cache = new Map();

function loadTs(filePath) {
  const resolved = path.resolve(filePath);
  if (cache.has(resolved)) return cache.get(resolved).exports;
  const source = fs.readFileSync(resolved, "utf8");
  const isTsx = resolved.endsWith(".tsx");
  const { outputText } = ts.transpileModule(source, {
    fileName: resolved,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: isTsx ? ts.JsxEmit.ReactJSX : ts.JsxEmit.None,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  cache.set(resolved, mod);
  const dir = path.dirname(resolved);
  const localRequire = (specifier) => {
    if (specifier === "@g3/worker-orders/product-key") {
      return loadTs(path.join(repoRoot, "workers/orders/src/lib/product-key.ts"));
    }
    if (specifier === "@g3/ui") {
      return {
        Badge: () => null,
        tones: {
          danger: "danger",
          warning: "warning",
          info: "info",
          success: "success",
          neutral: "neutral",
        },
      };
    }
    if (specifier === "react/jsx-runtime") {
      return { jsx: () => null, jsxs: () => null, Fragment: Symbol("Fragment") };
    }
    if (specifier.startsWith(".")) {
      const base = path.resolve(dir, specifier);
      for (const ext of ["", ".ts", ".tsx", ".js", ".cjs"]) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
          return loadTs(base + ext);
        }
      }
    }
    return Module.createRequire(resolved)(specifier);
  };
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", outputText);
  fn(mod.exports, localRequire, mod, resolved, dir);
  return mod.exports;
}

const { parseDollars, setTeamCurrency } = loadTs(path.join(appRoot, "src/shared/format.ts"));
const { parsePastedLink, parsePastedLinks, findByLink } = loadTs(
  path.join(appRoot, "src/plugins/catalog/link-match.ts"),
);
const { buildIndex, isCjk, searchIds, tokenize, tokenizeQuery } = loadTs(
  path.join(appRoot, "src/plugins/catalog/search.ts"),
);
const { listSearch, requestSearch } = loadTs(path.join(appRoot, "src/plugins/lists/search.ts"));
const { trackingUrl } = loadTs(path.join(appRoot, "src/plugins/receiving/tracking.ts"));

describe("parseDollars with CNY and USD", () => {
  test("parses ¥, ￥, $, commas, and whitespace", () => {
    assert.equal(parseDollars("¥38.50"), 3850);
    assert.equal(parseDollars("￥120"), 12000);
    assert.equal(parseDollars("¥ 1,234.56"), 123456);
    assert.equal(parseDollars("$12.50"), 1250);
    assert.equal(parseDollars("12.5"), 1250);
  });

  test("returns null for empty and NaN for invalid inputs", () => {
    assert.equal(parseDollars(""), null);
    assert.equal(parseDollars("   "), null);
    assert.equal(parseDollars("¥"), null);
    assert.ok(Number.isNaN(parseDollars("-10")));
    assert.ok(Number.isNaN(parseDollars("abc")));
    assert.ok(Number.isNaN(parseDollars("12.345")));
  });
});

describe("parsePastedLink and findByLink", () => {
  test("extracts URL, title, and vendor from Taobao share snippets", () => {
    const res = parsePastedLink(
      "【淘宝】https://e.tb.cn/h.gX9AbC?tk=secretTk&spm=a21n57 「M4内六角圆柱头螺丝 304不锈钢」 点击链接直接打开",
    );
    assert.deepEqual(res, {
      url: "https://e.tb.cn/h.gX9AbC?tk=secretTk",
      title: "M4内六角圆柱头螺丝 304不锈钢",
      vendor: "Taobao",
    });

    const taoCmd = parsePastedLink(
      "07￥ CZ0001 abcdefg https://m.tb.cn/h.xxxx?sm=123456 「高强度同步带轮」",
    );
    assert.deepEqual(taoCmd, {
      url: "https://m.tb.cn/h.xxxx?sm=123456",
      title: "高强度同步带轮",
      vendor: "Taobao",
    });
  });

  test("extracts Tmall, 1688, and JD links and strips tracking params", () => {
    assert.deepEqual(
      parsePastedLink(
        "【淘宝】https://detail.tmall.com/item.htm?id=712345678901&skuId=512&spm=a21n57.1.0.0 「铝型材角码」",
      ),
      {
        url: "https://detail.tmall.com/item.htm?id=712345678901&skuId=512",
        title: "铝型材角码",
        vendor: "Tmall",
      },
    );

    assert.deepEqual(
      parsePastedLink(
        "【1688】https://detail.1688.com/offer/678901234567.html?spm=a261y.7663282 「2020欧标铝型材」",
      ),
      {
        url: "https://detail.1688.com/offer/678901234567.html",
        title: "2020欧标铝型材",
        vendor: "1688",
      },
    );

    assert.deepEqual(parsePastedLink("【得力内六角扳手】京东 https://u.jd.com/AbCdEfG"), {
      url: "https://u.jd.com/AbCdEfG",
      title: "得力内六角扳手",
      vendor: "JD",
    });

    assert.deepEqual(
      parsePastedLink("https://item.m.jd.com/product/100012345678.html?utm_source=iosapp"),
      {
        url: "https://item.m.jd.com/product/100012345678.html",
        vendor: "JD",
      },
    );
  });

  test("handles bare Western URLs and rejects plain search queries", () => {
    assert.deepEqual(parsePastedLink("https://wcproducts.com/products/wcp-2073"), {
      url: "https://wcproducts.com/products/wcp-2073",
    });
    assert.equal(parsePastedLink("M4内六角螺丝"), null);
    assert.equal(parsePastedLink("1/2 hex bearing"), null);
    assert.equal(parsePastedLink("【淘宝】没有链接"), null);
    assert.equal(parsePastedLink("   "), null);
  });

  test("findByLink matches Taobao/Tmall/1688/JD catalog items from URLs or share snippets", () => {
    const items = [
      {
        id: 1,
        url: "https://item.taobao.com/item.htm?id=111222",
        storeVariantId: null,
        linkKind: "product",
      },
      {
        id: 2,
        url: "https://detail.tmall.com/item.htm?id=333444",
        storeVariantId: "888",
        linkKind: "product",
      },
      {
        id: 3,
        url: "https://detail.tmall.com/item.htm?id=333444",
        storeVariantId: "999",
        linkKind: "product",
      },
      {
        id: 4,
        url: "https://detail.1688.com/offer/555666.html",
        storeVariantId: null,
        linkKind: "product",
      },
      {
        id: 5,
        url: "https://item.jd.com/1000777888.html",
        storeVariantId: null,
        linkKind: "product",
      },
    ];

    assert.equal(
      findByLink(
        items,
        "【淘宝】https://h5.m.taobao.com/awp/core/detail.htm?id=111222&skuId=777&spm=a 「螺丝」",
      )?.id,
      1,
    );
    assert.equal(
      findByLink(items, "https://detail.tmall.hk/hk/item.htm?id=333444&skuId=999&abbucket=1")?.id,
      3,
    );
    assert.equal(findByLink(items, "https://detail.tmall.com/item.htm?id=333444&skuId=000"), null);
    assert.equal(findByLink(items, "https://m.1688.com/offer/555666.html")?.id, 4);
    assert.equal(findByLink(items, "https://item.m.jd.com/product/1000777888.html")?.id, 5);
  });

  test("parsePastedLinks preserves single and multi-line share-snippet titles alongside Western URLs", () => {
    assert.deepEqual(
      parsePastedLinks(
        "帮我买这个：\n【淘宝】https://e.tb.cn/h.gX9AbC?tk=secretTk&spm=a21n57\n「M4内六角圆柱头螺丝 304不锈钢」 点击链接直接打开",
      ),
      [
        {
          url: "https://e.tb.cn/h.gX9AbC?tk=secretTk",
          title: "M4内六角圆柱头螺丝 304不锈钢",
          vendor: "Taobao",
        },
      ],
    );

    assert.deepEqual(
      parsePastedLinks(
        [
          "【淘宝】https://e.tb.cn/h.111 「M5沉头螺丝」",
          "https://wcproducts.com/products/wcp-2073",
          "【京东】https://u.jd.com/222 「铝型材角码」",
        ].join("\n"),
      ),
      [
        { url: "https://e.tb.cn/h.111", title: "M5沉头螺丝", vendor: "Taobao" },
        { url: "https://wcproducts.com/products/wcp-2073" },
        { url: "https://u.jd.com/222", title: "铝型材角码", vendor: "JD" },
      ],
    );
  });
});

describe("CJK-friendly catalog and list search", () => {
  test("tokenizes full-width punctuation, Han/ASCII boundaries, symbols, and CJK segments", () => {
    const tokens = tokenize("304不锈钢M4内六角螺丝（黑），加长");
    assert.ok(tokens.includes("304"));
    assert.ok(tokens.includes("m4"));
    assert.ok(tokens.includes("螺丝"));
    assert.ok(tokens.includes("不锈"));
    assert.ok(tokens.includes("黑"));
    assert.ok(tokens.includes("加长"));
    assert.equal(isCjk("螺丝"), true);
    assert.equal(isCjk("bearing"), false);

    assert.ok(tokenize("M5-内六角沉头螺丝").includes("m5"));
    assert.ok(tokenize("螺丝×100").includes("100"));
    assert.ok(tokenize("100℃铝").includes("100"));
    assert.ok(tokenize("100℃铝").includes("铝"));
    assert.ok(tokenize("wcp-2073").includes("wcp-2073"));
    assert.ok(tokenize("10-32").includes("10-32"));

    // 2+ char CJK queries must not emit bare 1-char unigrams.
    assert.deepEqual(tokenizeQuery("角码"), ["角码"]);
    assert.deepEqual(tokenizeQuery("螺钉"), ["螺钉"]);
    assert.deepEqual(tokenizeQuery("铝板"), ["铝板"]);
    assert.deepEqual(tokenizeQuery("铝"), ["铝"]);
  });

  test("matches CJK, mixed CJK/ASCII, and English/imperial catalog queries without CJK fuzzy noise", () => {
    const items = [
      {
        id: 1,
        name: "304不锈钢M4内六角圆柱头螺丝（100只装）",
        familyId: null,
        sku: "TB-M4-12",
        vendor: "Taobao",
        category: "Fasteners",
        options: { 长度: "12mm" },
      },
      {
        id: 2,
        name: "0.500 in Hex Flanged Bearing",
        familyId: null,
        sku: "WCP-0320",
        vendor: "WCP",
        category: "Bearings",
        options: {},
      },
      {
        id: 3,
        name: "2020欧标工业铝型材 1米",
        familyId: null,
        sku: null,
        vendor: "1688",
        category: "Raw Stock",
        options: {},
      },
      {
        id: 4,
        name: "M5-内六角沉头螺丝",
        familyId: null,
        sku: "10-32",
        vendor: "Taobao",
        category: "Fasteners",
        options: {},
      },
      {
        id: 5,
        name: "螺丝×100",
        familyId: null,
        sku: null,
        vendor: "1688",
        category: "Fasteners",
        options: {},
      },
      {
        id: 6,
        name: "100℃铝",
        familyId: null,
        sku: "wcp-2073",
        vendor: "1688",
        category: "Raw Stock",
        options: {},
      },
      {
        id: 7,
        name: "2020铝型材角码",
        familyId: null,
        sku: null,
        vendor: "1688",
        category: "Raw Stock",
        options: {},
      },
      {
        id: 8,
        name: "直角编码器支架",
        familyId: null,
        sku: null,
        vendor: "Taobao",
        category: "Sensors",
        options: {},
      },
    ];
    const index = buildIndex(items, new Map());

    assert.deepEqual(searchIds(index, "螺丝").sort(), [1, 4, 5]);
    assert.deepEqual(searchIds(index, "内六角").sort(), [1, 4]);
    assert.deepEqual(searchIds(index, "内六角螺丝").sort(), [1, 4]);
    assert.deepEqual(searchIds(index, "不锈钢"), [1]);
    assert.deepEqual(searchIds(index, "M4内六角"), [1]);
    assert.deepEqual(searchIds(index, "M4 螺丝"), [1]);
    assert.deepEqual(searchIds(index, "螺丝，12mm"), [1]);
    assert.equal(searchIds(index, "欧标铝型材")[0], 3);
    assert.deepEqual(searchIds(index, "螺").sort(), [1, 4, 5]);

    // ASCII/numeric tokens adjacent to CJK + symbols and hyphenated SKUs.
    assert.deepEqual(searchIds(index, "M5"), [4]);
    assert.ok(searchIds(index, "100").includes(5));
    assert.ok(searchIds(index, "100").includes(6));
    assert.deepEqual(searchIds(index, "10-32"), [4]);
    assert.deepEqual(searchIds(index, "wcp-2073"), [6]);

    // 2+ char CJK compound terms do not degrade to unigrams; single-char queries still work.
    assert.deepEqual(searchIds(index, "角码"), [7]);
    assert.deepEqual(searchIds(index, "螺钉"), []);
    assert.deepEqual(searchIds(index, "铝板"), []);
    assert.deepEqual(searchIds(index, "螺帽"), []);
    assert.ok(searchIds(index, "铝").includes(7));
    assert.ok(searchIds(index, "铝").includes(6));

    // Existing English/imperial normalization and ASCII fuzzy search stay intact.
    assert.deepEqual(searchIds(index, '1/2" hex bearing'), [2]);
    assert.deepEqual(searchIds(index, "bearnig"), [2]);
    assert.ok(tokenizeQuery("内六角螺丝").includes("螺丝"));
  });

  test("lists requestSearch and listSearch support CJK, mixed tokens, and compound precision", () => {
    const requests = [
      {
        id: 10,
        title: "Taobao – 304不锈钢M4内六角圆柱头螺丝",
        sku: "M4-16",
        vendor: "Taobao",
        variant: "16mm",
        categoryName: "Hardware",
        requesterName: "Li Hua",
        reason: "机器人底盘装配",
        status: "requested",
        priority: "high",
      },
      {
        id: 11,
        title: "WCP – 1/2 in Hex Bearing",
        sku: "WCP-0320",
        vendor: "WCP",
        variant: null,
        categoryName: "Bearings",
        requesterName: "Alex",
        reason: "Intake",
        status: "approved",
        priority: "normal",
      },
      {
        id: 12,
        title: "M5-内六角沉头螺丝",
        sku: "10-32",
        vendor: "Taobao",
        variant: null,
        categoryName: "Hardware",
        requesterName: "Li Hua",
        reason: "螺丝×100",
        status: "requested",
        priority: "normal",
      },
      {
        id: 13,
        title: "2020铝型材角码",
        sku: null,
        vendor: "1688",
        variant: null,
        categoryName: "Raw Stock",
        requesterName: "Li Hua",
        reason: "100℃铝",
        status: "requested",
        priority: "normal",
      },
      {
        id: 14,
        title: "直角编码器支架",
        sku: null,
        vendor: "Taobao",
        variant: null,
        categoryName: "Sensors",
        requesterName: "Li Hua",
        reason: "",
        status: "requested",
        priority: "normal",
      },
    ];
    const findReq = requestSearch(requests);
    assert.deepEqual(
      findReq("内六角螺丝")
        .map((r) => r.id)
        .sort(),
      [10, 12],
    );
    assert.deepEqual(
      findReq("底盘").map((r) => r.id),
      [10],
    );
    assert.deepEqual(
      findReq("M4 螺丝").map((r) => r.id),
      [10],
    );
    assert.deepEqual(
      findReq("M5").map((r) => r.id),
      [12],
    );
    assert.deepEqual(
      findReq("100")
        .map((r) => r.id)
        .sort(),
      [12, 13],
    );
    assert.deepEqual(
      findReq("角码").map((r) => r.id),
      [13],
    );
    assert.deepEqual(
      findReq("螺钉").map((r) => r.id),
      [],
    );
    assert.deepEqual(
      findReq("铝板").map((r) => r.id),
      [],
    );
    assert.deepEqual(
      findReq("螺帽").map((r) => r.id),
      [],
    );
    assert.deepEqual(
      findReq('0.5" bearnig').map((r) => r.id),
      [11],
    );

    const findList = listSearch([
      { id: 1, name: "机械组常用螺丝清单", description: "M4和M5内六角", createdByName: "李华" },
      { id: 2, name: "Drivetrain", description: "Main gearboxes", createdByName: "Alex" },
    ]);
    assert.deepEqual(
      findList("螺丝清单").map((l) => l.id),
      [1],
    );
    assert.deepEqual(
      findList("M5 内六角").map((l) => l.id),
      [1],
    );
    assert.deepEqual(
      findList("drivetrian").map((l) => l.id),
      [2],
    );
  });
});

describe("trackingUrl for Chinese couriers and CNY fallback", () => {
  test("detects SF, JD, YTO, ZTO, STO, Yunda, and EMS", () => {
    setTeamCurrency("USD");
    assert.deepEqual(trackingUrl("SF1234567890123"), {
      label: "顺丰 SF",
      href: "https://www.kuaidi100.com/chaxun?nu=SF1234567890123",
    });
    assert.deepEqual(trackingUrl("sf 123456789012345"), {
      label: "顺丰 SF",
      href: "https://www.kuaidi100.com/chaxun?nu=sf123456789012345",
    });
    assert.deepEqual(trackingUrl("JDX012345678901"), {
      label: "京东物流",
      href: "https://www.kuaidi100.com/chaxun?nu=JDX012345678901",
    });
    assert.deepEqual(trackingUrl("YT1234567890123"), {
      label: "圆通 YTO",
      href: "https://www.kuaidi100.com/chaxun?nu=YT1234567890123",
    });
    assert.deepEqual(trackingUrl("78123456789012"), {
      label: "中通 ZTO",
      href: "https://www.kuaidi100.com/chaxun?nu=78123456789012",
    });
    assert.deepEqual(trackingUrl("771234567890123"), {
      label: "申通 STO",
      href: "https://www.kuaidi100.com/chaxun?nu=771234567890123",
    });
    assert.deepEqual(trackingUrl("431234567890123"), {
      label: "韵达",
      href: "https://www.kuaidi100.com/chaxun?nu=431234567890123",
    });
    assert.deepEqual(trackingUrl("EA123456789CN"), {
      label: "EMS",
      href: "https://www.kuaidi100.com/chaxun?nu=EA123456789CN",
    });
  });

  test("preserves UPS, USPS, and FedEx detection", () => {
    setTeamCurrency("CNY");
    assert.equal(trackingUrl("1Z999AA10123456784").label, "UPS");
    assert.equal(trackingUrl("9400100000000000000000").label, "USPS");
    assert.equal(trackingUrl("8212345678").label, "USPS");
    assert.equal(trackingUrl("770000000000").label, "FedEx");
    assert.equal(trackingUrl("123456789012345").label, "FedEx");
    assert.equal(trackingUrl("12345678901234567890").label, "FedEx");
  });

  test("uses kuaidi100 fallback when currency is CNY and Google otherwise", () => {
    setTeamCurrency("USD");
    assert.deepEqual(trackingUrl("CUSTOM-999"), {
      label: "Track",
      href: "https://www.google.com/search?q=CUSTOM-999",
    });

    setTeamCurrency("CNY");
    assert.deepEqual(trackingUrl("CUSTOM-999"), {
      label: "Track",
      href: "https://www.kuaidi100.com/chaxun?nu=CUSTOM-999",
    });
    setTeamCurrency("USD");
  });
});
