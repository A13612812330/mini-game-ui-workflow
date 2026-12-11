# 小游戏 UI 美术工作流

这是一个可以在 Codex 中调用的技能。它会在项目目录中搭建并启动本地 HTML 工作台，支持多任务生图、编号参考图、画布圈选组合、局部精修、成品管理及 PNG 和 PSD 导出。

## 在 Codex 中安装

下载或克隆本仓库，把仓库中的整个 [mini-game-ui-workflow](mini-game-ui-workflow/) 文件夹放进自己的 Codex 技能目录，通常是用户家目录下的 .codex/skills。工作台需要 Node.js 22 或更新版本。安装后在 Codex 中输入：

> 用 $mini-game-ui-workflow 在当前项目自动搭建并打开小游戏 UI 美术工作台。

## 用命令行启动

在仓库根目录执行以下命令，把 PROJECT_DIR 换成你的项目目录。终端会报告实际浏览器地址，默认是 http://127.0.0.1:4296/。

~~~text
node mini-game-ui-workflow/scripts/workflow.cjs build --project-dir "PROJECT_DIR"
node "PROJECT_DIR/ui-workbench/start.cjs"
~~~

浏览器通过本机服务使用完整工作台。基础编辑、圈选、PNG 和手动圈选 PSD 使用随包依赖。生图与精修使用本机已登录的 Codex CLI，自动 PSD 解析还需 Python 依赖。

- [技能文件](mini-game-ui-workflow/SKILL.md)
- [安装与使用](mini-game-ui-workflow/安装与使用.md)
- [运行手册](mini-game-ui-workflow/references/runbook.md)
