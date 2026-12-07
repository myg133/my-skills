# 公网暴露安全基线

Cloudflare Tunnel 隐藏了源站 IP、关闭了入站端口，但它**没有替应用做认证**。公网入口仍是一个新的不可信边界。

## 最低要求

- 应用自身有认证/授权；匿名可写/匿名管理不可接受。
- 管理后台、metrics、数据库、Redis、Kubernetes API 不暴露公网。
- Token/Secret 不进入 Git、镜像、ConfigMap、日志、聊天记录。
- 公网 origin 使用精确 CORS allowlist；不关闭 Origin/CSRF。
- 上传、登录、导出等高风险接口有大小/频率限制。
- 有回滚路径：先停 Cloudflare Public Hostname，再回滚工作负载。

## 建议分层

| 层 | 作用 | 备注 |
|---|---|---|
| Cloudflare Access | 在应用登录前做身份门槛 | 适合内部用户；外部客户可能不适合双重登录 |
| 应用登录 + MFA | 业务身份 | 最低要求；无 MFA 时优先 Access/IP allowlist |
| WAF rate limiting | 登录/刷新/上传限流 | 按 IP/路径；注意共享出口 IP |
| IP allowlist | 限制来源 | 仅适合固定办公网/VPN |
| Bot 管理 | 反自动化 | 先验证不会拦 API 客户端 |
| 审计/告警 | 发现异常 | 登录失败、5xx、流量突增 |

## Cloudflare 账号与权限

- 使用 scoped API Token，不用 Global API Key。
- 最小权限：
  - Account → Cloudflare Tunnel: Edit
  - Zone → DNS: Edit
  - Zone → Zone: Read
- 开启账号 MFA。
- Tunnel Token 只用于 connector；泄漏后可重建 Tunnel/轮换 Token。
- 定期审查 Tunnel、Public Hostname、DNS 记录、Access 策略。

## Kubernetes 侧

- Token 放 Secret；不要放 ConfigMap/环境明文。
- cloudflared 容器：
  - `runAsNonRoot`
  - `readOnlyRootFilesystem`
  - `drop ALL`
  - 只挂载可写 `/tmp` emptyDir
- 固定镜像 tag + digest；不要 `latest`。
- 不要给 cloudflared privileged / NET_RAW / hostNetwork。
- 出站只需 DNS 53、QUIC/TCP 7844、可选 443。
- 不假设 NetworkPolicy 生效；确认 CNI 能力。flannel 默认不执行。
- Service 保持 ClusterIP；不要为了 Tunnel 改成 NodePort/LoadBalancer。

## 数据与合规

- Cloudflare 在边缘终止 TLS；确认组织对数据出境、TLS 终止位置、日志留存的要求。
- 如果合规要求端到端 TLS 到源站，使用本地 HTTPS service + Origin Server Name/证书校验，而不是 HTTP。
- 注意 Cloudflare 的请求体大小、超时、缓存策略是否符合业务。
- 公网可用性受 Cloudflare 线路影响；中国大陆访问质量需实测，不要假设与内网一致。

## 日志与监控

- 记录公网入口的 4xx/5xx、Tunnel connector 断连、证书/路由变化。
- 不要把 Token、Cookie、Authorization、上传内容写入日志。
- 对登录失败、异常 IP、流量突增设置告警。
- 定期检查 Cloudflare Analytics 与 connector 日志。

## 回滚安全

1. 先在 Cloudflare 禁用/删除 Public Hostname，停止新流量。
2. 再移除 cloudflared 工作负载/Secret。
3. 最后回滚应用 CORS/Public URL/代理头。
4. 保留内网 Ingress 和内部 DNS，不要一起删。
