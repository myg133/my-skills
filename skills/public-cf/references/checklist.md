# 公网接入检查清单

按顺序执行。任何一步失败，先修内网/应用问题，不要继续堆公网配置。

## 1. 内网基线

- [ ] 内网入口可访问：`/`、`/health`、`/ready`
- [ ] 浏览器登录、刷新、退出正常
- [ ] 核心写操作、上传/下载通过
- [ ] 记录当前 Deployment / Service / Ingress / 副本数 / 镜像 digest
- [ ] 确认没有正在进行的发布、迁移、备份、批量作业

## 2. 采集变量

```text
NAMESPACE=...
APP_NAME=...
DEPLOYMENT=...          # sidecar 模式
SERVICE=...             # 独立模式
PORT=...
PUBLIC_HOST=...
ZONE=...
TUNNEL_NAME=...
IMAGE=...
TOKEN_SECRET=cloudflared-token
TOKEN_KEY=token
```

- [ ] `PUBLIC_HOST` 所在区域已托管在 Cloudflare
- [ ] 已确认 `PUBLIC_HOST` 没有指向其他应用/其他 Tunnel
- [ ] 已确认公网暴露范围（只暴露 Web，不暴露管理/metrics/DB）

## 3. 选择模式

- [ ] Web 入口在单个 Deployment 的 Pod 内，且可改 Deployment → **sidecar**
- [ ] 不想改应用 Pod，或需要独立扩缩/升级 cloudflared → **独立 Deployment**
- [ ] 没有跨应用复用 Tunnel

## 4. Cloudflare

- [ ] 新建**专用** Tunnel
- [ ] 复制 Tunnel Token（只放 Secret）
- [ ] 添加 Public Hostname：
  - sidecar：`http://127.0.0.1:<PORT>`
  - 独立：`http://<SERVICE>.<NAMESPACE>.svc.cluster.local:<PORT>`
- [ ] DNS 是 Proxied CNAME 到 `<tunnel-id>.cfargotunnel.com`
- [ ] Always Use HTTPS
- [ ] `/api/*`、`/health`、`/ready` 不走缓存
- [ ] 按需配置 WAF 限流 / Access / IP allowlist

## 5. Kubernetes

- [ ] Secret `cloudflared-token` 已创建，key 正确
- [ ] 渲染模板时所有占位符已替换，没有残留 `${...}`
- [ ] sidecar：Deployment patch 后 `rollout status` 成功
- [ ] 独立：Deployment/PDB 创建成功，副本 Ready
- [ ] 每个 connector 日志有 `Registered tunnel connection`
- [ ] NetworkPolicy 已按 CNI 实际能力补齐；没有假设它一定生效

## 6. 应用配置

- [ ] `CORS_ORIGINS` / `ALLOWED_ORIGINS` 含 `https://<PUBLIC_HOST>`
- [ ] `PUBLIC_URL` / `APP_URL` / `NOTIFY_PUBLIC_URL` 指向公网
- [ ] Cookie 属性：`Secure`、`HttpOnly`、`SameSite`、`Path/Domain`
- [ ] Origin/CSRF 校验仍开启，且接受真实公网 origin
- [ ] 上游代理保留 `X-Forwarded-Proto`
- [ ] 应用只信任来自代理的代理头
- [ ] 如用 IP 限流/审计，真实客户端 IP 已正确传递
- [ ] ConfigMap/Secret 变更后已显式重启受影响的工作负载

## 7. 验收

```bash
./scripts/verify.sh "$PUBLIC_HOST"
./scripts/doctor.sh
```

- [ ] 公网 `/`、`/health`、`/ready` 符合预期
- [ ] 浏览器登录成功，错误密码返回 401，不是 403 `Origin not allowed`
- [ ] 刷新、`/api/...`、退出正常
- [ ] Cookie 属性正确
- [ ] 上传、下载/预览、核心写操作通过
- [ ] API 响应 `cf-cache-status` 不是 `HIT`
- [ ] 删除一个 connector Pod 后公网仍可用
- [ ] 内网入口不回归
- [ ] 记录验收时间、公网域名、Tunnel、模式、镜像 digest

## 8. 回滚

- [ ] 先在 Cloudflare 禁用/删除 Public Hostname
- [ ] sidecar：移除容器/卷；独立：删除 Deployment/PDB
- [ ] 回滚应用侧 CORS/Public URL/代理头
- [ ] 删除 Token Secret
- [ ] 内网 Ingress 未改动

## 记录模板

```yaml
publicHost:
tunnelName:
tunnelId:
mode: sidecar | standalone
namespace:
workload:
serviceUrl:
image:
imageDigest:
tokenSecret:
verifiedAt:
verifiedBy:
rollback:
```
