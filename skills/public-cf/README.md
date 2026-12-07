# public-cf

通用 Cloudflare Tunnel 公网访问组件与 skill。

它解决的问题：

> Kubernetes 内网发布已经完成，应用在内网可用；现在要在**不修改现有 Ingress、不开放集群入站端口**的前提下，增加一条 Cloudflare 公网入口。

## 设计原则

- **只加公网，不改内网**：现有 Ingress、Service、TLS、内网 DNS 保持原样。
- **一个应用一个专用 Tunnel**：避免多应用 connector 共享 Tunnel 配置导致错路由。
- **两种模式**：Web Pod 内 sidecar，或独立 `cloudflared` Deployment。
- **模板全占位符**：不含任何项目、域名、命名空间、账号或 Token；使用前用环境变量渲染。
- **验收覆盖真实业务**：不只 `/health`，还要登录、刷新、Cookie、上传、单 Pod 故障、回滚。
- **安全默认**：Token 只进 Secret；不关闭 Origin/CSRF；不暴露非 Web 端口；不假设 NetworkPolicy 生效。

## 目录

```text
public-cf/
├── SKILL.md
├── README.md
├── templates/
│   ├── k8s/
│   │   ├── sidecar-patch.yaml
│   │   ├── standalone-deployment.yaml
│   │   ├── standalone-pdb.yaml
│   │   ├── networkpolicy-cloudflared.yaml
│   │   ├── networkpolicy-sidecar-egress.yaml
│   │   └── networkpolicy-allow-cloudflared-ingress.yaml
│   └── cloudflare/
│       └── config.yml.example
├── scripts/
│   ├── create-secret.sh
│   ├── render.sh
│   ├── verify.sh
│   └── doctor.sh
├── references/
│   ├── checklist.md
│   ├── architecture.md
│   ├── cloudflare-setup.md
│   ├── kubernetes-patterns.md
│   ├── proxy-auth.md
│   ├── security.md
│   └── troubleshooting.md
└── examples/
    └── values.env.example
```

## 快速开始

### 1. 内网基线确认

确认内网入口的 `/`、`/health`、`/ready`、登录、核心写操作都已通过。未通过不要开始公网接入。

### 2. 准备变量

```bash
cp examples/values.env.example values.env
# 按实际环境填写；values.env 不要提交
source values.env
```

### 3. 创建 Tunnel Token Secret

```bash
export TUNNEL_TOKEN='...'   # 从 Cloudflare 控制台复制，不要写入文件/历史
./scripts/create-secret.sh
unset TUNNEL_TOKEN
```

### 4. 选择模式并渲染

Sidecar：

```bash
./scripts/render.sh templates/k8s/sidecar-patch.yaml rendered/sidecar-patch.yaml \
  NAMESPACE DEPLOYMENT IMAGE TOKEN_SECRET TOKEN_KEY

kubectl -n "$NAMESPACE" patch deployment "$DEPLOYMENT" \
  --type=strategic --patch-file rendered/sidecar-patch.yaml
kubectl -n "$NAMESPACE" rollout status deployment/"$DEPLOYMENT"
```

独立 Deployment：

```bash
./scripts/render.sh templates/k8s/standalone-deployment.yaml rendered/cloudflared.yaml \
  NAMESPACE NAME IMAGE TOKEN_SECRET TOKEN_KEY REPLICAS
kubectl apply -f rendered/cloudflared.yaml
kubectl -n "$NAMESPACE" rollout status deployment/"$NAME"

# 可选：HA PDB
./scripts/render.sh templates/k8s/standalone-pdb.yaml rendered/cloudflared-pdb.yaml \
  NAMESPACE NAME
kubectl apply -f rendered/cloudflared-pdb.yaml
```

### 5. Cloudflare 侧

- Tunnel 新建专用实例。
- Public Hostname → 对应 Service URL：
  - sidecar：`http://127.0.0.1:<PORT>`
  - 独立：`http://<SERVICE>.<NAMESPACE>.svc.cluster.local:<PORT>`
- DNS 使用 Cloudflare 自动创建的 Proxied CNAME。

### 6. 应用侧配置

同步公网 origin、`PUBLIC_URL`、Cookie、代理头和客户端 IP 处理。先读 [`references/proxy-auth.md`](references/proxy-auth.md)。

### 7. 验收

```bash
./scripts/verify.sh "$PUBLIC_HOST"
./scripts/doctor.sh
```

再用浏览器完成登录、刷新、退出、上传和核心写操作。

## 适用边界

- 只覆盖 HTTP(S) Web 入口。
- 不覆盖 Cloudflare Access 的组织策略设计、WAF 规则细节、企业 SSO 集成；这些按组织规范另行配置。
- 不覆盖非 Kubernetes 部署。
- 不覆盖固定公网 IP、TCP/UDP 非 HTTP 协议、或必须绕过 Cloudflare 的场景。

## 如何加载

- Agent：把本目录注册为 skill，或让 agent 直接读取 `SKILL.md`；执行前先读 `references/checklist.md`。
- 人类：从本 README 的“快速开始”进入。
- 复用：模板和脚本可以直接复制到项目的部署目录；复制时保留占位符，不要带入任何真实 Token、域名或命名空间。

## 版本

- Skill: `0.1.0`
- 模板中的 `cloudflared` 镜像版本由使用方固定；生产建议使用版本 tag + digest。
