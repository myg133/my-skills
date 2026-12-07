# Kubernetes 模式与运行细节

## 选择模式

| 条件 | 建议 |
|---|---|
| Web 入口在单个 Deployment 的 Pod 内（nginx、frontend 等） | Sidecar |
| 不想改应用 Pod / 需要独立升级 cloudflared | 独立 Deployment |
| 多个 Web Deployment 共享一个入口 | 独立 Deployment + 指向 Service |
| 需要严格隔离 Tunnel 生命周期 | 独立 Deployment |
| 希望最少资源、最少对象 | Sidecar |

## Sidecar 模式

### Patch 机制

`templates/k8s/sidecar-patch.yaml` 是 strategic merge patch：

- `containers` 按 `name` 合并；新增 `cloudflared`，不影响原容器。
- `volumes` 按 `name` 合并；新增 `cloudflared-tmp`。
- Pod 模板增加标签 `public-cf/cloudflared: "true"`，供 NetworkPolicy 选择。

```bash
kubectl -n "$NAMESPACE" patch deployment "$DEPLOYMENT" \
  --type=strategic --patch-file rendered/sidecar-patch.yaml
kubectl -n "$NAMESPACE" rollout status deployment/"$DEPLOYMENT"
```

### 网络

- 同 Pod 共享 network namespace。
- Cloudflare Service URL：`http://127.0.0.1:<PORT>`。
- 不需要给 cloudflared 建 Service。
- 不需要改 Ingress。
- 如果应用有默认拒绝入站的 NetworkPolicy，loopback 通常不受影响；仍建议在测试环境确认 CNI 行为。

### 生命周期

- sidecar 与 Web 容器同生共死。
- Token 错/镜像拉取失败 → Pod 不 Ready → 可能被从内网 Service 摘除。
- 使用 `maxUnavailable: 0` 的滚动策略可以保护内网：新 Pod 不 Ready 时旧 Pod 继续服务，rollout 卡住而不是全挂。
- 建议上线前先用临时 Pod 或测试命名空间验证 Token。

### 探针

- 默认模板不加探针，避免 Cloudflare 故障把内网 Web Pod 一起摘掉。
- 如需探针，给 cloudflared 加 `--metrics 0.0.0.0:2000`，用 HTTP `/ready`；不要用 `exec`（镜像可能没有 shell）。
- 把 cloudflared readiness 纳入 Pod readiness 会导致“Tunnel 断 → Pod 不 Ready → 内网也摘除”，需明确接受这个耦合。

## 独立 Deployment 模式

- 模板包含 2 副本、反亲和、PDB、metrics `/ready` 探针。
- Cloudflare Service URL：`http://<SERVICE>.<NAMESPACE>.svc.cluster.local:<PORT>`。
- 需要允许 cloudflared → 应用端口（如果应用有默认拒绝入站策略）。
- 需要允许 cloudflared 出站 DNS/7844/443。
- 适合多副本和独立升级；代价是额外对象和 NetworkPolicy 维护。

## 资源与安全上下文

模板默认：

```yaml
resources:
  requests: {cpu: 20m, memory: 48Mi}
  limits: {cpu: 200m, memory: 128Mi}
securityContext:
  runAsNonRoot: true
  readOnlyRootFilesystem: true
  allowPrivilegeEscalation: false
  capabilities: {drop: [ALL]}
volumeMounts:
  - {name: cloudflared-tmp, mountPath: /tmp}
```

- `/tmp` 用 `emptyDir`；cloudflared 需要可写临时目录。
- 模板默认不指定 UID，使用镜像内置的非 root 用户；如果镜像需要固定 UID，显式加 `runAsUser`/`runAsGroup`。
- 不要给 cloudflared `NET_RAW` 或 privileged；QUIC 不需要。
- 固定镜像版本；生产建议同时记录 digest。

## NetworkPolicy

- 出站：DNS 53、QUIC/TCP 7844、可选 443。
- 独立模式入站：允许 cloudflared Pod → 应用端口。
- Sidecar 模式策略作用于整个 Pod；它只增加允许，不会自动建立默认拒绝。
- **先确认 CNI 是否执行 NetworkPolicy**。flannel 默认不执行；Calico/Cilium 等才执行。不要假设策略是安全边界。

## 滚动与故障

- Sidecar：跟 Web Deployment 一起滚动；`maxUnavailable: 0` + `maxSurge: 1` 较稳。
- 独立：2 副本 + `maxUnavailable: 0` + PDB。
- 滚动期间可能出现短暂 502；Cloudflare 会重试，但不要把它当作零故障。
- 删除一个 connector Pod 后，验证公网仍可用；如果只有 1 个 connector，删除即中断。
- 多 connector 使用同一 Token；不要给每个副本不同 Tunnel，除非确实需要不同路由。

## 镜像

- 上游：`cloudflare/cloudflared:<version>`。
- 私有环境可镜像到内部 registry；使用 `imagePullSecrets`。
- 不要用 `latest`；记录 tag + digest。
- cloudflared 会提示版本过旧；升级单独做，不要和公网首次接入混在一起。
