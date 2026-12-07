# 架构与信任边界

## 目标

内网发布已经可用后，增加一条 Cloudflare 公网入口，同时：

- 不开放集群入站端口
- 不要求公网 IP
- 不修改现有 Ingress
- 公网故障不影响内网入口

## 模式 A：Sidecar

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| CF[Cloudflare Edge]
  CF -->|Tunnel QUIC 7844| C[cloudflared sidecar]
  C -->|http://127.0.0.1:PORT| W[Web container]
  W -->|/api| A[API]
  T[Existing Ingress] -->|internal| W
```

- `cloudflared` 与 Web 容器在同一个 Pod，共享 network namespace。
- Cloudflare Public Hostname 的 Service URL 必须是 `http://127.0.0.1:<PORT>`。
- 每个 Web 副本都有自己的 connector；Cloudflare 在 connector 间负载均衡。
- 不新增 Service、不改 Ingress。
- 代价：Tunnel 生命周期绑定 Web Pod；token 错会导致 Pod 不 Ready。

## 模式 B：独立 Deployment

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| CF[Cloudflare Edge]
  CF -->|Tunnel QUIC 7844| C1[cloudflared replica 1]
  CF -->|Tunnel QUIC 7844| C2[cloudflared replica 2]
  C1 -->|http://SERVICE.NS.svc:PORT| S[Web Service]
  C2 -->|http://SERVICE.NS.svc:PORT| S
  S --> W[Web Pods]
```

- `cloudflared` 独立 Deployment，建议 2 副本 + 反亲和 + PDB。
- Cloudflare Service URL 用集群 DNS：`http://<SERVICE>.<NAMESPACE>.svc.cluster.local:<PORT>`。
- 需要确认 NetworkPolicy 允许 cloudflared → 应用端口。
- 与业务 Pod 解耦，适合多入口/多副本/独立升级。

## 网络与 TLS

- 浏览器到 Cloudflare：Cloudflare 边缘证书，HTTPS。
- Cloudflare 到 cloudflared：Tunnel 加密连接，出站 QUIC/TCP 7844。
- cloudflared 到本地 service：通常是 HTTP（`http://127.0.0.1:<PORT>` 或集群 DNS）。
- 本地 HTTP 不需要额外源站证书；即使区域 SSL/TLS 模式是 Full (strict)，Tunnel 的本地协议仍由 Service URL 决定。
- 集群不需要入站端口、公网 IP、LoadBalancer。

## 信任边界

- 公网入口是新的不可信边界；应用认证/授权仍是第一道门。
- `X-Forwarded-*`、`CF-Connecting-IP` 只能信任来自代理链的值；不要信任任意客户端。
- Cloudflare Access 可选；如果启用，它发生在应用登录之前。
- NetworkPolicy 是否生效取决于 CNI；不要把它当作唯一隔离手段。

## 多 connector 与 Tunnel 复用

- 同一个 Tunnel 可以运行多个 connector，使用同一个 Token；Cloudflare 负责负载均衡。
- **不要跨应用复用一个 Tunnel**，除非每个 connector 都能访问该 Tunnel 配置中的所有 service。
  例如 Tunnel 配置里同时有 `app-a -> 127.0.0.1:8080` 和 `app-b -> 127.0.0.1:9090`，但 app-a 的 Pod 没有 9090，请求被路由到 app-a connector 时就会 502。
- 每个应用一个专用 Tunnel 是最简单、最安全的默认。
