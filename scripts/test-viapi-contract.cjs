const assert = require("node:assert/strict");
const test = require("node:test");

const { ACTIONS } = require("../electron/viapi.cjs");

test("VIAPI task registry exposes only the supported e-commerce actions", () => {
    assert.deepEqual(Object.keys(ACTIONS).sort(), ["image-resize", "remove-watermark", "segment-body", "segment-cloth", "segment-commodity", "super-resolution"]);
    for (const [id, action] of Object.entries(ACTIONS)) {
        assert.match(id, /^[a-z-]+$/);
        assert.match(action.product, /^(imageseg|imageenhan)$/);
        assert.match(action.method, /^[a-z][A-Za-z]+Advance$/);
        assert.match(action.request, /AdvanceRequest$/);
        assert.match(action.endpoint, /^\w+\.\{region\}\.aliyuncs\.com$/);
    }
});
