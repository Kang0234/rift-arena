# 裂界竞技场 · RIFT ARENA

一款 P4U 风格的 2D 格斗游戏，单页 HTML + Canvas 程序化绘制，零外部美术资源。
部署在 Cloudflare Pages，带账号注册 / 登录 / 战绩，注册与登录走 Cloudflare Turnstile 人机验证。

## 玩法

- 6 名原创角色：苍真（剑）、凛（拳）、悠真（枪）、雪见（冰）、铁心（投）、影（忍）
- 每人 6 个普攻 + 3 个必杀 + 1 个超必杀，三局两胜 / 99 秒 / 觉醒 / 连段取消 / 伤害递减
- P1：`WASD` 移动，`J` 轻 / `K` 重 / `L` 必杀 / `U` 超必杀
- P2：方向键 + `小键盘 1234`；手机横屏有虚拟摇杆
- `Esc` 暂停，`M` 静音

## 技术结构

```
index.html            游戏本体（内联 CSS/JS，全部程序化绘制 + WebAudio 合成音效）
assets/auth.css       账号界面样式
assets/auth.js        账号界面逻辑（登录/注册/游客/战绩上报）
functions/_lib.js     共享库：PBKDF2、Turnstile 校验、会话 Cookie
functions/api/*.js    Pages Functions：/api/register /login /logout /me /result
schema.sql            D1 建表语句
wrangler.toml         Pages 项目配置（D1 绑定）
```

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/register` | 注册，body：`{username, password, token}` |
| POST | `/api/login` | 登录，body 同上 |
| POST | `/api/logout` | 退出，清除会话 |
| GET  | `/api/me` | 当前登录用户 |
| POST | `/api/result` | 记录单机战绩，body：`{win, character, opponent}` |

## 部署

```bash
npm i -g wrangler
wrangler login

# 1. 建库并导入表结构
wrangler d1 create rift-arena-db
wrangler d1 execute rift-arena-db --remote --file=./schema.sql

# 2. 绑定：在 Pages 项目 Settings → Functions → D1 database bindings 里加 DB

# 3. 发布
wrangler pages deploy . --project-name=rift-arena
```

## Turnstile

当前使用的是 Cloudflare 官方**测试密钥**（永远通过），仅用于演示：

- sitekey：`1x00000000000000000000AA`（在 `assets/auth.js` 顶部 `SITEKEY`）
- secret：`1x0000000000000000000000000000000AA`（Pages 环境变量 `TURNSTILE_SECRET`）

正式上线请到 Cloudflare Dashboard → Turnstile 新建站点，拿到自己的 Site Key / Secret Key 后替换这两处。

## 安全说明

- 密码使用 PBKDF2-SHA256（10 万次迭代）+ 每用户随机盐，数据库中不存明文
- 会话为 32 字节随机 Token，写入 HttpOnly + Secure + SameSite=Lax Cookie，有效期 30 天
- 同一账号连续 5 次密码错误后按次数递增锁定（30s 起，最长 5 分钟）
- 登录失败统一返回「用户名或密码不正确」，避免用户名枚举
