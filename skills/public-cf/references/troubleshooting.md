# 排障

## 快速判断链路

```text
1. DNS:        PUBLIC_HOST -> Cloudflare IP / CNAME
2. Edge:       server: cloudflare, cf-ray 存在
3. Tunnel:     cloudflared 日志有 Registered tunnel connection
4. Route:      Public Hostname 指向正确 Service URL
5. Origin:     cloudflared 能访问 localhost/Service
6. App:        /health /ready / 登录
```

## 错误码

| 现象 | 常见原因 | 处理 |
|---|---|---|
| `1016` | Cloudflare 找不到该 hostname 的源 | 添加/修正 Public Hostname；确认 CNAME 指向 `<tunnel-id>.cfargotunnel.com` |
| `1033` | Tunnel 没有可用 connector | 检查 cloudflared Pod、Token、出站 7844；`kubectl logs` |
| `502` | connector 连不上本地 service | 检查 Service URL、端口、namespace、localhost/Service DNS |
| `403 Origin not allowed` | 公网 origin 不在 allowlist，或应用把 HTTPS 看成 HTTP | 加 CORS origin；修 `X-Forwarded-Proto` 信任 |
| `401`（错误密码） | 正常认证失败 | origin 已通过；检查账号密码 |
| `422` | 请求体/格式问题 | 检查 Content-Type/body；不是 Tunnel 问题 |
| `524` | 源站超过 Cloudflare 超时（默认约 100s） | 改异步/流式；不要同步长请求 |
| `522` | 连接源站超时 | 检查 service/端口/网络策略 |
| `520/521` | 源站返回未知/拒绝 | 检查应用日志、协议、端口 |
| 登录页循环 | cookie 未保存/刷新失败 | 检查 Secure/SameSite/Domain/Path、HTTPS、代理头 |
| API 返回旧数据 | 缓存了 API | 对 `/api/*` 设 bypass cache |
| 上传失败 | 超过 Cloudflare/源站限制 | 检查请求体大小限制；大文件分片/直传 |
| WebSocket/SSE 断 | 超时/代理缓冲 | 确认 Cloudflare 支持；检查源站/代理超时 |

## 命令

### connector

```bash
kubectl -n "$NAMESPACE" get pods -l "$LABEL_SELECTOR" -o wide
kubectl -n "$NAMESPACE" logs <pod> -c cloudflared --tail=300
```

关注：

```text
Registered tunnel connection
Provided Tunnel token is not valid
failed to dial
connection refused
```

### 公网

```bash
curl -sS -D - -o /dev/null "https://$PUBLIC_HOST/health"
curl -sS -D - -o /dev/null "https://$PUBLIC_HOST/ready"
./scripts/verify.sh "$PUBLIC_HOST"
```

### DNS

```bash
dig +short "$PUBLIC_HOST"
dig CNAME "$PUBLIC_HOST" +short
dig A "$PUBLIC_HOST" +short
dig AAAA "$PUBLIC_HOST" +short
```

Cloudflare 代理后通常返回 Cloudflare IP；CNAME 目标以 Dashboard 为准。

### 本地 service

Sidecar：

```bash
kubectl -n "$NAMESPACE" exec deploy/"$DEPLOYMENT" -c <web-container> -- \
  curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:"$PORT"/health
```

独立：

```bash
kubectl -n "$NAMESPACE" run curl-test --rm -it --restart=Never \
  --image=curlimages/curl -- \
  curl -sS -o /dev/null -w '%{http_code}\n' \
  http://"$SERVICE"."$NAMESPACE".svc.cluster.local:"$PORT"/health
```

## 常见根因

### Sidecar 模式 502

- Public Hostname 写成了 `http://<SERVICE>:<PORT>` 而不是 `http://127.0.0.1:<PORT>`。
- cloudflared 与 Web 不在同一个 Pod（误加到别的 Deployment）。
- Web 容器还没监听端口，connector 已连上 → 启动瞬间 502。

### 独立模式 502

- Service URL 的 namespace/service/port 错误。
- NetworkPolicy 阻止 cloudflared → 应用端口。
- Service selector 不匹配 Pod。

### 登录 403

- `CORS_ORIGINS` 没有实际公网 origin。
- 应用把 HTTPS 看成 HTTP（`X-Forwarded-Proto` 被覆盖/未信任）。
- 浏览器 Origin 带端口/尾斜杠，与 allowlist 不一致（正常 origin 不带尾斜杠）。
- 反向代理改写了 Host。

### 登录后立刻 401

- Refresh cookie 未保存：`Secure` + HTTP、`SameSite`、Domain/Path 不匹配。
- 多副本 session/refresh 存储不共享（Redis/DB 配置）。
- 代理改写 cookie path。

### 只有部分请求失败

- 多 connector 中某个 connector 的本地 service 不可用。
- 复用了其他应用的 Tunnel，路由到了错误 connector。
- 多副本配置不一致（ConfigMap/Secret 未同步）。

## 版本与镜像

- `cloudflared` 提示版本过旧时，单独安排升级；不要和首次公网接入混在一起。
- 镜像拉取失败：检查 `imagePullSecrets`、registry 权限、tag/digest。
- 容器启动即退出：Token 无效、`/tmp` 不可写、镜像用户不匹配、只读根文件系统缺少可写目录。

## 回滚

见 [`checklist.md`](checklist.md) 第 8 节。原则：**先停 Cloudflare 路由，再动 Kubernetes。**
