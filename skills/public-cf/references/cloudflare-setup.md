# Cloudflare 侧配置

## 前置条件

- 一个 Cloudflare 账号。
- `PUBLIC_HOST` 所在的区域已托管在 Cloudflare（NS 指向 Cloudflare）。
- 如果主域名不在 Cloudflare：为该公网入口准备一个 Cloudflare 托管区域，或在父区域把子域委派给 Cloudflare；不要假设普通 DNS CNAME 能直接接 Tunnel。
- 建议权限（API Token 方式）：
  - Account → Cloudflare Tunnel: Edit
  - Zone → DNS: Edit
  - Zone → Zone: Read

## 1. 新建专用 Tunnel

Dashboard：

```text
Networking -> Tunnels -> Create a tunnel
  Name: <TUNNEL_NAME>
  Environment: Kubernetes / Remote
```

创建后复制 **Tunnel Token**。Token 只用于 connector，不是 Cloudflare API Token。

CLI 方式（需要已登录的 `cloudflared` 和 `cert.pem`）：

```bash
cloudflared tunnel create <TUNNEL_NAME>
cloudflared tunnel token <TUNNEL_NAME>
```

每个应用一个专用 Tunnel。不要复用其他应用的 Tunnel，除非所有 connector 都能访问该 Tunnel 全部 service。

## 2. 添加 Public Hostname

Dashboard：

```text
Tunnel -> Public Hostname -> Add
  Subdomain / Hostname: <PUBLIC_HOST>
  Path: (留空)
  Service:
    sidecar:   http://127.0.0.1:<PORT>
    standalone: http://<SERVICE>.<NAMESPACE>.svc.cluster.local:<PORT>
```

- Path 留空表示覆盖全部路径。
- 本地是 HTTP 就填 `http://`；不要为了 Tunnel 强行改成 HTTPS。
- 如果本地 service 是 HTTPS，才填 `https://`，并设置 Origin Server Name / 证书校验参数。

保存后 Cloudflare 会创建：

```text
<PUBLIC_HOST> -> <tunnel-id>.cfargotunnel.com
```

必须是 **Proxied**（橙色云）。如果 Tunnel 停止，DNS 记录仍在，访问会得到 1016/1033 类错误，而不是回退到其他 A 记录。

## 3. DNS 与 TLS

- DNS：使用 Cloudflare 自动创建的 CNAME；不要手工指向源站 IP。
- 边缘证书：Cloudflare 自动签发/续期；`PUBLIC_HOST` 必须在证书覆盖范围内。
- SSL/TLS 模式：本地是 HTTP 时，Automatic / Full / Full (strict) 都不会改变 Tunnel 到本地的 HTTP 连接；按组织规范选择。
- 建议开启 Always Use HTTPS。
- HSTS 可选；开启前确认该区域所有子域都支持 HTTPS。

## 4. 缓存与安全规则

建议：

- `/api/*`、`/health`、`/ready`：Bypass cache。
- 静态资源（带 hash 的 JS/CSS/图片）：可以缓存。
- 登录/刷新接口：WAF rate limiting（按 IP/路径）。
- 不要在生产直接开 Bot Fight / Browser Integrity Check 而不验证 API 客户端；JS challenge 可能影响非浏览器调用。
- 关闭 Rocket Loader / Email Obfuscation，除非确认不会破坏 SPA 和 CSP。
- 可选 Cloudflare Access：
  - 适合内部用户，按邮箱域/组/SSO 限制。
  - 外部客户场景通常不加 Access，避免双重登录；用应用认证 + WAF 限流 + MFA。
- 不要在公网暴露 `/metrics`、管理端口、数据库、Redis、Kubernetes API。

## 5. 多 connector

- 同一个 Tunnel 可以运行多个 cloudflared 副本，使用同一 Token。
- Cloudflare 在已连接的 connector 之间分发请求；每个 connector 都能访问同一个 Service URL。
- Sidecar 模式下，副本数跟随 Web Deployment；独立模式下用 2 副本 + 反亲和 + PDB。

## 6. Token 轮换

1. 在 Cloudflare 创建新 Token（或重建 Tunnel）。
2. 在 Kubernetes 创建新 Secret（不要覆盖旧 Secret 直到验证）。
3. 更新工作负载引用，滚动重启。
4. 确认新 connector `Registered tunnel connection`。
5. 删除旧 Secret / 旧 Token。

注意：Token 写进 Git、镜像、ConfigMap、日志或聊天记录都视为泄漏。

## 7. 常见 Cloudflare 侧错误

| 错误 | 含义 | 处理 |
|---|---|---|
| `1016` | DNS/路由找不到源 | 确认 Public Hostname 存在，CNAME 指向 `<tunnel-id>.cfargotunnel.com` |
| `1033` | Tunnel 没有可用 connector | 检查 cloudflared Pod/日志/Token/出站 7844 |
| `502` | connector 连不上本地 service | 检查 Service URL、端口、namespace、localhost vs Service DNS |
| `524` | 源站超过 Cloudflare 超时（默认约 100s） | 改异步/流式；不要用同步长请求 |
| `522` | 连接源站超时 | 检查本地 service/网络策略/端口 |
| `520/521` | 源站返回未知/拒绝 | 检查应用日志、协议、端口 |
