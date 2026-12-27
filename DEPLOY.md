# 部署到网站

“数学保卫战”是纯静态网站：没有后端、数据库、环境变量或构建命令。部署时直接把当前 `math-adventure` 目录作为网站根目录即可，根目录同时包含数学塔防主游戏和 `practice.html` 章节练习模式。

## Netlify 拖拽部署

1. 登录 Netlify，进入 **Add new site → Deploy manually**。
2. 把整个 `math-adventure` 文件夹拖入上传区。
3. 部署完成后会得到一个 `https://随机名称.netlify.app` 地址，可在 Site settings 中修改站点名。

项目已经包含 `netlify.toml`，不需要填写 Build command，Publish directory 为项目根目录。

## Cloudflare Pages

1. 在 Cloudflare Dashboard 进入 **Workers & Pages → Create → Pages**。
2. 选择直接上传，上传整个 `math-adventure` 文件夹。
3. Framework preset 选择 None，Build command 留空，Output directory 填写 `/`。

项目已经包含 `_headers` 安全响应头。

## Vercel

把 `math-adventure` 目录推送到 GitHub 后导入 Vercel：

- Framework Preset：Other
- Root Directory：`math-adventure`（如果仓库根目录就是本项目，则保持 `./`）
- Build Command：留空
- Output Directory：`.`

项目已经包含 `vercel.json` 和 `sw.js`，部署后支持离线缓存。

## GitHub Pages

如果 `math-adventure` 目录本身是仓库根目录，最简单的方式是：

1. 推送到 GitHub 的 `main` 分支。
2. 在仓库 **Settings → Pages → Build and deployment** 中选择 **Deploy from a branch**。
3. Branch 选择 `main`，目录选择 `/ (root)`。
4. 保存后访问 `https://用户名.github.io/仓库名/`。

项目已经提供 `.github/workflows/pages.yml`。如果把目录内容作为仓库根目录推送到 `main`，GitHub Actions 会自动构建并发布到 Pages。首次使用时在仓库 Settings → Pages → Source 中选择 GitHub Actions。

部署完成后的地址结构：

- `https://用户名.github.io/仓库名/`：数学保卫战
- `https://用户名.github.io/仓库名/practice.html`：章节练习模式

## 普通网站空间 / 学校服务器

把目录内全部文件上传到网站根目录或子目录即可。所有资源都使用相对路径，可以部署在 `https://example.edu/math/` 这样的子目录中，不需要修改代码。服务器只需正确返回 HTML、CSS、JavaScript、JSON 和 SVG。

## 上线前检查

- 首页可以打开，显示 7 个知识战场，选择课时后可以进入塔防战斗。
- 正确答题后能发射炮弹、扣除怪物生命；选植物卡片后能种植，点击阳光可以收集。
- 能完成 5 波并看到胜利结算；房子生命降到 0 时能看到失败结算。
- 右上角“章节练习模式”可以打开，2025 新教材的 7 个单元、32 个闯关节点正常显示。
- 刷新页面后最高分、通关次数和练习进度仍然保留（浏览器需允许本地存储）。
- 网站使用 HTTPS 时，`sw.js` 会自动注册并缓存核心文件。

## 数据说明

学习记录只写入学生当前浏览器的 `localStorage`，不会同步到其他设备。部署者不需要配置服务器或数据库，也看不到学生数据。
