# 裂界竞技场 · RIFT ARENA

P4U 风格的 2D 格斗游戏 + 完整账号系统，跑在 Cloudflare 上。

- 🌐 线上地址：<https://rift-arena-328.pages.dev>
- 🎮 游戏本体单页 Canvas 程序化绘制，零外部美术资源，音效用 WebAudio 实时合成
- 🔐 注册 / 登录 / 登出 / 会话 / 战绩，密码 PBKDF2-SHA256 加盐存储
- 🤖 注册与登录接入 Cloudflare Turnstile 人机验证
- 🗄️ Cloudflare D1（SQLite）存用户与会话

## 玩法

6 名原创角色，每人 6 个普攻 + 3 个必杀 + 1 个超必杀：

| 角色 | 定位 | 体力 |
|---|---|---|
| 苍真 | 剑・均衡 | 9800 |
| 凛 | 拳・突进 | 9000 |
| 悠真 | 枪・远距 | 10200 |
| 雪见 | 冰・牵制 | 8600 |
| 铁心 | 投・重量 | 11800 |
| 影 | 忍・速度 | 8900 |

三局两胜 / 99 秒 / 防御分上下段 / Counter 反击 / 连段取消 / 伤害递减 / 残血觉醒 / 超必杀立绘演出。

**操作**：P1 `WASD` 移动，`J` 轻 `K` 重 `L` 必杀 `U` 超必杀；P2 方向键 + 小键盘 `1234`；`Esc` 暂停，`M` 静音；手机横屏有虚拟摇杆。

## 目录结构

```
public/
  index.html          游戏本体（可独立打开的 HTML）
  assets/auth.css     账号界面样式
  assets/auth.js      账号界面逻辑（登录 / 注册 / 游客 / 战绩上报）
src/worker.js         Worker 后端：/api/* 路由 + 输出页面
build.mjs             构建：把 public/ 资源内联进 Worker，产出 dist/
schema.sql            D1 建表语句
wrangler.toml         Pages 项目配置（D1 绑定）
```

`dist/` 是构建产物，已加入 `.gitignore`。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/register` | 注册，body `{username, password, token}` |
| POST | `/api/login` | 登录，body 同上 |
| POST | `/api/logout` | 退出，清除会话 |
| GET  | `/api/me` | 当前登录用户 |
| POST | `/api/result` | 记录单机战绩，body `{win}` |
| GET  | `/healthz` | 健康检查 |

`token` 是 Turnstile 前端拿到的响应令牌，服务端会调 `siteverify` 复核。

## 本地开发 / 部署

```bash
npm i -g wrangler
wrangler login

# 建库 + 建表
wrangler d1 create rift-arena-db
wrangler d1 execute rift-arena-db --remote --file=./schema.sql

# 构建产物
node build.mjs

# 发布
wrangler pages deploy dist --project-name=rift-arena --branch=main
```

首次部署后到 Pages 项目 Settings → Functions → D1 database bindings 绑定 `DB`，
并加环境变量 `TURNSTILE_SECRET`。

## Turnstile

仓库里默认用 Cloudflare 官方**测试密钥**（永远通过，页面上会显示 "For testing only"），
仅用于演示：

- sitekey：`1x00000000000000000000AA` —— `public/assets/auth.js` 顶部的 `SITEKEY`
- secret：`1x0000000000000000000000000000000AA` —— 环境变量 `TURNSTILE_SECRET`

正式上线请到 Cloudflare Dashboard → Turnstile → Add site 创建自己的站点，
把 Site Key / Secret Key 替换掉这两处。换掉之后测试密钥的那个黄条提示也会消失。

## 安全

- 密码：PBKDF2-SHA256，10 万次迭代（Workers 的 WebCrypto 上限）+ 每用户 16 字节随机盐
- 会话：32 字节随机 Token，HttpOnly + Secure + SameSite=Lax Cookie，30 天有效
- 登录：同一账号连续 5 次密码错误后按次数递增锁定（30s 起，最长 5 分钟）
- 防枚举：账号不存在与密码错误返回同一句提示
- 用户名校验：3–16 位，中英文 / 数字 / 下划线
