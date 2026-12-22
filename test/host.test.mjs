// dsh-md-plus 宿主半测试：注册出来的路由要真的能把运行时文件发出去，
// 而且它和浏览器半里的 URL 必须是同一个。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { copyFile, mkdtemp, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { apply, name, inject, RUNTIMES } from "../lib/index.js";

/** 收一次请求，返回 { status, headers, body }。 */
function request(route, method = "GET", headers = {}) {
  return new Promise((resolve) => {
    const res = {
      status: 0,
      headers: null,
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers ?? null;
      },
      end(body) {
        resolve({ status: this.status, headers: this.headers, body });
      },
    };
    void route.handler({ method, headers }, res);
  });
}

/** 装一次插件，返回注册到的路由数组。 */
function registerRoutes() {
  const routes = [];
  const ctx = {
    webServer: { register: (route) => { routes.push(route); return () => {}; } },
    effect: (fn) => fn(),
  };
  apply(ctx);
  assert.ok(routes.length > 0, "apply 必须注册路由");
  return routes;
}

const routeFor = (routes, path) => routes.find((route) => route.path === path);

test("插件身份与依赖声明", () => {
  assert.equal(name, "dsh-md-plus");
  assert.deepEqual(inject, ["webServer"]);
});

test("engines.dsh 覆盖 DSH 0.3", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.engines.dsh, ">=0.2.1-rc.4 <0.4.0");
});

test("两个运行时各占一条精确路由", () => {
  const routes = registerRoutes();
  assert.equal(routes.length, 2);
  for (const route of routes) {
    assert.equal(route.kind, "exact");
    assert.equal(route.auth, "anonymous", "静态运行时与宿主插件资源一样匿名可读");
  }
  assert.deepEqual(Object.keys(RUNTIMES).sort(), [
    "/dsh-md-plus/highlight-runtime.js",
    "/dsh-md-plus/mermaid-runtime.js",
  ]);
  assert.deepEqual(
    routes.map((route) => route.path).sort(),
    Object.keys(RUNTIMES).sort(),
    "注册的路由必须与 RUNTIMES 表一致",
  );
});

test("GET 返回运行时本体", async () => {
  const routes = registerRoutes();
  for (const [path, file] of Object.entries(RUNTIMES)) {
    const { status, headers, body } = await request(routeFor(routes, path));
    assert.equal(status, 200, path);
    assert.equal(headers["content-type"], "text/javascript; charset=utf-8");
    assert.ok(Buffer.isBuffer(body) && body.length > 0);

    const onDisk = await readFile(new URL(`../lib/${file}`, import.meta.url));
    assert.ok(body.equals(onDisk), `${path} 发出去的应该就是构建产物本身`);
  }
});

test("HEAD 只回头不回体", async () => {
  const routes = registerRoutes();
  const { status, body } = await request(routeFor(routes, Object.keys(RUNTIMES)[0]), "HEAD");
  assert.equal(status, 200);
  assert.equal(body, undefined);
});

test("其它方法 405", async () => {
  const routes = registerRoutes();
  assert.equal((await request(routes[0], "POST")).status, 405);
});

test("浏览器半里的 URL 与宿主半一致", async () => {
  const client = await readFile(new URL("../lib/client.js", import.meta.url), "utf8");
  for (const path of Object.keys(RUNTIMES)) {
    assert.ok(client.includes(`"${path}"`), `client.js 里没有出现 ${path}，两端会各说各话`);
  }
});

test("运行时响应不做长期强缓存，改用 ETag 回源校验", async () => {
  const route = routeFor(registerRoutes(), Object.keys(RUNTIMES)[0]);

  const first = await request(route);
  assert.equal(first.status, 200);
  assert.equal(
    first.headers["cache-control"],
    "no-cache",
    "文件名不带内容指纹，一年 immutable 会让升级后的运行时发不出去",
  );
  assert.ok(first.headers.etag, "要带 ETag，没变时才能省掉重复下载");

  const second = await request(route, "GET", { "if-none-match": first.headers.etag });
  assert.equal(second.status, 304, "内容没变要回 304");
  assert.equal(second.body, undefined, "304 不带响应体");
});

test("内容变化但大小和 mtime 不变时 ETag 也必须变化", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dsh-md-plus-host-"));
  await copyFile(new URL("../lib/index.js", import.meta.url), join(dir, "index.js"));
  const file = join(dir, "highlight-runtime.js");
  await writeFile(file, "a".repeat(64));
  await writeFile(join(dir, "mermaid-runtime.js"), "x".repeat(64));
  const before = await stat(file);

  const tempModule = await import(pathToFileURL(join(dir, "index.js")).href);
  const routes = [];
  tempModule.apply({
    webServer: { register: (route) => { routes.push(route); return () => {}; } },
    effect: (fn) => fn(),
  });
  const route = routes.find((item) => item.path === "/dsh-md-plus/highlight-runtime.js");
  const first = await request(route);

  await writeFile(file, "b".repeat(64));
  await utimes(file, before.atime, before.mtime);
  const second = await request(route, "GET", { "if-none-match": first.headers.etag });

  assert.equal(second.status, 200, "内容变化后不能继续返回 304");
  assert.equal(second.body.toString(), "b".repeat(64), "要返回新内容");
});
