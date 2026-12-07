# CORS、Origin、Cookie、代理头与真实客户端 IP

公网入口最常见的“页面能开但登录失败”不是 Tunnel 问题，而是 **TLS 在 Cloudflare 终止，源站看到的是 HTTP**，以及应用没有正确处理代理头。

## 1. 问题模型

```text
Browser --HTTPS--> Cloudflare --Tunnel--> cloudflared --HTTP--> nginx --HTTP--> app
```

- 浏览器看到的 origin：`https://<PUBLIC_HOST>`
- 应用看到的 scheme：如果没有正确处理 `X-Forwarded-Proto`，是 `http`
- 应用的 same-origin / CSRF 校验可能算出 `http://<PUBLIC_HOST>`
- 两者不相等 → 403 `Origin not allowed` 或登录失败

## 2. 上游代理保留协议

以 nginx 为例：

```nginx
map $http_x_forwarded_proto $forwarded_proto {
    default $http_x_forwarded_proto;
    ""      $scheme;
}

proxy_set_header X-Forwarded-Proto $forwarded_proto;
proxy_set_header Host $http_host;
```

- 不要无条件写 `proxy_set_header X-Forwarded-Proto $scheme;`；在 cloudflared → nginx 是 HTTP 的链路里，它会把真实 HTTPS 覆盖成 HTTP。
- 如果前置还有一层代理，确保它传递而不是覆盖该头。
- 源站只应在可信代理后面接受该头。

## 3. 应用信任代理头

应用需要把代理头用于构造外部 URL / same-origin 判断。常见做法：

- 框架提供“trust proxy / forwarded headers”开关：显式开启，并限制可信代理 IP/网段。
- 或写一个窄中间件：只有请求来自已知代理（nginx/cloudflared）时，才接受 `X-Forwarded-Proto`、`X-Forwarded-For`。
- 不要让任意外部客户端直接设置这些头就能改变应用的 scheme/IP。

安全边界：

- 应用 Service 应是 ClusterIP，不应直接暴露到公网。
- 如果使用 `trusted proxies = *`，要确认只有入口代理能访问应用；否则客户端可伪造 IP/scheme。
- NetworkPolicy 若未被 CNI 执行，不能作为唯一信任边界。

## 4. CORS / Origin 白名单

- 保留精确 allowlist：`https://<PUBLIC_HOST>`，不要 `*` + credentials。
- 内网 origin 保留，公网 origin 新增；不要互相替换。
- 如果应用有 CSRF/Origin 校验：
  - 正确配置后，真实公网 origin 应通过；
  - 跨站 origin 仍应 403；
  - 不要为了“先跑通”关闭校验。
- 测试：用错误密码请求登录：
  - 返回 401 `invalid credentials` → origin 已通过；
  - 返回 403 `Origin not allowed` → origin/代理头仍有问题。

## 5. Cookie

公网 HTTPS 下建议：

- `Secure`
- `HttpOnly`
- `SameSite=Lax` 或 `Strict`（按业务跨站需求）
- 明确的 `Path`（如 `/api/auth`）和 `Domain`（通常不设置，保持 host-only）
- Refresh cookie 与 access token 的路径/过期时间要匹配

常见问题：

- `Secure=true` 但用户通过 HTTP 访问 → 浏览器不保存；确保 Always Use HTTPS。
- `SameSite=None` 但缺少 `Secure` → 浏览器拒绝。
- 反向代理改写 Host/Path → cookie 路径不匹配，刷新 401。
- 多个域名共用 cookie 名 → 冲突；使用 host-only 或明确 Domain。

## 6. 真实客户端 IP

如果应用用 IP 做登录限流、审计、风控：

- Cloudflare 会提供 `CF-Connecting-IP`。
- 代理链应把它写入 `X-Forwarded-For`（缺失时回退 socket IP）。
- 应用只信任来自代理的 `X-Forwarded-For`。
- 否则所有请求看起来都来自 nginx/cloudflared Pod IP，限流会误伤全站，审计 IP 失真。

示例 nginx：

```nginx
map $http_cf_connecting_ip $client_ip {
    default $http_cf_connecting_ip;
    ""      $remote_addr;
}
proxy_set_header X-Forwarded-For $client_ip;
```

注意：如果同一入口还可能被内网其他客户端直接访问，内网客户端可以伪造 `CF-Connecting-IP`；需要按入口/来源限制信任，或在内网入口剥离该头。

## 7. 不要做的事

- ❌ 不要 `allow_origins=["*"]` + `allow_credentials=True`。
- ❌ 不要关闭 CSRF/Origin 校验来“修复”登录。
- ❌ 不要把公网域名硬编码进业务代码；放配置。
- ❌ 不要信任任意来源的 `X-Forwarded-*`。
- ❌ 不要只测 `/health`；必须测登录、刷新、Cookie、写操作。

## 8. 验收用例

| 用例 | 期望 |
|---|---|
| `Origin: https://<PUBLIC_HOST>` + 正确代理头 + 错误密码 | 401，不是 403 |
| `Origin: https://evil.example` | 403 |
| 无 Origin + `Sec-Fetch-Site: cross-site` | 403 |
| 内网 origin 登录 | 正常 |
| 公网登录后刷新 | 200/正常轮换 |
| Cookie 检查 | `Secure; HttpOnly; SameSite=...` |
| 审计/限流 | 记录真实客户端 IP（如启用） |
