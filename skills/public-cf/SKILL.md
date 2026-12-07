---
name: public-cf
description: |
  在已有内网 Kubernetes 发布完成之后，用 Cloudflare Tunnel 为应用补充公网访问的通用组件与操作 skill。
  覆盖 sidecar / 独立 cloudflared Deployment 两种模式、Tunnel 与 Public Hostname、Secret、
  NetworkPolicy、CORS/代理头/真实客户端 IP、验收与回滚。不修改现有 Ingress。
metadata:
  version: 0.1.0
  tags:
    - cloudflare
    - tunnel
    - kubernetes
    - public-access
    - deployment
---

# public-cf — Cloudflare Tunnel 公网访问

## 用途

本 skill 只做一件事：**内网发布已经正常后，为同一个应用增加一条 Cloudflare Tunnel 公网入口。**

它不负责构建镜像、不改业务代码、不替换现有 Ingress，也不假设应用已经支持公网。公网入口是附加路径；内网入口必须保持可用。

## 何时使用

- 应用已经在 Kubernetes 内网可访问，健康检查、登录、核心写操作通过。
- 需要把 Web 入口暴露到公网，但不想开放集群入站端口 / 公网 IP。
- 已有 Cloudflare 账号，且至少有一个托管在 Cloudflare 的域名或子域。
- 需要可重复的 sidecar 或独立 cloudflared Deployment 方案。

不适用：

- 需要固定公网 IP、非 HTTP(S) 协议、或必须绕过 Cloudflare 的场景。
- 应用自身没有认证/授权，且没有 Cloudflare Access、WAF、IP allowlist 等补偿控制。
- 只想暴露单个管理端口、数据库、Redis、Kubernetes API、metrics 等非 Web 入口。

## 先收集这些输入

| 变量 | 说明 | 示例 |
|---|---|---|
| `NAMESPACE` | 应用命名空间 | `example-ns` |
| `APP_NAME` | 应用名，用于资源命名/标签 | `example-app` |
| `DEPLOYMENT` | 承载 Web 入口的 Deployment（sidecar 模式） | `web` |
| `SERVICE` | Web Service（独立模式） | `web` |
| `PORT` | 容器/Service 的 HTTP 端口 | `80` |
| `PUBLIC_HOST` | 公网域名，必须在 Cloudflare 托管区域下 | `app.example.com` |
| `ZONE` | Cloudflare 区域 | `example.com` |
| `TUNNEL_NAME` | 专用 Tunnel 名称 | `example-app` |
| `IMAGE` | cloudflared 镜像，建议固定版本/摘要 | `cloudflare/cloudflared:<version>` |
| `TOKEN_SECRET` | 存放 Tunnel Token 的 Secret 名 | `cloudflared-token` |
| `TOKEN_KEY` | Secret 中 Token 的 key | `token` |

先读 [`references/checklist.md`](references/checklist.md)，按顺序执行；不要直接复制模板就 apply。

## 模式选择

| 模式 | 适用 | Cloudflare Service URL | 优点 | 代价 |
|---|---|---|---|---|
| **Sidecar**（推荐优先评估） | Web 入口在单个 Deployment 的 Pod 内（如 nginx），可改 Deployment | `http://127.0.0.1:<PORT>` | 不新增工作负载；天然跟随副本数；不改 Ingress | Tunnel 生命周期绑定 Web Pod；token 错会导致 Pod 不 Ready |
| **独立 Deployment** | 不想改应用 Pod；需要独立扩缩/升级 cloudflared；应用 Service 稳定 | `http://<SERVICE>.<NAMESPACE>.svc.cluster.local:<PORT>` | 与业务解耦；可独立 HA/滚动 | 需要额外 NetworkPolicy 与副本管理 |

一个应用使用一个**专用 Tunnel**。不要跨应用复用同一个 Tunnel，除非你能保证每个 connector 都能访问该 Tunnel 配置里的所有 service；否则请求会被路由到错误 connector，出现 502 或串服务。

## 工作流

### 0. 确认内网基线

- 内网入口 `https://<internal-host>` 的 `/`、`/health`、`/ready` 正常。
- 登录、刷新、退出、核心写操作通过。
- 记录当前 Deployment/Service/Ingress、副本数、镜像摘要、当前 ConfigMap/Secret 名称。
- 确认没有正在进行的大版本发布、数据库迁移、备份或批量作业。

### 1. Cloudflare 侧

1. 确认 `ZONE` 已托管在 Cloudflare，且 `PUBLIC_HOST` 在该区域内。
2. 新建**专用** Tunnel，复制 Tunnel Token。
3. 添加 Public Hostname：
   - Hostname：`PUBLIC_HOST`
   - Path：留空（覆盖全部路径）
   - Service：按模式选择上面的 Service URL
4. 保存后 Cloudflare 会创建指向 `<tunnel-id>.cfargotunnel.com` 的 CNAME，必须是 Proxied。
5. SSL/TLS：Tunnel 到本地是 HTTP 时，Automatic / Full / Full (strict) 都不改变本地 HTTP 连接；不要为了 Tunnel 改成本地 HTTPS。
6. 建议：Always Use HTTPS；对 `/api/*`、`/health`、`/ready` 关闭缓存；按需启用 WAF 限流、Cloudflare Access、IP allowlist。

详细步骤见 [`references/cloudflare-setup.md`](references/cloudflare-setup.md)。

### 2. 创建 Secret

```bash
export NAMESPACE=example-ns
export TUNNEL_TOKEN='...'          # 不要写进 Git / 日志
./scripts/create-secret.sh
```

默认创建 `cloudflared-token`，key 为 `token`。也可以用 `SECRET_NAME`、`TOKEN_KEY` 覆盖。

### 3. 应用 Kubernetes 模板

Sidecar：

```bash
export NAMESPACE=example-ns
export DEPLOYMENT=web
export IMAGE=cloudflare/cloudflared:<version>
export TOKEN_SECRET=cloudflared-token
export TOKEN_KEY=token

./scripts/render.sh templates/k8s/sidecar-patch.yaml rendered/sidecar-patch.yaml \
  NAMESPACE DEPLOYMENT IMAGE TOKEN_SECRET TOKEN_KEY

kubectl -n "$NAMESPACE" patch deployment "$DEPLOYMENT" \
  --type=strategic --patch-file rendered/sidecar-patch.yaml
kubectl -n "$NAMESPACE" rollout status deployment/"$DEPLOYMENT"
```

独立 Deployment：

```bash
export NAMESPACE=example-ns
export NAME=cloudflared
export IMAGE=cloudflare/cloudflared:<version>
export TOKEN_SECRET=cloudflared-token
export TOKEN_KEY=token
export REPLICAS=2

./scripts/render.sh templates/k8s/standalone-deployment.yaml rendered/cloudflared.yaml \
  NAMESPACE NAME IMAGE TOKEN_SECRET TOKEN_KEY REPLICAS
kubectl apply -f rendered/cloudflared.yaml
kubectl -n "$NAMESPACE" rollout status deployment/"$NAME"
```

如果命名空间已有入站/出站限制，按 [`references/kubernetes-patterns.md`](references/kubernetes-patterns.md) 补充 NetworkPolicy；不要假设所有 CNI 都执行 NetworkPolicy。

### 4. 应用侧配置

公网入口通常需要同步这些配置，否则“页面能打开但登录失败”：

- `CORS_ORIGINS` / `ALLOWED_ORIGINS`：加入 `https://<PUBLIC_HOST>`；保留内网 origin。
- `PUBLIC_URL` / `APP_URL` / `NOTIFY_PUBLIC_URL`：改为 `https://<PUBLIC_HOST>`。
- Cookie：`Secure`、`HttpOnly`、合适的 `SameSite` / `Domain` / `Path`。
- Origin/CSRF 校验：必须接受真实公网 origin；不要把校验改成 `*` 或关闭。
- 代理头：上游代理保留 `X-Forwarded-Proto`，应用只信任来自该代理的代理头；否则应用可能把 HTTPS 请求看成 HTTP。
- 客户端 IP：如应用用 IP 做登录限流/审计，代理链路要传递 `CF-Connecting-IP` → `X-Forwarded-For`，并限制信任边界。

详见 [`references/proxy-auth.md`](references/proxy-auth.md)。

### 5. 验收

至少完成：

```bash
./scripts/verify.sh "$PUBLIC_HOST"
./scripts/doctor.sh
```

并手工确认：

- 公网 `/`、`/health`、`/ready` 返回预期状态。
- 浏览器登录、刷新、`/api/...` 调用、退出正常。
- Cookie 属性正确；错误密码返回 401，而不是 403 `Origin not allowed`。
- 上传、下载/预览、核心写操作通过。
- `server: cloudflare`、`cf-ray` 存在；API 响应不被缓存。
- 两个 connector（如 2 副本）都有 `Registered tunnel connection`；删除一个 Pod 后公网仍可用。
- 内网入口不回归。
- 记录公网域名、Tunnel、模式、镜像摘要、Secret 名、验收时间、回滚步骤。

### 6. 回滚

1. 先在 Cloudflare 禁用/删除 Public Hostname，停止新公网流量。
2. Sidecar：从 Deployment 移除 `cloudflared` 容器和 `/tmp` 卷；独立模式：删除 Deployment/PDB。
3. 回滚应用侧 CORS/Public URL/代理头配置。
4. 删除 Tunnel Token Secret。
5. 保留内网 Ingress 不动。

## 硬规则

- **不改现有 Ingress**：公网是 Cloudflare Tunnel 的附加路径；内网入口保持原样。
- **一个应用一个专用 Tunnel**：不要复用其他应用的 Tunnel，除非所有 connector 都能访问共用 service。
- **Token 只进 Secret**：不进 Git、镜像、ConfigMap、日志、聊天记录；轮换时先建新 Secret 再滚动。
- **不关闭 Origin/CSRF 校验**：不要 `allow_origins=["*"]` + credentials；保留精确 allowlist。
- **不暴露非 Web 端口**：数据库、Redis、Kubernetes API、metrics、管理端口不走公网。
- **不假设 NetworkPolicy 生效**：先确认 CNI 是否实现；flannel 等可能只是声明式。
- **公网必须有认证/授权**：应用登录是最低要求；敏感系统加 Cloudflare Access、MFA、WAF 限流或 IP allowlist。
- **必须验证登录和单 Pod 故障**：只看 `/health` 200 不算完成。
- **必须写回滚步骤**：Cloudflare 侧先停流量，再回滚工作负载。

## 目录

```text
public-cf/
  SKILL.md
  README.md
  templates/k8s/                  sidecar patch、独立 Deployment、PDB、NetworkPolicy
  templates/cloudflare/           locally-managed tunnel 的 config.yml 示例
  scripts/                        create-secret / render / verify / doctor
  references/                     架构、Cloudflare、K8s、代理认证、安全、排障、清单
  examples/                       通用变量示例
```

## 参考

- [`references/checklist.md`](references/checklist.md) — 从内网发布到公网验收的顺序清单
- [`references/architecture.md`](references/architecture.md) — 两种模式的流量路径与边界
- [`references/cloudflare-setup.md`](references/cloudflare-setup.md) — Tunnel、Public Hostname、DNS、TLS、权限
- [`references/kubernetes-patterns.md`](references/kubernetes-patterns.md) — sidecar/独立模式、探针、资源、NetworkPolicy、滚动
- [`references/proxy-auth.md`](references/proxy-auth.md) — CORS、Origin、Cookie、代理头、真实客户端 IP
- [`references/security.md`](references/security.md) — 公网暴露的安全基线与 Secrets
- [`references/troubleshooting.md`](references/troubleshooting.md) — 1016/1033/502/403/524 等常见故障
