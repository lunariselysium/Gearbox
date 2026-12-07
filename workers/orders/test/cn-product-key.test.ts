// SPDX-License-Identifier: AGPL-3.0-only
import { mentor, student } from "@g3/testing/users";
import { callAs, jsonAs } from "@g3/testing/worker";
import { catalogKey, productKey, stripCnTrackingParams } from "@g3/worker-orders/product-key";
import { describe, expect, it } from "vitest";

describe("Mainland China e-commerce product keys", () => {
  it("normalizes Taobao desktop and mobile URLs with and without skuId", () => {
    const desktop =
      "https://item.taobao.com/item.htm?id=654321098765&spm=a21n57.1.0.0&scm=1007.1&utparam=abc&abbucket=5&ns=1&pisk=xyz&xxc=1&pvid=2&ch_app=tb#detail";
    const mobile =
      "https://h5.m.taobao.com/awp/core/detail.htm?ft=t&id=654321098765&spm=a2141.7631564";
    expect(productKey(desktop)).toBe("taobao:654321098765");
    expect(productKey(mobile)).toBe("taobao:654321098765");
    expect(productKey("https://item.taobao.com/item.htm?id=999888777666")).toBe(
      "taobao:999888777666",
    );

    const withSku =
      "https://item.taobao.com/item.htm?id=654321098765&skuId=4812345678901&spm=a21n57.1.0.0";
    const mobileWithSku =
      "https://h5.m.taobao.com/awp/core/detail.htm?id=654321098765&skuId=4812345678901";
    expect(productKey(withSku)).toBe("taobao:654321098765?sku=4812345678901");
    expect(productKey(mobileWithSku)).toBe("taobao:654321098765?sku=4812345678901");
  });

  it("normalizes Tmall, mobile Tmall, and Tmall HK URLs with and without skuId", () => {
    expect(
      productKey("https://detail.tmall.com/item.htm?id=712345678901&spm=a230r.1.14.1&abbucket=12"),
    ).toBe("tmall:712345678901");
    expect(
      productKey("https://detail.tmall.com/item.htm?id=712345678901&skuId=5123456789012&pvid=999"),
    ).toBe("tmall:712345678901?sku=5123456789012");
    expect(productKey("https://detail.m.tmall.com/item.htm?id=111&spm=a21n57")).toBe("tmall:111");
    expect(productKey("https://detail.m.tmall.com/item.htm?id=222")).toBe("tmall:222");
    expect(productKey("https://detail.m.tmall.com/item.htm?id=111&skuId=333")).toBe(
      "tmall:111?sku=333",
    );
    expect(
      productKey("https://detail.tmall.hk/hk/item.htm?id=712345678901&skuId=5123456789012"),
    ).toBe("tmall:712345678901?sku=5123456789012");
    expect(productKey("https://detail.tmall.hk/item.htm?id=712345678901")).toBe(
      "tmall:712345678901",
    );
  });

  it("normalizes 1688 desktop and mobile offer URLs", () => {
    expect(
      productKey("https://detail.1688.com/offer/678901234567.html?spm=a261y.7663282.10811813011.1"),
    ).toBe("1688:678901234567");
    expect(
      productKey(
        "https://m.1688.com/offer/678901234567.html?offerId=678901234567&__removesafearea__=1",
      ),
    ).toBe("1688:678901234567");
  });

  it("normalizes JD desktop, mobile, and HK URLs", () => {
    expect(productKey("https://item.jd.com/100012345678.html?utm_source=iosapp")).toBe(
      "jd:100012345678",
    );
    expect(productKey("https://item.m.jd.com/product/100012345678.html?gx=RnAom")).toBe(
      "jd:100012345678",
    );
    expect(productKey("https://npcitem.jd.hk/100012345678.html")).toBe("jd:100012345678");
  });

  it("rejects non-HTTP(S) URIs while preserving Amazon, Shopify, and generic URL behavior", () => {
    expect(productKey("javascript:alert(1)")).toBeNull();
    expect(productKey("data:text/html,hello")).toBeNull();
    expect(catalogKey("javascript:alert(1)", "x")).toBeNull();
    expect(stripCnTrackingParams("javascript:alert(1)")).toBe("javascript:alert(1)");
    expect(stripCnTrackingParams("data:text/html,hello")).toBe("data:text/html,hello");

    expect(productKey("https://www.amazon.com/WORKPRO/dp/b0b9mmc59q/ref=sr_1?th=1")).toBe(
      "amazon:B0B9MMC59Q",
    );
    expect(productKey("https://wcproducts.com/products/wcp-2073?variant=47177230319828")).toBe(
      "wcproducts.com/products/wcp-2073?variant=47177230319828",
    );
    expect(productKey("not a url")).toBeNull();
  });

  it("composes catalogKey with storeVariantId without duplicating ?sku= or ?variant=", () => {
    expect(catalogKey("https://item.taobao.com/item.htm?id=123", null)).toBe("taobao:123");
    expect(catalogKey("https://item.taobao.com/item.htm?id=123", "456")).toBe("taobao:123?sku=456");
    expect(catalogKey("https://item.taobao.com/item.htm?id=123&skuId=456", "789")).toBe(
      "taobao:123?sku=456",
    );
    expect(catalogKey("https://detail.tmall.com/item.htm?id=123", "456")).toBe("tmall:123?sku=456");
    expect(catalogKey("https://detail.m.tmall.com/item.htm?id=123", "456")).toBe(
      "tmall:123?sku=456",
    );
    expect(catalogKey("https://detail.tmall.hk/hk/item.htm?id=123&skuId=456", "456")).toBe(
      "tmall:123?sku=456",
    );
    expect(catalogKey("https://detail.1688.com/offer/123.html", null)).toBe("1688:123");
    expect(catalogKey("https://detail.1688.com/offer/123.html", "spec1")).toBe(
      "1688:123?variant=spec1",
    );
    expect(catalogKey("https://item.jd.com/100012345678.html", "v1")).toBe("jd:100012345678");
    expect(catalogKey("https://www.amazon.com/dp/B0B9MMC59Q", "v1")).toBe("amazon:B0B9MMC59Q");
    expect(catalogKey("https://wcproducts.com/products/wcp-2073", "4717")).toBe(
      "wcproducts.com/products/wcp-2073?variant=4717",
    );
    expect(catalogKey("https://wcproducts.com/products/wcp-2073?variant=4717", "9999")).toBe(
      "wcproducts.com/products/wcp-2073?variant=4717",
    );
  });

  it("strips CN tracking query params while preserving item and short-link tokens", () => {
    expect(
      stripCnTrackingParams(
        "https://item.taobao.com/item.htm?id=123&skuId=456&spm=a21n57&scm=1007&utparam=u&abbucket=1&ns=1&pisk=p&xxc=x&pvid=pv&ch_app=tb",
      ),
    ).toBe("https://item.taobao.com/item.htm?id=123&skuId=456");
    expect(stripCnTrackingParams("https://e.tb.cn/h.gX9AbC?tk=SecretTk&spm=a21n57")).toBe(
      "https://e.tb.cn/h.gX9AbC?tk=SecretTk",
    );
    expect(stripCnTrackingParams("https://wcproducts.com/products/wcp-2073?utm_source=foo")).toBe(
      "https://wcproducts.com/products/wcp-2073?utm_source=foo",
    );
  });

  it("matches ?sku= catalog rows from a base CN URL in POST /suggest", async () => {
    const { id: categoryId } = await jsonAs<{ id: number }>(
      mentor,
      "/categories",
      { method: "POST", body: { name: `CN Suggest ${crypto.randomUUID()}` } },
      201,
    );
    const catalogCategory = `CN Fasteners ${crypto.randomUUID()}`;
    await callAs(mentor, "/catalog/categories", {
      method: "POST",
      body: { name: catalogCategory },
    });

    const itemId = String(Math.floor(100000000000 + Math.random() * 899999999999));
    await jsonAs(
      student,
      "/requests",
      {
        method: "POST",
        body: {
          url: `https://detail.m.tmall.com/item.htm?id=${itemId}&skuId=556677`,
          vendor: "Tmall",
          title: "M4内六角螺丝",
          quantity: 1,
          unitPriceCents: 1500,
          packQuantity: 50,
          categoryId,
          catalogCategory,
        },
      },
      201,
    );

    const suggestion = await jsonAs<{
      catalogCategory: string | null;
      packQuantity: number | null;
    }>(student, "/suggest", {
      method: "POST",
      body: {
        url: `https://detail.tmall.com/item.htm?id=${itemId}`,
        vendor: "Tmall",
        sku: null,
        title: "M4内六角螺丝",
        variant: null,
      },
    });
    expect(suggestion.catalogCategory).toBe(catalogCategory);
    expect(suggestion.packQuantity).toBe(50);
  });
});
