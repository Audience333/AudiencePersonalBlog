import test from "node:test";
import assert from "node:assert/strict";
import { policeBeianUrl } from "../server/util.js";

test("公安备案号自动生成官方查询链接", () => {
  assert.equal(
    policeBeianUrl("京公网安备 11010502000000号"),
    "https://beian.mps.gov.cn/#/query/webSearch?code=11010502000000",
  );
});

test("自定义公安备案链接优先", () => {
  assert.equal(
    policeBeianUrl("京公网安备 11010502000000号", "https://example.com/police"),
    "https://example.com/police",
  );
});

test("没有有效数字时回退到备案查询首页", () => {
  assert.equal(policeBeianUrl("待填写"), "https://beian.mps.gov.cn/");
});
